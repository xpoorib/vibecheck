import path from 'node:path';
import { createCheckResult, createFinding, createSkippedCheck } from '../../core/finding.js';
import type { Scanner } from '../../types/findings.js';
import type { ScanContext } from '../../types/context.js';
import type { Finding } from '../../types/findings.js';
import { extensionOf } from '../../core/fileIndex.js';
import { isConventionalEntryPath } from '../project/detect.js';
import {
  extractScriptBlocks,
  LineIndex,
  maskOutsideScripts,
  tokenize,
  type Token,
} from '../imports/tokenizer.js';
import { findMarkers, findSuppressionComments } from './markers.js';

const COMPONENT_EXTENSIONS = [
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.vue',
  '.svelte',
  '.astro',
];

const RESERVED_WORDS = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'try',
  'function',
  'do',
  'else',
  'return',
  'with',
  'constructor',
  'super',
  'get',
  'set',
  'new',
  'typeof',
  'delete',
  'void',
]);

const IGNORED_FUNCTION_NAMES = /^(?:noop|noOp|noopFn|noOperation|ignore|on[A-Z]|handle[A-Z])/;

const TEST_CALL_ROOTS = new Set([
  'it',
  'test',
  'describe',
  'context',
  'specify',
  'suite',
  'fit',
  'fdescribe',
  'xit',
  'xdescribe',
]);

interface TokenScanResult {
  findings: Finding[];
  consoleStatements: number;
}

function maskSource(content: string, file: string): string {
  const extension = extensionOf(file);
  if (extension === '.vue' || extension === '.svelte' || extension === '.astro') {
    const blocks = extractScriptBlocks(content);
    if (blocks.length === 0) return '';
    return maskOutsideScripts(content, blocks);
  }
  return content;
}

function isPunct(token: Token | undefined, value: string): boolean {
  return token?.type === 'punct' && token.value === value;
}

