import { createCheckResult, createFinding, createSkippedCheck } from '../../core/finding.js';
import type { Scanner } from '../../types/findings.js';
import type { Finding } from '../../types/findings.js';
import { extensionOf } from '../../core/fileIndex.js';
import {
  LineIndex,
  tokenize,
  extractScriptBlocks,
  maskOutsideScripts,
  type Token,
} from '../imports/tokenizer.js';
import {
  CURL_PIPE_PATTERN,
  PRIVATE_KEY_FILE_PATTERN,
  SECRET_PATTERNS,
  SECRET_SCAN_EXTENSIONS,
  shouldSkipSecretFile,
} from './patterns.js';

const SAFE_HTTP_HOSTS = [
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '[::1]',
  'www.w3.org',
  'schemas.',
  'json-schema.org',
  'ns.adobe.com',
  'example.com',
  'localhost:',
];

const MAX_HTTP_FINDINGS_PER_FILE = 3;
const MAX_SECRET_FINDINGS_PER_FILE = 5;

interface ChildProcessBindings {
  functions: Set<string>;
  namespaces: Set<string>;
}

/**
 * Work out which identifiers refer to `child_process`, so `regex.exec()`,
 * `RegExp.prototype.exec` and unrelated `exec` helpers are not reported.
 * Only shell-based helpers (exec/execSync) are dangerous for injection.
 */
function childProcessBindings(source: string): ChildProcessBindings {
  const functions = new Set<string>();
  const namespaces = new Set<string>();
  const modulePattern = '[\'"](?:node:)?child_process[\'"]';

  const destructuredImport = new RegExp(
    `import\\s*(?:type\\s*)?\\{([^}]*)\\}\\s*from\\s*${modulePattern}`,
    'g',
  );
  const namespaceImport = new RegExp(
    `import\\s*(?:\\*\\s*as\\s+(\\w+)|(\\w+))\\s*from\\s*${modulePattern}`,
    'g',
  );
  const requireAssign = new RegExp(
    `(?:const|let|var)\\s+(\\w+)\\s*=\\s*require\\(\\s*${modulePattern}\\s*\\)`,
    'g',
  );
  const destructuredRequire = new RegExp(
    `(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*require\\(\\s*${modulePattern}\\s*\\)`,
    'g',
  );

  const addNames = (list: string) => {
    for (const entry of list.split(',')) {
      const parts = entry.trim().split(/\s+as\s+/);
      const imported = parts[0]?.trim();
      const local = (parts[1] ?? parts[0])?.trim();
      if (local && imported && ['exec', 'execSync'].includes(imported)) functions.add(local);
    }
  };

  let match: RegExpExecArray | null;
  while ((match = destructuredImport.exec(source)) !== null) addNames(match[1] ?? '');
  while ((match = destructuredRequire.exec(source)) !== null) addNames(match[1] ?? '');
  while ((match = namespaceImport.exec(source)) !== null) {
    const local = match[1] ?? match[2];
    if (local) namespaces.add(local);
  }
  while ((match = requireAssign.exec(source)) !== null) {
    if (match[1]) namespaces.add(match[1]);
  }

  return { functions, namespaces };
}

function isDynamicCommandArgument(argument: Token | undefined): boolean {
  if (!argument) return false;
  if (argument.type === 'string') return argument.value.includes('${');
  if (argument.type === 'punct' && (argument.value === '+' || argument.value === '(')) return true;
  if (argument.type === 'word' && (argument.value === 'undefined' || argument.value === 'null'))
    return false;
  return true;
}

interface SecretHit {
  line: number;
  rule: string;
  label: string;
}

function scanSecretsForFile(content: string): SecretHit[] {
  const hits: SecretHit[] = [];
  const lineIndex = new LineIndex(content);
  for (const pattern of SECRET_PATTERNS) {
    const regex = new RegExp(pattern.regex.source, pattern.regex.flags);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(content)) !== null) {
      if (match[0] === '') {
        regex.lastIndex += 1;
        continue;
      }
      const lineStart = content.lastIndexOf('\n', match.index) + 1;
      const lineEnd = content.indexOf('\n', match.index);
      const line = content.slice(lineStart, lineEnd === -1 ? content.length : lineEnd);
      const valid = pattern.validate ? pattern.validate(match, line) : true;
      if (valid) {
        hits.push({
          line: lineIndex.locate(match.index).line,
          rule: pattern.rule,
          label: pattern.label,
        });
      }
      if (hits.length > 200) return hits;
    }
  }
  return hits;
}

