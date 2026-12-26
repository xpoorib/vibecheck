import type { Category, Confidence, Severity } from '../types/findings.js';

export interface RuleDefinition {
  /** Default severity; scanners may override (e.g. audit severities). */
  severity: Severity;
  confidence: Confidence;
  category: Category;
  title: string;
  /** Anchor in docs/rules.md. */
  docs?: string;
}

/**
 * The single source of truth for every rule VibeCheck can emit.
 *
 * Rules have stable ids so users can silence or re-grade them in
 * `vibecheck.config.json` without worrying about implementation details.
 */
export const RULES = {
  // ----------------------------------------------------------------- project
  'project/invalid-package-json': {
    severity: 'critical',
    confidence: 'confirmed',
    category: 'project',
    title: 'package.json is not valid JSON',
    docs: 'project',
  },
  'project/missing-package-json': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'project',
    title: 'No package.json found',
    docs: 'project',
  },
  'project/no-source-files': {
    severity: 'medium',
    confidence: 'confirmed',
    category: 'project',
    title: 'No source files found',
    docs: 'project',
  },
  'structure/missing-node-modules': {
    severity: 'medium',
    confidence: 'confirmed',
    category: 'project',
    title: 'Dependencies are not installed',
    docs: 'structure',
  },
  'structure/missing-entry-point': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'project',
    title: 'Declared entry point does not exist',
    docs: 'structure',
  },
  'structure/missing-tsconfig': {
    severity: 'medium',
    confidence: 'likely',
    category: 'project',
    title: 'TypeScript project without tsconfig.json',
    docs: 'structure',
  },
  'structure/invalid-tsconfig': {
    severity: 'medium',
    confidence: 'confirmed',
    category: 'project',
    title: 'tsconfig.json could not be parsed',
    docs: 'structure',
  },
  'structure/ts-strict-disabled': {
    severity: 'low',
    confidence: 'likely',
    category: 'project',
    title: 'TypeScript strict mode is disabled',
    docs: 'structure',
  },
  'structure/missing-gitignore-entries': {
    severity: 'low',
    confidence: 'likely',
    category: 'project',
    title: 'Important .gitignore entries are missing',
    docs: 'structure',
  },
  'structure/missing-readme': {
    severity: 'info',
    confidence: 'confirmed',
    category: 'project',
    title: 'No README found',
    docs: 'structure',
  },
  'structure/missing-license': {
    severity: 'info',
    confidence: 'confirmed',
    category: 'project',
    title: 'No license file found',
    docs: 'structure',
  },
  'structure/no-tests': {
    severity: 'low',
    confidence: 'likely',
    category: 'project',
    title: 'No test setup detected',
    docs: 'structure',
  },
  'structure/missing-lockfile': {
    severity: 'low',
    confidence: 'confirmed',
    category: 'project',
    title: 'No lockfile found',
    docs: 'structure',
  },
  'structure/multiple-lockfiles': {
    severity: 'low',
    confidence: 'confirmed',
    category: 'project',
    title: 'Multiple lockfiles found',
    docs: 'structure',
  },
  'structure/node-engine-mismatch': {
    severity: 'medium',
    confidence: 'confirmed',
    category: 'project',
    title: 'Current Node.js version is outside the declared range',
    docs: 'structure',
  },
  'structure/duplicate-routers': {
    severity: 'low',
    confidence: 'likely',
    category: 'project',
    title: 'Conflicting routing conventions detected',
    docs: 'structure',
  },

  // ----------------------------------------------------------------- imports
  'imports/unresolved-relative': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'imports',
    title: 'Import cannot be resolved',
    docs: 'imports',
  },
  'imports/unresolved-alias': {
    severity: 'medium',
    confidence: 'likely',
    category: 'imports',
    title: 'Path alias import cannot be resolved',
    docs: 'imports',
  },
  'imports/missing-package': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'dependencies',
    title: 'Imported package is not declared',
    docs: 'imports',
  },
  'imports/package-not-installed': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'dependencies',
    title: 'Declared dependency is not installed',
    docs: 'imports',
  },
  'imports/unresolved-package': {
    severity: 'medium',
    confidence: 'likely',
    category: 'dependencies',
    title: 'Package import could not be resolved',
    docs: 'imports',
  },
  'imports/case-mismatch': {
    severity: 'medium',
    confidence: 'confirmed',
    category: 'imports',
    title: 'Import path case does not match the file on disk',
    docs: 'imports',
  },
  'imports/outside-root': {
    severity: 'medium',
    confidence: 'likely',
    category: 'imports',
    title: 'Import points outside the project',
    docs: 'imports',
  },
  'imports/circular': {
    severity: 'medium',
    confidence: 'likely',
    category: 'imports',
    title: 'Circular dependency detected',
    docs: 'imports',
  },
  'imports/missing-esm-extension': {
    severity: 'medium',
    confidence: 'likely',
    category: 'imports',
    title: 'Relative ESM import is missing a file extension',
    docs: 'imports',
  },
  'imports/scope-mismatch': {
    severity: 'low',
    confidence: 'heuristic',
    category: 'imports',
    title: 'Import crosses package boundaries',
    docs: 'imports',
  },

  // ------------------------------------------------------------ dependencies
  'deps/invalid-range': {
    severity: 'medium',
    confidence: 'confirmed',
    category: 'dependencies',
    title: 'Invalid dependency version range',
    docs: 'dependencies',
  },
  'deps/missing-version': {
    severity: 'medium',
    confidence: 'confirmed',
    category: 'dependencies',
    title: 'Package has no version',
    docs: 'dependencies',
  },
  'deps/missing-name': {
    severity: 'low',
    confidence: 'confirmed',
    category: 'dependencies',
    title: 'Package has no name',
    docs: 'dependencies',
  },
  'deps/not-installed': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'dependencies',
    title: 'Dependency directory is missing',
    docs: 'dependencies',
  },
  'deps/lockfile-out-of-sync': {
    severity: 'medium',
    confidence: 'confirmed',
    category: 'dependencies',
    title: 'Lockfile does not include a declared dependency',
    docs: 'dependencies',
  },
  'deps/wildcard-range': {
    severity: 'low',
    confidence: 'likely',
    category: 'dependencies',
    title: 'Dependency uses a wildcard version',
    docs: 'dependencies',
  },
  'deps/local-path': {
    severity: 'low',
    confidence: 'heuristic',
    category: 'dependencies',
    title: 'Dependency points to a local path',
    docs: 'dependencies',
  },
  'deps/vulnerability': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'dependencies',
    title: 'Known vulnerability in a dependency',
    docs: 'dependencies',
  },
  'deps/outdated': {
    severity: 'low',
    confidence: 'confirmed',
    category: 'dependencies',
    title: 'Dependency is behind the latest version',
    docs: 'dependencies',
  },
  'deps/audit-unavailable': {
    severity: 'info',
    confidence: 'confirmed',
    category: 'dependencies',
    title: 'Vulnerability audit could not run',
    docs: 'dependencies',
  },

  // ------------------------------------------------------------- environment
  'env/missing-variable': {
    severity: 'medium',
    confidence: 'likely',
    category: 'environment',
    title: 'Environment variable is never provided',
    docs: 'environment',
  },
  'env/undocumented-variable': {
    severity: 'low',
    confidence: 'likely',
    category: 'environment',
    title: 'Environment variable is undocumented',
    docs: 'environment',
  },
  'env/unused-variable': {
    severity: 'info',
    confidence: 'likely',
    category: 'environment',
    title: 'Environment variable is declared but unused',
    docs: 'environment',
  },
  'env/env-file-committed': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'environment',
    title: 'Environment file is tracked by git',
    docs: 'environment',
  },
  'env/env-not-ignored': {
    severity: 'medium',
    confidence: 'likely',
    category: 'environment',
    title: 'Environment files are not ignored by git',
    docs: 'environment',
  },
  'env/secret-exposed-to-client': {
    severity: 'high',
    confidence: 'likely',
    category: 'security',
    title: 'Secret-looking value is exposed to the client bundle',
    docs: 'environment',
  },
  'env/invalid-file-syntax': {
    severity: 'low',
    confidence: 'confirmed',
    category: 'environment',
    title: 'Malformed environment file',
    docs: 'environment',
  },
  'env/missing-example-file': {
    severity: 'low',
    confidence: 'likely',
    category: 'environment',
    title: 'No .env.example file',
    docs: 'environment',
  },

  // ---------------------------------------------------------------- security
  'security/private-key': {
    severity: 'critical',
    confidence: 'confirmed',
    category: 'security',
    title: 'Private key material found in source',
    docs: 'security',
  },
  'security/aws-access-key': {
    severity: 'critical',
    confidence: 'confirmed',
    category: 'security',
    title: 'AWS access key ID found in source',
    docs: 'security',
  },
  'security/github-token': {
    severity: 'critical',
    confidence: 'confirmed',
    category: 'security',
    title: 'GitHub token found in source',
    docs: 'security',
  },
  'security/stripe-key': {
    severity: 'critical',
    confidence: 'confirmed',
    category: 'security',
    title: 'Stripe live secret key found in source',
    docs: 'security',
  },
  'security/slack-token': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'security',
    title: 'Slack token found in source',
    docs: 'security',
  },
  'security/google-api-key': {
    severity: 'high',
    confidence: 'likely',
    category: 'security',
    title: 'Google API key found in source',
    docs: 'security',
  },
  'security/openai-key': {
    severity: 'critical',
    confidence: 'confirmed',
    category: 'security',
    title: 'OpenAI API key found in source',
    docs: 'security',
  },
  'security/anthropic-key': {
    severity: 'critical',
    confidence: 'confirmed',
    category: 'security',
    title: 'Anthropic API key found in source',
    docs: 'security',
  },
  'security/generic-secret': {
    severity: 'high',
    confidence: 'heuristic',
    category: 'security',
    title: 'Hardcoded credential',
    docs: 'security',
  },
  'security/jwt-token': {
    severity: 'medium',
    confidence: 'heuristic',
    category: 'security',
    title: 'JSON Web Token found in source',
    docs: 'security',
  },
  'security/dangerous-eval': {
    severity: 'medium',
    confidence: 'likely',
    category: 'security',
    title: 'Dynamic code evaluation',
    docs: 'security',
  },
  'security/new-function': {
    severity: 'medium',
    confidence: 'likely',
    category: 'security',
    title: 'Function constructor used to build code',
    docs: 'security',
  },
  'security/child-process-injection': {
    severity: 'high',
    confidence: 'likely',
    category: 'security',
    title: 'Shell command built from dynamic input',
    docs: 'security',
  },
  'security/dangerous-html': {
    severity: 'low',
    confidence: 'heuristic',
    category: 'security',
    title: 'HTML injected without sanitisation',
    docs: 'security',
  },
  'security/insecure-http': {
    severity: 'low',
    confidence: 'heuristic',
    category: 'security',
    title: 'Remote resource loaded over plain HTTP',
    docs: 'security',
  },
  'security/tls-verification-disabled': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'security',
    title: 'TLS certificate verification disabled',
    docs: 'security',
  },
  'security/weak-hash': {
    severity: 'low',
    confidence: 'heuristic',
    category: 'security',
    title: 'Weak cryptographic hash',
    docs: 'security',
  },
  'security/wildcard-cors': {
    severity: 'low',
    confidence: 'heuristic',
    category: 'security',
    title: 'Permissive CORS configuration',
    docs: 'security',
  },
  'security/curl-pipe-shell': {
    severity: 'high',
    confidence: 'heuristic',
    category: 'security',
    title: 'Script pipes a remote download into a shell',
    docs: 'security',
  },
  'security/aws-secret-key': {
    severity: 'critical',
    confidence: 'heuristic',
    category: 'security',
    title: 'Possible AWS secret access key',
    docs: 'security',
  },

  // ----------------------------------------------------------------- quality
  'quality/todo-marker': {
    severity: 'info',
    confidence: 'confirmed',
    category: 'quality',
    title: 'TODO marker',
    docs: 'quality',
  },
  'quality/fixme-marker': {
    severity: 'low',
    confidence: 'confirmed',
    category: 'quality',
    title: 'FIXME marker',
    docs: 'quality',
  },
  'quality/empty-function': {
    severity: 'medium',
    confidence: 'heuristic',
    category: 'quality',
    title: 'Empty function body',
    docs: 'quality',
  },
  'quality/not-implemented': {
    severity: 'medium',
    confidence: 'confirmed',
    category: 'quality',
    title: 'Implementation is missing',
    docs: 'quality',
  },
  'quality/swallowed-error': {
    severity: 'low',
    confidence: 'heuristic',
    category: 'quality',
    title: 'Error is swallowed',
    docs: 'quality',
  },
  'quality/assignment-in-condition': {
    severity: 'medium',
    confidence: 'likely',
    category: 'quality',
    title: 'Assignment used as a condition',
    docs: 'quality',
  },
  'quality/debugger-statement': {
    severity: 'low',
    confidence: 'confirmed',
    category: 'quality',
    title: 'debugger statement left in code',
    docs: 'quality',
  },
  'quality/focused-test': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'quality',
    title: 'Focused test skips the rest of the suite',
    docs: 'quality',
  },
  'quality/skipped-test': {
    severity: 'low',
    confidence: 'confirmed',
    category: 'quality',
    title: 'Test is disabled',
    docs: 'quality',
  },
  'quality/ts-ignore': {
    severity: 'low',
    confidence: 'likely',
    category: 'quality',
    title: 'Type checking is suppressed',
    docs: 'quality',
  },
  'quality/unused-file': {
    severity: 'low',
    confidence: 'heuristic',
    category: 'quality',
    title: 'File is not imported anywhere',
    docs: 'quality',
  },

  // ---------------------------------------------------------------- tooling
  'typescript/type-error': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'tooling',
    title: 'TypeScript type error',
    docs: 'tooling',
  },
  'typescript/compile-failed': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'tooling',
    title: 'TypeScript compilation failed',
    docs: 'tooling',
  },
  'eslint/error': {
    severity: 'medium',
    confidence: 'confirmed',
    category: 'tooling',
    title: 'ESLint error',
    docs: 'tooling',
  },
  'eslint/warning': {
    severity: 'low',
    confidence: 'confirmed',
    category: 'tooling',
    title: 'ESLint warning',
    docs: 'tooling',
  },
  'eslint/config-error': {
    severity: 'medium',
    confidence: 'confirmed',
    category: 'tooling',
    title: 'ESLint could not run',
    docs: 'tooling',
  },

  // ------------------------------------------------------------------ build
  'build/failed': {
    severity: 'critical',
    confidence: 'confirmed',
    category: 'build',
    title: 'Build failed',
    docs: 'build',
  },
  'build/timeout': {
    severity: 'high',
    confidence: 'confirmed',
    category: 'build',
    title: 'Build timed out',
    docs: 'build',
  },
} as const satisfies Record<string, RuleDefinition>;

export type RuleId = keyof typeof RULES;

export function getRule(rule: string): RuleDefinition | undefined {
  return (RULES as Record<string, RuleDefinition>)[rule];
}

export function isKnownRule(rule: string): rule is RuleId {
  return Object.prototype.hasOwnProperty.call(RULES, rule);
}

/** All rules grouped by category, used by docs and `--list-rules`. */
export function rulesByCategory(): Map<Category, Array<{ id: string; rule: RuleDefinition }>> {
  const grouped = new Map<Category, Array<{ id: string; rule: RuleDefinition }>>();
  for (const [id, rule] of Object.entries(RULES) as Array<[string, RuleDefinition]>) {
    const list = grouped.get(rule.category) ?? [];
    list.push({ id, rule });
    grouped.set(rule.category, list);
  }
  for (const list of grouped.values()) list.sort((a, b) => (a.id < b.id ? -1 : 1));
  return grouped;
}