function findMatching(tokens: Token[], start: number, open: string, close: string): number {
  let depth = 0;
  for (let i = start; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (token.type !== 'punct') continue;
    if (token.value === open) depth += 1;
    else if (token.value === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Token-based checks for common mistakes in generated code. */
function scanTokens(source: string, file: string): TokenScanResult {
  const tokens = tokenize(source);
  const lineIndex = new LineIndex(source);
  const findings: Finding[] = [];
  const seen = new Set<string>();
  let consoleStatements = 0;

  const add = (
    rule: string,
    token: Token,
    message: string,
    suggestion: string,
    options: { severity?: Finding['severity']; confidence?: Finding['confidence'] } = {},
  ) => {
    const { line } = lineIndex.locate(token.start);
    const key = `${rule}:${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(
      createFinding({
        rule,
        message,
        file,
        line,
        suggestion,
        ...(options.severity ? { severity: options.severity } : {}),
        ...(options.confidence ? { confidence: options.confidence } : {}),
      }),
    );
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (token.type !== 'word') {
      continue;
    }

    if (
      token.value === 'console' &&
      isPunct(tokens[i + 1], '.') &&
      tokens[i + 2]?.type === 'word'
    ) {
      consoleStatements += 1;
      continue;
    }

    if (token.value === 'debugger') {
      add(
        'quality/debugger-statement',
        token,
        '`debugger` statement left in the code.',
        'Remove it before shipping; it pauses execution when devtools are open.',
      );
      continue;
    }

    // Empty function declarations: `function name(...) {}`.
    if (token.value === 'function') {
      let cursor = i + 1;
      while (isPunct(tokens[cursor], '*')) cursor += 1;
      const nameToken = tokens[cursor]?.type === 'word' ? tokens[cursor] : undefined;
      if (nameToken) cursor += 1;
      if (isPunct(tokens[cursor], '(')) {
        const paramsEnd = findMatching(tokens, cursor, '(', ')');
        if (paramsEnd !== -1) {
          let bodyStart = paramsEnd + 1;
          // Skip an optional TypeScript return type annotation.
          while (
            bodyStart < tokens.length &&
            !isPunct(tokens[bodyStart], '{') &&
            !isPunct(tokens[bodyStart], ';')
          ) {
            bodyStart += 1;
          }
          if (isPunct(tokens[bodyStart], '{') && isPunct(tokens[bodyStart + 1], '}')) {
            const name = nameToken?.value ?? '<anonymous>';
            if (!IGNORED_FUNCTION_NAMES.test(name)) {
              add(
                'quality/empty-function',
                token,
                `Function \`${name}()\` has an empty body.`,
                'Implement the function, or return an explicit value with a comment explaining why it does nothing. Empty implementations often mean an unfinished AI-generated change.',
              );
              i = bodyStart + 1;
              continue;
            }
          }
        }
      }
      continue;
    }

    // Arrow functions assigned to a name with an empty body: `const f = () => {}`.
    if (isPunct(token, '=>') && isPunct(tokens[i + 1], '{') && isPunct(tokens[i + 2], '}')) {
      const previous = tokens[i - 1];
      let paramsStart = -1;
      if (isPunct(previous, ')')) {
        // Walk backwards to the matching parenthesis.
        let depth = 0;
        for (let j = i - 1; j >= 0; j -= 1) {
          if (isPunct(tokens[j], ')')) depth += 1;
          else if (isPunct(tokens[j], '(')) {
            depth -= 1;
            if (depth === 0) {
              paramsStart = j;
              break;
            }
          }
        }
      } else if (previous?.type === 'word') {
        paramsStart = i - 1;
      }

      if (paramsStart > 0) {
        let cursor = paramsStart - 1;
        // Allow type annotations between the name and the parameters.
        for (let steps = 0; steps < 8 && cursor > 0; steps += 1) {
          if (isPunct(tokens[cursor], '=')) {
            const nameToken = tokens[cursor - 1];
            if (nameToken?.type === 'word' && !RESERVED_WORDS.has(nameToken.value)) {
              if (!IGNORED_FUNCTION_NAMES.test(nameToken.value)) {
                add(
                  'quality/empty-function',
                  nameToken,
                  `\`${nameToken.value}\` is an empty arrow function.`,
                  'Implement it, or use a named no-op helper to make the intent explicit.',
                );
              }
            }
            break;
          }
          if (!isPunct(tokens[cursor], ':') && tokens[cursor]?.type !== 'word') break;
          cursor -= 1;
        }
      }
      continue;
    }

    // Empty class/object methods: `name(...) {}` at the start of a body.
    if (token.type === 'word' && !RESERVED_WORDS.has(token.value) && isPunct(tokens[i + 1], '(')) {
      const previous = tokens[i - 1];
      const atBodyBoundary =
        isPunct(previous, '{') || isPunct(previous, '}') || isPunct(previous, ';');
      if (atBodyBoundary) {
        const paramsEnd = findMatching(tokens, i + 1, '(', ')');
        if (paramsEnd !== -1) {
          let bodyStart = paramsEnd + 1;
          while (
            bodyStart < tokens.length &&
            !isPunct(tokens[bodyStart], '{') &&
            !isPunct(tokens[bodyStart], ';') &&
            !isPunct(tokens[bodyStart], '=>')
          ) {
            bodyStart += 1;
          }
          if (isPunct(tokens[bodyStart], '{') && isPunct(tokens[bodyStart + 1], '}')) {
            if (!IGNORED_FUNCTION_NAMES.test(token.value)) {
              add(
                'quality/empty-function',
                token,
                `Method \`${token.value}()\` has an empty body.`,
                'Implement the method, or remove it if it is dead code.',
              );
              i = bodyStart + 1;
              continue;
            }
          }
        }
      }
    }

    // Empty or param-only catch blocks.
    if (token.value === 'catch') {
      let cursor = i + 1;
      if (isPunct(tokens[cursor], '(')) {
        const close = findMatching(tokens, cursor, '(', ')');
        if (close === -1) continue;
        cursor = close + 1;
      }
      if (isPunct(tokens[cursor], '{') && isPunct(tokens[cursor + 1], '}')) {
        add(
          'quality/swallowed-error',
          token,
          'Errors are caught and silently ignored.',
          'Log the error, rethrow it, or handle it explicitly. Swallowed errors hide production failures.',
        );
      }
      continue;
    }

    // Assignment used as a condition: `if (x = value)`.
    if (token.value === 'if' || token.value === 'while') {
      if (!isPunct(tokens[i + 1], '(')) continue;
      const close = findMatching(tokens, i + 1, '(', ')');
      if (close === -1) continue;
      let depth = 0;
      for (let j = i + 2; j < close; j += 1) {
        const inner = tokens[j]!;
        if (inner.type !== 'punct') continue;
        if (inner.value === '(' || inner.value === '[' || inner.value === '{') depth += 1;
        else if (inner.value === ')' || inner.value === ']' || inner.value === '}') depth -= 1;
        else if (inner.value === '=' && depth === 0) {
          add(
            'quality/assignment-in-condition',
            token,
            `Assignment (\`=\`) used inside the condition of \`${token.value}\`.`,
            'Use `===` for comparison. An assignment in a condition evaluates to a truthy value and hides a bug.',
          );
          break;
        }
      }
      continue;
    }

    // Focused / skipped tests.
    if (TEST_CALL_ROOTS.has(token.value)) {
      let cursor = i;
      let member: string | null = null;
      if (isPunct(tokens[cursor + 1], '.')) {
        const nameToken = tokens[cursor + 2];
        if (nameToken?.type === 'word') {
          member = nameToken.value;
          cursor += 2;
        }
      }
      const isCall = isPunct(tokens[cursor + 1], '(') || isPunct(tokens[cursor + 1], '.');
      if (!isCall) continue;
      if (member === 'only' || token.value === 'fit' || token.value === 'fdescribe') {
        add(
          'quality/focused-test',
          token,
          'A focused test (`.only`) is committed. Only the focused tests run, so everything else is silently skipped in CI.',
          'Remove `.only` before merging.',
        );
      } else if (
        member === 'skip' ||
        token.value === 'xit' ||
        token.value === 'xdescribe' ||
        member === 'todo'
      ) {
        add(
          'quality/skipped-test',
          token,
          'A test is skipped.',
          'Re-enable the test, or delete it and track the gap in an issue.',
        );
      }
      continue;
    }
  }

  return { findings, consoleStatements };
}

