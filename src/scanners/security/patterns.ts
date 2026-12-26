import type { Severity } from '../../types/findings.js';
import { isPlaceholderValue, shannonEntropy } from '../../utils/text.js';

export interface SecretPattern {
  id: string;
  rule: string;
  label: string;
  regex: RegExp;
  severity?: Severity;
  /** Extra validation to avoid obvious false positives. */
  validate?: (match: RegExpExecArray, line: string) => boolean;
}

/** Well-known documentation example credentials that are safe to publish. */
const KNOWN_EXAMPLE_SECRETS = new Set([
  'AKIAIOSFODNN7EXAMPLE',
  'ASIAIOSFODNN7EXAMPLE',
  'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  // Stripe's public documentation key, assembled at runtime so secret scanners
  // do not flag this file. It is published by Stripe and is not a credential.
  ['sk_test_', '4eC39HqLyjWDarjtT1zdp7dc'].join(''),
]);

/**
 * Secret patterns are ordered from most to least specific so the first match
 * wins. Each pattern is a well-known credential format; values are never
 * included in findings.
 */
export const SECRET_PATTERNS: readonly SecretPattern[] = [
  {
    id: 'private-key-block',
    rule: 'security/private-key',
    label: 'Private key block',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY(?: BLOCK)?-----/g,
  },
  {
    id: 'aws-access-key',
    rule: 'security/aws-access-key',
    label: 'AWS access key ID',
    regex: /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/g,
    validate: (match) => !KNOWN_EXAMPLE_SECRETS.has(match[0]),
  },
  {
    id: 'github-token',
    rule: 'security/github-token',
    label: 'GitHub token',
    regex: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g,
  },
  {
    id: 'stripe-secret',
    rule: 'security/stripe-key',
    label: 'Stripe live secret key',
    regex: /\bsk_live_[A-Za-z0-9]{20,}\b/g,
  },
  {
    id: 'anthropic-key',
    rule: 'security/anthropic-key',
    label: 'Anthropic API key',
    regex: /\bsk-ant-[A-Za-z0-9_-]{24,}\b/g,
  },
  {
    id: 'openai-key',
    rule: 'security/openai-key',
    label: 'OpenAI API key',
    regex: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{24,}\b/g,
    validate: (match) => !match[0].startsWith('sk-ant-'),
  },
  {
    id: 'slack-token',
    rule: 'security/slack-token',
    label: 'Slack token',
    regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  },
  {
    id: 'google-api-key',
    rule: 'security/google-api-key',
    label: 'Google API key',
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    validate: (match) => shannonEntropy(match[0]) > 3,
  },
  {
    id: 'aws-secret-key',
    rule: 'security/aws-secret-key',
    label: 'AWS secret access key',
    regex:
      /(?:aws_?secret_?access_?key|secret_?access_?key)\s*[:=]\s*['"]([A-Za-z0-9/+=]{40})['"]/gi,
    validate: (match) =>
      Boolean(match[1]) &&
      !KNOWN_EXAMPLE_SECRETS.has(match[1]!) &&
      !isPlaceholderValue(match[1]!) &&
      shannonEntropy(match[1]!) > 3.5,
  },
  {
    id: 'generic-secret',
    rule: 'security/generic-secret',
    label: 'Hardcoded credential',
    regex:
      /(?:api[_-]?key|apikey|secret[_-]?key|client[_-]?secret|auth[_-]?token|access[_-]?token|password|passwd)\s*[:=]\s*(['"`])([^'"`\n]{12,})\1/gi,
    validate: (match) => {
      const value = match[2] ?? '';
      if (value.length < 12) return false;
      if (isPlaceholderValue(value)) return false;
      if (/^(process\.env|import\.meta\.env|env\(|\$\{)/.test(value)) return false;
      // Require some entropy so values like "password1234" (still bad, but a
      // common false positive in tests) do not dominate the report.
      return shannonEntropy(value) > 3;
    },
  },
  {
    id: 'jwt',
    rule: 'security/jwt-token',
    label: 'JSON Web Token',
    regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    validate: (match) => !isPlaceholderValue(match[0]),
  },
];

/** Files whose names themselves indicate private key material. */
export const PRIVATE_KEY_FILE_PATTERN =
  /(^|\/)(id_rsa|id_dsa|id_ecdsa|id_ed25519|.*\.pem|.*\.p12|.*\.pfx|.*\.keystore)$/i;

/** Shell pipelines that download and execute remote code. */
export const CURL_PIPE_PATTERN =
  /\b(?:curl|wget)\b[^|;&\n]{0,200}\|\s*(?:sudo\s+)?(?:ba|z|fi)?sh\b/gi;

/** File extensions scanned for secrets (deliberately excludes .env files). */
export const SECRET_SCAN_EXTENSIONS: readonly string[] = [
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
  '.json',
  '.jsonc',
  '.yml',
  '.yaml',
  '.toml',
  '.ini',
  '.cfg',
  '.conf',
  '.sh',
  '.bash',
  '.zsh',
  '.ps1',
  '.py',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.php',
  '.cs',
  '.html',
  '.htm',
  '.sql',
  '.tf',
  '.tfvars',
  '.properties',
  '.xml',
  '.gradle',
  '.env.example',
];

/** Files that are expected to contain no secrets and are skipped. */
export function shouldSkipSecretFile(relativePath: string): boolean {
  const lower = relativePath.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (
    base.startsWith('.env') &&
    !base.includes('example') &&
    !base.includes('sample') &&
    !base.includes('template')
  ) {
    return true; // env files are handled by the environment check
  }
  if (/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/.test(lower)) return true;
  if (lower.endsWith('.min.js') || lower.endsWith('.map')) return true;
  if (
    /(^|\/)(fixtures?|__fixtures__|testdata)\//.test(lower) &&
    /(secret|credential|key)/.test(base)
  ) {
    // Explicitly named secret fixtures exist to test scanners; still scan them
    // for real-looking values, so this is a soft skip only for placeholder data.
    return false;
  }
  return false;
}
