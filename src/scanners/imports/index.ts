import { createCheckResult, createFinding, createSkippedCheck } from '../../core/finding.js';
import type { Scanner } from '../../types/findings.js';
import type { ScanContext } from '../../types/context.js';
import type { Finding } from '../../types/findings.js';
import { extensionOf } from '../../core/fileIndex.js';
import path from 'node:path';
import { extractImportsFromSource, type ImportRecord } from './extract.js';
import { findCycles, formatCycle, importedFileSet } from './graph.js';
import { ImportResolver, type ResolutionOutcome } from './resolve.js';
import { PackageScopes } from './packageScopes.js';
import { loadTsConfig } from '../project/tsconfig.js';

interface FileImports {
  file: string;
  imports: ImportRecord[];
}

interface PackageIssue {
  rule: string;
  packageName: string;
  severity?: Finding['severity'];
  message: string;
  suggestion: string;
  occurrences: Array<{ file: string; line: number }>;
}

const BUNDLED_FRAMEWORKS = new Set([
  'nextjs',
  'vite',
  'webpack',
  'rollup',
  'esbuild',
  'tsup',
  'nuxt',
  'sveltekit',
  'astro',
  'remix',
  'gatsby',
  'parcel',
  'expo',
  'react-native',
]);

function isBundledProject(ctx: ScanContext): boolean {
  return ctx.project.frameworks.some((framework) => BUNDLED_FRAMEWORKS.has(framework.id));
}

function relativeFrom(importer: string, target: string): string {
  const directory = importer.includes('/') ? importer.slice(0, importer.lastIndexOf('/')) : '';
  const relative = path.posix.relative(directory, target);
  return relative.startsWith('.') ? relative : `./${relative}`;
}

function collectImports(content: string, file: string): FileImports {
  return { file, imports: extractImportsFromSource(content, file) };
}