function isEntryLikeFile(ctx: ScanContext, file: string): boolean {
  if (ctx.project.entryPoints.includes(file)) return true;
  if (isConventionalEntryPath(file)) return true;
  const base = path.posix.basename(file);
  if (/^(index|main|app|server|cli|worker|bootstrap)\.[cm]?[jt]sx?$/.test(base)) return true;
  if (/\.(test|spec|stories|story)\.[cm]?[jt]sx?$/.test(base)) return true;
  if (/\.d\.ts$/.test(base)) return true;
  if (
    /^(next|nuxt|vite|vitest|jest|playwright|cypress|tailwind|postcss|webpack|rollup|esbuild|tsup|astro|svelte|remix|drizzle|knex|typeorm|babel|eslint|prettier|stylelint)\.config\./.test(
      base,
    )
  )
    return true;
  if (
    /^(page|layout|route|loading|error|not-found|template|default|middleware|instrumentation)\.(tsx?|jsx?)$/.test(
      base,
    )
  )
    return true;
  if (
    file.startsWith('scripts/') ||
    file.startsWith('bin/') ||
    file.startsWith('tools/') ||
    file.startsWith('migrations/')
  )
    return true;
  if (
    file.startsWith('prisma/') ||
    file.startsWith('public/') ||
    file.startsWith('docs/') ||
    file.startsWith('examples/')
  )
    return true;
  if (
    file.startsWith('e2e/') ||
    file.startsWith('cypress/') ||
    file.startsWith('tests/') ||
    file.startsWith('test/')
  )
    return true;
  return false;
}

function findUnusedFiles(ctx: ScanContext, limit: number): { findings: Finding[]; total: number } {
  const imported = ctx.shared.importedFiles;
  const graph = ctx.shared.importGraph;
  if (!imported || !graph || graph.size === 0) return { findings: [], total: 0 };

  const findings: Finding[] = [];
  let total = 0;
  for (const file of ctx.files.sourceFiles()) {
    if (!COMPONENT_EXTENSIONS.includes(extensionOf(file))) continue;
    if (imported.has(file) || isEntryLikeFile(ctx, file)) continue;
    total += 1;
    if (findings.length >= limit) continue;
    findings.push(
      createFinding({
        rule: 'quality/unused-file',
        message: `\`${file}\` is not imported by any other file and is not an entry point.`,
        file,
        suggestion:
          'Delete it if it is dead code. If it is used dynamically (a CLI entry, a test fixture or a route convention), rename it or add an ignore rule in vibecheck.config.json.',
      }),
    );
  }
  return { findings, total };
}

