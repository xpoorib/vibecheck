import { makeFinding } from '../finding.js';
import { redactSnippet } from '../security/redact.js';
import type { Analyzer, Finding, Severity } from '../types/index.js';

interface Rule {
  id: string;
  severity: Severity;
  title: string;
  message: string;
  suggestion: string;
  re: RegExp;
  confidence?: 'high' | 'medium' | 'low';
}

const RULES: Rule[] = [
  {
    id: 'security/aws-access-key',
    severity: 'critical',
    title: 'AWS access key ID exposed',
    message: 'A string matching the AWS access key ID pattern was found in source.',
    suggestion:
      'Revoke and rotate the key immediately; load credentials from the environment or a secret manager.',
    re: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    id: 'security/private-key',
    severity: 'critical',
    title: 'Private key material in source',
    message: 'PEM private key material was found in source code.',
    suggestion: 'Remove the key, rotate it, and store key material outside the repository.',
    re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/,
  },
  {
    id: 'security/github-token',
    severity: 'critical',
    title: 'GitHub token exposed',
    message: 'A string matching a GitHub token pattern was found in source.',
    suggestion: 'Revoke the token and load it from the environment in CI.',
    re: /\bgithub_pat_[A-Za-z0-9_]{20,}|\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  },
  {
    id: 'security/generic-api-key',
    severity: 'high',
    title: 'Hardcoded API key or secret',
    message: 'A hardcoded credential-like assignment was detected.',
    suggestion: 'Move the value to an environment variable / secret manager and rotate it.',
    re: /\b(?:api[_-]?key|secret|access[_-]?token|auth[_-]?token)\b\s*[:=]\s*(["'`])[A-Za-z0-9_\-.\/+=]{12,}\1/i,
    confidence: 'medium',
  },
  {
    id: 'security/hardcoded-password',
    severity: 'high',
    title: 'Hardcoded password',
    message: 'A password-like assignment with a literal value was detected.',
    suggestion: 'Never hardcode passwords; use env vars or a secret manager.',
    re: /\b(?:password|passwd|pwd)\b\s*[:=]\s*(["'`])[^"'`\n]{4,}\1/i,
    confidence: 'medium',
  },
  {
    id: 'security/jwt-literal',
    severity: 'medium',
    title: 'Hardcoded JWT-like token',
    message: 'A JWT-shaped literal was found; ensure it is not a real long-lived token.',
    suggestion: 'Do not embed tokens in source; obtain them at runtime.',
    re: /\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\b/,
    confidence: 'medium',
  },
  {
    id: 'security/eval',
    severity: 'high',
    title: 'Use of eval()',
    message:
      'eval() executes arbitrary strings as code and is a code-injection risk if input is untrusted.',
    suggestion: 'Replace with a safe parser or explicit dispatch. Never eval user input.',
    re: /\beval\s*\(/,
  },
  {
    id: 'security/new-function',
    severity: 'medium',
    title: 'Use of Function constructor',
    message: 'The Function constructor compiles strings to code, similar to eval().',
    suggestion: 'Avoid dynamic code generation from untrusted input.',
    re: /\bnew\s+Function\s*\(/,
  },
  {
    id: 'security/child-process-interpolation',
    severity: 'medium',
    title: 'Shell command built with string interpolation',
    message:
      'A shell command appears to be built by interpolating variables into a command string.',
    suggestion: 'Use execFile/spawn with an argument array (no shell) and validate inputs.',
    re: /\bexec(?:Sync)?\s*\(\s*`[^`]*\$\{/,
    confidence: 'medium',
  },
  {
    id: 'security/document-write',
    severity: 'medium',
    title: 'document.write usage',
    message: 'document.write can lead to XSS when fed untrusted data.',
    suggestion: 'Use DOM APIs with textContent or a sanitizer.',
    re: /\bdocument\.write\s*\(/,
  },
  {
    id: 'security/innerhtml',
    severity: 'low',
    title: 'innerHTML assignment',
    message: 'Assigning to innerHTML with dynamic data can create XSS sinks in browsers.',
    suggestion:
      'Prefer textContent, or sanitize with a vetted library (e.g. DOMPurify) before assigning HTML.',
    re: /\.innerHTML\s*=/,
    confidence: 'medium',
  },
  {
    id: 'security/insecure-http',
    severity: 'low',
    title: 'Plaintext HTTP URL',
    message:
      'An http:// URL was found; traffic and credentials over plaintext HTTP can be intercepted.',
    suggestion: 'Use https:// for remote endpoints (localhost development URLs are usually fine).',
    re: /["'`]http:\/\/(?!localhost|127\.0\.0\.1|\[::1\])[^\s"'`]+["'`]/,
    confidence: 'medium',
  },
  {
    id: 'security/tls-verify-disabled',
    severity: 'high',
    title: 'TLS certificate verification disabled',
    message:
      'TLS verification appears to be disabled (rejectUnauthorized: false / NODE_TLS_REJECT_UNAUTHORIZED=0).',
    suggestion: 'Enable certificate verification; only disable it in isolated tests.',
    re: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']?0/,
  },
  {
    id: 'security/path-traversal-heuristic',
    severity: 'low',
    title: 'Possible path traversal via concatenation',
    message:
      'A filesystem path is built by concatenating unvalidated input with ".." segments or raw variables.',
    suggestion:
      'Resolve the final path and assert it stays inside the intended directory before accessing the filesystem.',
    re: /(?:path\.(?:join|resolve)\s*\([^)]*['"]\.\.|['"]\.\.['"]\s*\+|\+\s*['"]\.\.)/,
    confidence: 'low',
  },
];

export const securityAnalyzer: Analyzer = {
  id: 'security',
  name: 'Security Analyzer',
  description:
    'Heuristic secret-exposure and dangerous-pattern checks. Findings are evidence-based hints, not proof of exploitability.',
  run(ctx) {
    const findings: Finding[] = [];
    const FS_CONTEXT =
      /(fs\.|readFile|writeFile|createReadStream|createWriteStream|sendFile|path\.(join|resolve))/;
    for (const file of ctx.files) {
      if (/\.(json)$/.test(file.relPath) && file.relPath !== 'package.json') {
        // still scan JSON for secrets below, others rules mostly code-oriented; keep simple: scan all
      }
      const isExample = /\.example|\.sample|\.template/.test(file.relPath);
      file.lines.forEach((line, idx) => {
        for (const rule of RULES) {
          const m = line.match(rule.re);
          if (m) {
            // Skip matches that are merely quoted documentation/pattern definitions (e.g. a rule table mentioning eval).
            const matchIdx = m.index ?? 0;
            const before = line.slice(0, matchIdx);
            const openQuotes = (before.match(/['"`]/g) ?? []).length;
            const inQuotes = openQuotes % 2 === 1;
            if (
              inQuotes &&
              !rule.id.startsWith('security/aws') &&
              !rule.id.startsWith('security/private') &&
              !rule.id.startsWith('security/github') &&
              !rule.id.startsWith('security/jwt')
            )
              continue;
            if (rule.id === 'security/path-traversal-heuristic' && !FS_CONTEXT.test(line)) continue;
            if (/^\s*(id|title|message|re|suggestion):/.test(line)) continue;
            // env example placeholders like API_KEY=your_key_here are not secrets
            if (isExample && /your[_-]|example|placeholder|xxxx|<.*>/i.test(line)) continue;
            if (line.includes('// vibecheck-allow')) continue;
            findings.push(
              makeFinding({
                ruleId: rule.id,
                analyzer: 'security',
                severity: rule.severity,
                title: rule.title,
                message: rule.message,
                file: file.relPath,
                line: idx + 1,
                evidence: redactSnippet(line),
                suggestion: rule.suggestion,
                confidence: rule.confidence ?? 'high',
              }),
            );
          }
        }
        // generic private key in non-allowed files already covered; check for `-----BEGIN` etc done
      });
    }
    return { findings };
  },
};