export const importsScanner: Scanner = {
  id: 'imports',
  title: 'Imports',
  category: 'imports',
  async run(ctx) {
    const started = Date.now();
    const sourceFiles = ctx.files.sourceFiles();
    if (sourceFiles.length === 0) {
      return createSkippedCheck(
        'imports',
        'Imports',
        'No JavaScript/TypeScript source files to analyse.',
        Date.now() - started,
      );
    }

    ctx.progress(`Analysing imports in ${sourceFiles.length} source files`);
    const contents = await ctx.files.readMany(sourceFiles);
    const perFile: FileImports[] = [];
    for (const file of sourceFiles) {
      const content = contents.get(file);
      if (content === undefined) continue;
      const extracted = collectImports(content, file);
      if (extracted.imports.length > 0) perFile.push(extracted);
    }

    const tsconfig = await loadTsConfig(ctx);
    const scopes = await PackageScopes.create(ctx.files, ctx.manifest);
    const resolver = await ImportResolver.create({
      index: ctx.files,
      project: ctx.project,
      manifest: ctx.manifest,
      tsconfig,
      scopes,
    });

    const findings: Finding[] = [];
    const graph = new Map<string, string[]>();
    const referencedFiles = new Set<string>();
    const packageIssues = new Map<string, PackageIssue>();
    const esmProject = ctx.manifest.moduleType === 'module' && !isBundledProject(ctx);
    let importsChecked = 0;
    let unresolvedCount = 0;
    let builtinCount = 0;
    let packageCount = 0;
    let localCount = 0;
    let virtualCount = 0;

    for (const { file, imports } of perFile) {
      for (const record of imports) {
        importsChecked += 1;
        const outcome = resolver.resolve(record.specifier, file);

        switch (outcome.kind) {
          case 'builtin':
            builtinCount += 1;
            break;
          case 'virtual':
            virtualCount += 1;
            break;
          case 'local': {
            localCount += 1;
            if (outcome.caseMismatch) {
              findings.push(
                createFinding({
                  rule: 'imports/case-mismatch',
                  message: `\`${record.specifier}\` resolves to \`${outcome.caseMismatch}\`, but the import uses different capitalisation. This works on macOS/Windows and breaks on Linux CI.`,
                  file,
                  line: record.line,
                  suggestion: `Change the import to \`${relativeFrom(file, outcome.caseMismatch)}\` (or rename the file) so the path matches exactly on every platform.`,
                  evidence: `import: ${record.specifier}`,
                }),
              );
            }
            if (!outcome.asset) {
              // Type-only imports still reference the file (for dead-code
              // detection) but are erased at runtime, so they cannot form
              // runtime cycles.
              referencedFiles.add(outcome.path);
              if (!record.typeOnly) {
                const targets = graph.get(file) ?? [];
                if (!targets.includes(outcome.path)) targets.push(outcome.path);
                graph.set(file, targets);
              }
            }
            if (esmProject && !outcome.caseMismatch) {
              const isRelative =
                record.specifier.startsWith('./') || record.specifier.startsWith('../');
              const extension = extensionOf(file);
              const isPlainJs = extension === '.js' || extension === '.mjs';
              const hasExtension = /\.[A-Za-z0-9]+$/.test(record.specifier);
              if (isRelative && isPlainJs && !hasExtension) {
                findings.push(
                  createFinding({
                    rule: 'imports/missing-esm-extension',
                    message: `\`${record.specifier}\` has no file extension. This package uses ES modules, where Node.js requires explicit extensions.`,
                    file,
                    line: record.line,
                    confidence: 'confirmed',
                    suggestion: `Import the full path, e.g. \`${record.specifier}.js\`.`,
                  }),
                );
              }
            }
            break;
          }
          case 'package': {
            packageCount += 1;
            const issue = classifyPackageIssue(outcome, record.specifier);
            if (issue) {
              const key = `${issue.rule}:${outcome.name}`;
              const existing = packageIssues.get(key);
              if (existing) {
                existing.occurrences.push({ file, line: record.line });
              } else {
                packageIssues.set(key, {
                  ...issue,
                  packageName: outcome.name,
                  occurrences: [{ file, line: record.line }],
                });
              }
            }
            break;
          }
          case 'unresolved': {
            unresolvedCount += 1;
            findings.push(
              createFinding({
                rule:
                  outcome.reason === 'alias'
                    ? 'imports/unresolved-alias'
                    : outcome.reason === 'outside-root'
                      ? 'imports/outside-root'
                      : 'imports/unresolved-relative',
                message: outcome.message,
                file,
                line: record.line,
                ...(outcome.reason === 'outside-root' ? { confidence: 'confirmed' as const } : {}),
                suggestion:
                  outcome.suggestion ??
                  (outcome.reason === 'outside-root'
                    ? 'Move the module inside the project root, or use a package dependency instead.'
                    : 'Create the imported module, or correct the path and file extension.'),
                evidence: `import "${record.specifier}"`,
              }),
            );
            break;
          }
        }
      }
    }

    for (const issue of packageIssues.values()) {
      const [first] = issue.occurrences.sort((a, b) =>
        a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1,
      );
      const extra = issue.occurrences.length - 1;
      findings.push(
        createFinding({
          rule: issue.rule,
          message:
            extra > 0
              ? `${issue.message} (imported in ${issue.occurrences.length} places)`
              : issue.message,
          ...(first ? { file: first.file, line: first.line } : {}),
          ...(issue.severity ? { severity: issue.severity } : {}),
          suggestion: issue.suggestion,
        }),
      );
    }

    // Circular dependencies.
    const { cycles, truncated } = findCycles(graph, { maxCycles: 20 });
    for (const cycle of cycles) {
      const display = formatCycle(cycle);
      findings.push(
        createFinding({
          rule: 'imports/circular',
          message: `Circular dependency: ${display}`,
          file: cycle[0],
          suggestion:
            'Break the cycle by extracting shared code into a third module, or invert the dependency (pass values in instead of importing them). Circular imports produce `undefined` values at runtime and are hard to debug.',
          evidence: display,
        }),
      );
    }

    const notes: string[] = [];
    notes.push(
      `${importsChecked} ${importsChecked === 1 ? 'import' : 'imports'} checked across ${perFile.length} ${perFile.length === 1 ? 'file' : 'files'} (${localCount} local, ${packageCount} packages, ${builtinCount} built-in, ${virtualCount} virtual).`,
    );
    if (resolver.aliasRules.length > 0) {
      notes.push(`Path aliases: ${resolver.aliasRules.map((alias) => alias.pattern).join(', ')}`);
    }
    if (cycles.length > 0) notes.push(`${cycles.length} circular dependency chain(s) rendered.`);
    if (truncated) notes.push('Cycle list truncated to 20 entries.');

    ctx.shared.importGraph = graph;
    ctx.shared.importedFiles = importedFileSet(graph);
    for (const referenced of referencedFiles) ctx.shared.importedFiles.add(referenced);
    ctx.shared.importsChecked = importsChecked;

    const importWord = importsChecked === 1 ? 'import' : 'imports';
    const summary =
      unresolvedCount === 0 && packageIssues.size === 0 && cycles.length === 0
        ? `${importsChecked} ${importWord} resolved`
        : `${importsChecked} ${importWord} checked · ${unresolvedCount} unresolved · ${packageIssues.size} package ${packageIssues.size === 1 ? 'problem' : 'problems'}`;

    return createCheckResult('imports', 'Imports', findings, Date.now() - started, {
      ...(unresolvedCount === 0 && packageIssues.size === 0 && cycles.length === 0 ? {} : {}),
      summary,
      notes,
    });
  },
};

function classifyPackageIssue(
  outcome: Extract<ResolutionOutcome, { kind: 'package' }>,
  specifier: string,
): Omit<PackageIssue, 'packageName' | 'occurrences'> | null {
  if (!outcome.declared) {
    if (outcome.installed === 'yes') {
      return {
        rule: 'imports/missing-package',
        message: `\`${outcome.name}\` is imported (\`${specifier}\`) but is not listed in package.json. It only works because another dependency installed it, so a clean install or deploy will fail.`,
        suggestion: `Run \`npm install ${outcome.name}\` (or add it to package.json) and commit the lockfile.`,
      };
    }
    return {
      rule: 'imports/missing-package',
      message: `\`${outcome.name}\` is imported (\`${specifier}\`) but is not declared in package.json${
        outcome.installed === 'no' ? ' and is not installed' : ''
      }.`,
      suggestion: `Add the package: \`npm install ${outcome.name}\`. If the import is wrong, fix the specifier instead.`,
    };
  }

  if (outcome.installed === 'no') {
    return {
      rule: 'imports/package-not-installed',
      message: `\`${outcome.name}\` is declared in package.json but not installed in node_modules.`,
      suggestion:
        'Run your package manager install command (e.g. `npm install`) to restore dependencies.',
    };
  }

  return null;
}