export const qualityScanner: Scanner = {
  id: 'quality',
  title: 'Code quality',
  category: 'quality',
  async run(ctx) {
    const started = Date.now();
    const sourceFiles = ctx.files.sourceFiles();
    if (sourceFiles.length === 0) {
      return createSkippedCheck(
        'quality',
        'Code quality',
        'No source files to analyse.',
        Date.now() - started,
      );
    }

    const contents = await ctx.files.readMany(sourceFiles);
    const findings: Finding[] = [];
    const markerCounts = { TODO: 0, FIXME: 0, HACK: 0, XXX: 0 };
    let consoleStatements = 0;
    let suppressions = 0;

    for (const file of sourceFiles) {
      const content = contents.get(file);
      if (content === undefined) continue;

      const source = maskSource(content, file);
      if (source === '') continue;

      const markers = findMarkers(source, ctx.config.quality.maxMarkersPerFile);
      for (const marker of markers) {
        markerCounts[marker.kind] += 1;
        findings.push(
          createFinding({
            rule:
              marker.kind === 'FIXME' || marker.kind === 'HACK'
                ? 'quality/fixme-marker'
                : 'quality/todo-marker',
            message: `${marker.kind}: ${marker.text}`,
            file,
            line: marker.line,
            suggestion:
              marker.kind === 'FIXME' || marker.kind === 'HACK'
                ? 'Resolve the marker before release, or convert it into a tracked issue.'
                : 'Convert the TODO into an issue, or finish the work. Unfinished markers often indicate incomplete AI-generated code.',
          }),
        );
      }

      const suppressionHits = findSuppressionComments(source, 3);
      suppressions += suppressionHits.length;
      for (const hit of suppressionHits) {
        findings.push(
          createFinding({
            rule: 'quality/ts-ignore',
            message: 'TypeScript diagnostics are suppressed here.',
            file,
            line: hit.line,
            suggestion:
              'Fix the underlying type error, or narrow the suppression with `@ts-expect-error` and a comment explaining why.',
          }),
        );
      }

      const scanned = scanTokens(source, file);
      findings.push(...scanned.findings);
      consoleStatements += scanned.consoleStatements;
    }

    const unused = ctx.config.quality.detectUnusedFiles
      ? findUnusedFiles(ctx, 25)
      : { findings: [], total: 0 };
    findings.push(...unused.findings);

    const notes: string[] = [];
    notes.push(
      `Analysed ${sourceFiles.length} source files · ${markerCounts.TODO} TODO, ${markerCounts.FIXME} FIXME, ${markerCounts.HACK} HACK, ${markerCounts.XXX} XXX.`,
    );
    if (consoleStatements > 0)
      notes.push(
        `${consoleStatements} console statement${consoleStatements === 1 ? '' : 's'} found.`,
      );
    if (suppressions > 0)
      notes.push(`${suppressions} TypeScript suppression comment${suppressions === 1 ? '' : 's'}.`);
    if (unused.total > unused.findings.length) {
      notes.push(`${unused.total - unused.findings.length} further unused files not listed.`);
    }
    if (!ctx.shared.importGraph) {
      notes.push('Unused-file detection skipped because the import graph was unavailable.');
    }

    const actionable = findings.filter(
      (finding) => finding.severity !== 'info' && finding.rule !== 'quality/todo-marker',
    ).length;

    return createCheckResult('quality', 'Code quality', findings, Date.now() - started, {
      summary:
        findings.length === 0
          ? 'No quality issues detected'
          : `${actionable} actionable ${actionable === 1 ? 'issue' : 'issues'} · ${markerCounts.TODO + markerCounts.FIXME + markerCounts.HACK + markerCounts.XXX} markers`,
      notes,
    });
  },
};