/** Comment/string aware code smell detection for JS/TS files. */
function scanCodePatterns(content: string, file: string): Finding[] {
  let source = content;
  const extension = extensionOf(file);
  if (extension === '.vue' || extension === '.svelte' || extension === '.astro') {
    const blocks = extractScriptBlocks(content);
    if (blocks.length === 0) return [];
    source = maskOutsideScripts(content, blocks);
  }
  const tokens = tokenize(source);
  const lineIndex = new LineIndex(source);
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const childProcess = childProcessBindings(source);
  let httpCount = 0;

  const add = (
    rule: string,
    index: number,
    message: string,
    suggestion: string,
    options: { severity?: Finding['severity']; confidence?: Finding['confidence'] } = {},
  ) => {
    const { line } = lineIndex.locate(index);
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
    const next = tokens[i + 1];

    if (token.type === 'string') {
      const value = token.value;
      if (value.startsWith('http://') && httpCount < MAX_HTTP_FINDINGS_PER_FILE) {
        const host = value.slice('http://'.length).split(/[/?#]/)[0]?.toLowerCase() ?? '';
        if (host !== '' && !SAFE_HTTP_HOSTS.some((safe) => host.startsWith(safe))) {
          httpCount += 1;
          add(
            'security/insecure-http',
            token.start,
            `Remote resource loaded over plain HTTP: \`${value.slice(0, 80)}\`.`,
            'Use HTTPS so responses cannot be modified in transit.',
          );
        }
      }
      continue;
    }

    if (token.type !== 'word') continue;

    if (token.value === 'eval' && next?.type === 'punct' && next.value === '(') {
      add(
        'security/dangerous-eval',
        token.start,
        '`eval()` executes a string as code.',
        'Avoid eval. Parse data with JSON.parse or a schema validator instead; eval is a direct code-injection vector.',
      );
      continue;
    }

    if (
      token.value === 'Function' &&
      tokens[i - 1]?.type === 'word' &&
      tokens[i - 1]?.value === 'new' &&
      next?.type === 'punct' &&
      next.value === '('
    ) {
      add(
        'security/new-function',
        token.start,
        '`new Function(...)` compiles strings into executable code.',
        'Avoid dynamic function creation (it is equivalent to eval). Use a lookup table of functions instead.',
      );
      continue;
    }

    // child_process.exec / execSync with a dynamic command (shell injection).
    const isDirectExec =
      childProcess.functions.has(token.value) && next?.type === 'punct' && next.value === '(';
    let isNamespacedExec = false;
    let namespacedCall = '';
    if (
      childProcess.namespaces.has(token.value) &&
      next?.type === 'punct' &&
      next.value === '.' &&
      tokens[i + 2]?.type === 'word' &&
      ['exec', 'execSync'].includes(tokens[i + 2]!.value) &&
      tokens[i + 3]?.type === 'punct' &&
      tokens[i + 3]?.value === '('
    ) {
      isNamespacedExec = true;
      namespacedCall = `${token.value}.${tokens[i + 2]!.value}`;
    }

    if (isDirectExec || isNamespacedExec) {
      const argument = tokens[i + (isNamespacedExec ? 4 : 2)];
      if (isDynamicCommandArgument(argument)) {
        const callName = isNamespacedExec ? namespacedCall : token.value;
        const template = argument?.type === 'string' && argument.value.includes('${');
        add(
          'security/child-process-injection',
          token.start,
          `\`${callName}()\` runs a shell command built from a dynamic value${template ? ' (template literal)' : ''}, which allows command injection if any part comes from user input.`,
          'Pass a fixed command with an argument array (`spawn("git", ["status"])`) and never interpolate user input into a shell string.',
          template
            ? { severity: 'high', confidence: 'likely' }
            : { severity: 'medium', confidence: 'heuristic' },
        );
      }
      continue;
    }

    if (token.value === 'dangerouslySetInnerHTML') {
      add(
        'security/dangerous-html',
        token.start,
        'React `dangerouslySetInnerHTML` renders raw HTML.',
        'Sanitise the HTML (e.g. DOMPurify) or render text instead. Untrusted HTML enables XSS.',
      );
      continue;
    }

    if (token.value === 'innerHTML' && next?.type === 'punct' && next.value === '=') {
      add(
        'security/dangerous-html',
        token.start,
        'Assigning to `innerHTML` with dynamic content enables XSS.',
        'Use `textContent` for text, or sanitise the HTML before inserting it.',
      );
      continue;
    }

    if (
      token.value === 'document' &&
      tokens[i + 1]?.value === '.' &&
      tokens[i + 2]?.value === 'write'
    ) {
      add(
        'security/dangerous-html',
        token.start,
        '`document.write()` can inject untrusted markup and blocks parsing.',
        'Build DOM nodes explicitly (createElement/insertAdjacentHTML with sanitised input).',
      );
      continue;
    }

    if (
      token.value === 'rejectUnauthorized' &&
      tokens[i + 1]?.type === 'punct' &&
      tokens[i + 1]?.value === ':' &&
      tokens[i + 2]?.type === 'word' &&
      tokens[i + 2]?.value === 'false'
    ) {
      add(
        'security/tls-verification-disabled',
        token.start,
        'TLS certificate verification is disabled (`rejectUnauthorized: false`).',
        'Remove the override. Disabling verification makes HTTPS connections vulnerable to man-in-the-middle attacks.',
      );
      continue;
    }

    if (token.value === 'createHash' && next?.type === 'punct' && next.value === '(') {
      const algorithm = tokens[i + 2];
      if (
        algorithm?.type === 'string' &&
        ['md5', 'sha1', 'md4'].includes(algorithm.value.toLowerCase())
      ) {
        add(
          'security/weak-hash',
          token.start,
          `Weak hash algorithm \`${algorithm.value}\` is used.`,
          'Use SHA-256 or stronger for integrity checks, and a password hash (bcrypt/argon2/scrypt) for passwords.',
        );
      }
      continue;
    }

    if (token.value === 'origin') {
      // cors({ origin: true }) / origin: '*'
      const colon = tokens[i + 1];
      if (colon?.type === 'punct' && colon.value === ':') {
        const value = tokens[i + 2];
        if (
          (value?.type === 'word' && value.value === 'true') ||
          (value?.type === 'string' && value.value.trim() === '*')
        ) {
          let isCorsContext = false;
          for (let j = Math.max(0, i - 12); j < i; j += 1) {
            if (tokens[j]?.value === 'cors') isCorsContext = true;
          }
          if (isCorsContext) {
            add(
              'security/wildcard-cors',
              token.start,
              'CORS accepts requests from any origin.',
              'Restrict `origin` to trusted domains. Wildcard CORS with credentials exposes authenticated data.',
            );
          }
        }
      }
    }
  }

  return findings;
}

export const securityScanner: Scanner = {
  id: 'security',
  title: 'Security',
  category: 'security',
  async run(ctx) {
    const started = Date.now();
    const candidates = ctx.files
      .filter((file) => {
        const extension = extensionOf(file);
        return (
          SECRET_SCAN_EXTENSIONS.includes(extension) ||
          (file.split('/').pop() ?? '').startsWith('.env.example') ||
          PRIVATE_KEY_FILE_PATTERN.test(file)
        );
      })
      .filter((file) => !shouldSkipSecretFile(file))
      .filter((file) => (ctx.files.sizeOf(file) ?? 0) <= 512 * 1024)
      .slice(0, 5000);

    if (ctx.files.count === 0) {
      return createSkippedCheck('security', 'Security', 'No files to scan.', Date.now() - started);
    }

    ctx.progress(`Checking ${candidates.length} files for secrets and risky patterns`);
    const contents = await ctx.files.readMany(candidates, 12);
    const findings: Finding[] = [];
    const notes: string[] = [];

    let filesWithSecrets = 0;

    for (const file of candidates) {
      const content = contents.get(file);
      if (content === undefined) continue;

      if (PRIVATE_KEY_FILE_PATTERN.test(file)) {
        findings.push(
          createFinding({
            rule: 'security/private-key',
            message: 'A private key or certificate store file is committed to the repository.',
            file,
            severity: 'high',
            confidence: 'likely',
            suggestion:
              'Remove the file from version control, rotate the key and provide it through a secret manager or CI secret instead.',
          }),
        );
      }

      const hits = scanSecretsForFile(content);
      let perFile = 0;
      for (const hit of hits) {
        if (perFile >= MAX_SECRET_FINDINGS_PER_FILE) break;
        perFile += 1;
        filesWithSecrets = 1;
        findings.push(
          createFinding({
            rule: hit.rule,
            message: `${hit.label} found in source code. The value is redacted and never written to this report.`,
            file,
            line: hit.line,
            suggestion:
              'Remove the credential from the file, rotate it (assume it is leaked once committed), and load it from an environment variable or secret manager. Add the file to .gitignore if it holds configuration.',
          }),
        );
      }
      if (hits.length > MAX_SECRET_FINDINGS_PER_FILE) {
        notes.push(
          `${file}: ${hits.length - MAX_SECRET_FINDINGS_PER_FILE} further secret-like matches not listed individually.`,
        );
      }

      const extension = extensionOf(file);
      if (
        [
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
        ].includes(extension)
      ) {
        findings.push(...scanCodePatterns(content, file));
      }
    }

    // Download-and-execute patterns in scripts and CI workflows.
    const scriptSources: Array<{ file: string; command: string }> = [];
    for (const [name, command] of Object.entries(ctx.manifest.scripts)) {
      scriptSources.push({ file: 'package.json', command: `${name}: ${command}` });
    }
    for (const file of ctx.files.filter((candidate) =>
      /^\.github\/workflows\/.+\.ya?ml$/.test(candidate),
    )) {
      const content = await ctx.files.read(file);
      if (content) scriptSources.push({ file, command: content });
    }
    for (const source of scriptSources) {
      const regex = new RegExp(CURL_PIPE_PATTERN.source, CURL_PIPE_PATTERN.flags);
      let match: RegExpExecArray | null;
      while ((match = regex.exec(source.command)) !== null) {
        findings.push(
          createFinding({
            rule: 'security/curl-pipe-shell',
            message: `Remote code is downloaded and piped into a shell: \`${match[0].slice(0, 120)}\`.`,
            file: source.file,
            suggestion:
              'Download the script, pin a checksum, and execute it in a separate, auditable step. Piping curl into sh runs arbitrary code with your credentials.',
          }),
        );
        break;
      }
    }

    // Environment files that leak secrets into the client bundle are covered by
    // the environment check; note the split so users understand the report.
    const verified = findings.filter((finding) => finding.confidence !== 'heuristic').length;
    const heuristic = findings.length - verified;
    const verifiedCount = findings.filter((finding) => finding.confidence !== 'heuristic').length;
    const heuristicCount = findings.length - verifiedCount;
    notes.unshift(
      `Scanned ${contents.size} files for ${SECRET_PATTERNS.length} credential patterns and common code weaknesses.`,
    );
    notes.push(
      `${verified} ${verified === 1 ? 'finding was' : 'findings were'} verified mechanically (exact credential formats, TLS overrides); ${heuristic} ${heuristic === 1 ? 'is a' : 'are'} heuristic pattern ${heuristic === 1 ? 'match' : 'matches'} that need review.`,
    );
    if (filesWithSecrets === 0 && verified === 0) {
      notes.push(
        'No hardcoded credentials were detected. This is not a guarantee that the project is secure.',
      );
    }

    return createCheckResult('security', 'Security', findings, Date.now() - started, {
      summary:
        findings.length === 0
          ? 'No known anti-patterns detected'
          : `${findings.length} potential ${findings.length === 1 ? 'issue' : 'issues'} (${verifiedCount} verified, ${heuristicCount} heuristic)`,
      notes,
    });
  },
};

export { SECRET_PATTERNS, PRIVATE_KEY_FILE_PATTERN, CURL_PIPE_PATTERN } from './patterns.js';
