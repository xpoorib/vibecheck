import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

export function makeProject(files: Record<string, string>): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), 'vibecheck-test-'));
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, 'utf8');
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

export const VALID_TS_PROJECT: Record<string, string> = {
  'package.json': JSON.stringify(
    {
      name: 'fixture-app',
      version: '1.0.0',
      scripts: { build: 'tsc -p tsconfig.json', test: 'vitest run' },
      dependencies: { react: '^18.2.0' },
      devDependencies: { typescript: '^5.0.0', vitest: '^2.0.0' },
    },
    null,
    2,
  ),
  'package-lock.json': '{}\n',
  'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, target: 'ES2022' } }),
  'src/index.ts': `import { greet } from './greet.js';\nconsole.log(greet('world'));\n`,
  'src/greet.ts': `export function greet(name: string): string { return 'hello ' + name; }\n`,
  '.env.example': 'API_URL=https://example.com\n',
  'src/config.ts': `export const apiUrl = process.env.API_URL ?? '';\n`,
  '.gitignore': 'node_modules\n.env\n',
};

export const BROKEN_PROJECT: Record<string, string> = {
  'package.json': JSON.stringify({
    name: 'broken-app',
    version: '0.1.0',
    scripts: {},
    dependencies: { express: 'not-a-range!!' },
    devDependencies: {},
  }),
  'tsconfig.json': JSON.stringify({ compilerOptions: { strict: false } }),
  'src/main.ts':
    [
      `import { missing } from './does-not-exist.js';`,
      `import undeclared from 'totally-undeclared-package';`,
      `const apiKey = "sk-live-1234567890abcdef1234567890";`,
      `eval(userInput);`,
      `try { doThing(); } catch {}`,
      `console.log('debug');`,
      `// TODO: fix this`,
      `export const url = process.env.SECRET_DATABASE_URL;`,
      `export default missing;`,
      `void undeclared; void apiKey;`,
    ].join('\n') + '\n',
  '.env': 'SECRET_DATABASE_URL=postgres://user:password123@localhost/db\n',
};
