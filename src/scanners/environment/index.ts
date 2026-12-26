import { createCheckResult, createFinding, createSkippedCheck } from '../../core/finding.js';
import type { Scanner } from '../../types/findings.js';
import type { Finding } from '../../types/findings.js';
import {
  PUBLIC_ENV_PREFIXES,
  SECRET_NAME_HINTS,
  WELL_KNOWN_ENV_VARS,
} from '../../core/constants.js';
import { isGitIgnored, listTrackedFiles } from '../../utils/git.js';
import { extractEnvReferences, type EnvReference } from './references.js';
import { readEnvFiles } from './envFiles.js';

function publicPrefixOf(name: string, extraPrefixes: readonly string[]): string | null {
  for (const prefix of [...PUBLIC_ENV_PREFIXES, ...extraPrefixes]) {
    if (name.startsWith(prefix)) return prefix;
  }
  return null;
}

function looksSecret(name: string): boolean {
  const upper = name.toUpperCase();
  return SECRET_NAME_HINTS.some((hint) => upper.includes(hint));
}

export const environmentScanner: Scanner = {
  id: 'environment',
  title: 'Environment',
  category: 'environment',
  async run(ctx) {
    const started = Date.now();
    const sourceFiles = ctx.files.sourceFiles();
    if (sourceFiles.length === 0) {
      return createSkippedCheck(
        'environment',
        'Environment',
        'No source files to analyse.',
        Date.now() - started,
      );
    }

    const contents = await ctx.files.readMany(sourceFiles);
    const references: EnvReference[] = [];
    for (const file of sourceFiles) {
      const content = contents.get(file);
      if (content === undefined) continue;
      references.push(...extractEnvReferences(content, file));
    }

    const env = await readEnvFiles(ctx.files, ctx.config.environment.envFiles);
    const ignored = new Set([
      ...WELL_KNOWN_ENV_VARS,
      ...ctx.config.environment.ignore,
      ...ctx.config.environment.publicPrefixes.map((prefix) => `${prefix}*`),
    ]);
    const isIgnored = (name: string) =>
      ignored.has(name) || name.startsWith('npm_') || name.startsWith('NODE_');

    const findings: Finding[] = [];
    const notes: string[] = [];
    const grouped = new Map<string, EnvReference[]>();
    for (const reference of references) {
      if (isIgnored(reference.name)) continue;
      const list = grouped.get(reference.name) ?? [];
      list.push(reference);
      grouped.set(reference.name, list);
    }

    notes.push(
      `${grouped.size} environment variable${grouped.size === 1 ? '' : 's'} referenced in ${sourceFiles.length} files; ${env.files.length} env file${env.files.length === 1 ? '' : 's'}, ${env.examples.length} example file${env.examples.length === 1 ? '' : 's'}.`,
    );

    // -------------------------------------------------- missing definitions
    for (const [name, sites] of grouped) {
      const provided = env.provided.has(name);
      const documented = env.documented.has(name);
      if (provided || documented) continue;
      const [first] = sites;
      findings.push(
        createFinding({
          rule: 'env/missing-variable',
          message: `\`${name}\` is read in ${sites.length} place${sites.length === 1 ? '' : 's'} but is not defined in any .env file and is not documented in an example file. It will be \`undefined\` unless the deployment platform provides it.`,
          ...(first ? { file: first.file, line: first.line } : {}),
          suggestion: `Document it in .env.example (without a real value) and provide it in your environment. Accessing a missing variable usually fails silently or with a runtime error.`,
        }),
      );
    }

    // ---------------------------------------------------- undocumented keys
    for (const [name, files] of env.provided) {
      if (env.documented.has(name)) continue;
      if (isIgnored(name)) continue;
      findings.push(
        createFinding({
          rule: 'env/undocumented-variable',
          message: `\`${name}\` is set in ${files[0]} but missing from .env.example.`,
          file: files[0],
          suggestion:
            'Add the key (without a value) to .env.example so other developers and CI know it is required.',
        }),
      );
    }

    // --------------------------------------------------------- unused keys
    let unused = 0;
    for (const [name] of env.documented) {
      if (grouped.has(name) || env.provided.has(name) || isIgnored(name)) continue;
      unused += 1;
      if (unused <= 15) {
        findings.push(
          createFinding({
            rule: 'env/unused-variable',
            message: `\`${name}\` is documented in an example env file but never referenced in source code.`,
            file: env.examples[0],
            suggestion: 'Remove it from the example file, or use it in code if it was forgotten.',
          }),
        );
      }
    }
    if (unused > 15) notes.push(`${unused - 15} further unused example variables not listed.`);

    // -------------------------------------------------- public secrets
    for (const [name, sites] of grouped) {
      const prefix = publicPrefixOf(name, ctx.config.environment.publicPrefixes);
      if (prefix === null || !looksSecret(name)) continue;
      const [first] = sites;
      findings.push(
        createFinding({
          rule: 'env/secret-exposed-to-client',
          message: `\`${name}\` starts with \`${prefix}\`, so bundlers inline it into client-side JavaScript. Its name suggests a secret.`,
          ...(first ? { file: first.file, line: first.line } : {}),
          suggestion: `Anything with the \`${prefix}\` prefix is public. Keep credentials server-side and expose only non-sensitive configuration to the browser.`,
        }),
      );
    }

    // ------------------------------------------------ committed env files
    if (ctx.project.isGitRepo) {
      const tracked = new Set(listTrackedFiles(ctx.root));
      for (const file of env.files) {
        if (!tracked.has(file)) continue;
        findings.push(
          createFinding({
            rule: 'env/env-file-committed',
            message: `${file} is tracked by git. Committed environment files leak credentials into the repository history.`,
            file,
            suggestion:
              'Remove the file from version control (`git rm --cached <file>`), add it to .gitignore, rotate any secrets it contained and commit a .env.example instead. VibeCheck never reads or prints the contents.',
          }),
        );
      }
      if (env.files.length > 0 && ctx.project.hasGitignore) {
        const notIgnored = env.files.filter((file) => !isGitIgnored(ctx.root, file));
        for (const file of notIgnored.slice(0, 3)) {
          if (tracked.has(file)) continue;
          findings.push(
            createFinding({
              rule: 'env/env-not-ignored',
              message: `${file} exists but is not ignored by git.`,
              file: '.gitignore',
              suggestion:
                'Add `.env*` (with an exception for `.env.example`) to .gitignore before committing.',
            }),
          );
        }
      }
    } else {
      notes.push(
        'Git is not available or this is not a repository; committed-file checks were skipped.',
      );
    }

    // ------------------------------------------------------ syntax problems
    for (const error of env.errors.slice(0, 10)) {
      findings.push(
        createFinding({
          rule: 'env/invalid-file-syntax',
          message: `${error.file}:${error.line} — ${error.message}`,
          file: error.file,
          line: error.line,
          suggestion:
            'Use the KEY=value format, one per line, and quote values that contain spaces.',
        }),
      );
    }
    for (const duplicate of env.duplicates.slice(0, 5)) {
      findings.push(
        createFinding({
          rule: 'env/invalid-file-syntax',
          message: `\`${duplicate.key}\` is defined more than once in ${duplicate.file}.`,
          file: duplicate.file,
          suggestion:
            'Remove the duplicate: only one value can win, which makes configuration ambiguous.',
        }),
      );
    }

    if (env.examples.length === 0 && grouped.size > 0) {
      findings.push(
        createFinding({
          rule: 'env/missing-example-file',
          message: 'The project reads environment variables but has no .env.example.',
          suggestion:
            'Add a .env.example that lists every required key with placeholder values. This is the safest way to document configuration without leaking secrets.',
        }),
      );
    }

    if (env.files.length > 0) {
      notes.push(`Env files (values never read): ${env.files.join(', ')}`);
    }

    return createCheckResult('environment', 'Environment', findings, Date.now() - started, {
      summary:
        grouped.size === 0
          ? 'No environment variables used'
          : `${grouped.size} variable${grouped.size === 1 ? '' : 's'} referenced`,
      notes,
    });
  },
};

export { extractEnvReferences } from './references.js';
export { readEnvFiles, parseEnvKeys } from './envFiles.js';
