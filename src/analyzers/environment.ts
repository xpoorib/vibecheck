import { join } from 'node:path';
import { makeFinding } from '../finding.js';
import { readText } from '../utils/fs.js';
import type { Analyzer, Finding } from '../types/index.js';

export function parseEnvKeys(content: string): string[] {
  const keys: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m?.[1] && !keys.includes(m[1])) keys.push(m[1]);
  }
  return keys;
}

const ENV_REF_RE =
  /\bprocess\.env\.([A-Za-z_][A-Za-z0-9_]*)|\bprocess\.env\[\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]|\bimport\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g;

export const environmentAnalyzer: Analyzer = {
  id: 'environment',
  name: 'Environment Analyzer',
  description:
    'Compares environment variables referenced in code against .env.example documentation. Real .env values are never read.',
  run(ctx) {
    const findings: Finding[] = [];
    const referenced = new Map<string, string[]>(); // var -> files
    for (const f of ctx.files) {
      if (f.relPath === 'package.json') continue;
      for (const m of f.content.matchAll(ENV_REF_RE)) {
        const name = m[1] ?? m[2] ?? m[3] ?? '';
        if (!name) continue;
        const arr = referenced.get(name) ?? [];
        if (!arr.includes(f.relPath)) arr.push(f.relPath);
        referenced.set(name, arr);
      }
    }

    const documented = new Set<string>();
    for (const ef of ctx.project.envExampleFiles) {
      try {
        for (const k of parseEnvKeys(readText(join(ctx.root, ef)))) documented.add(k);
      } catch {
        /* ignore */
      }
    }

    // VITE_/NEXT_PUBLIC_ prefixed and NODE_ENV are conventional; still report but at info if undocumented?
    const conventional = (n: string) =>
      n === 'NODE_ENV' || n === 'MODE' || n === 'DEV' || n === 'PROD' || n === 'SSR';

    if (referenced.size > 0 && ctx.project.envExampleFiles.length === 0) {
      for (const [name, files] of referenced) {
        if (conventional(name)) continue;
        findings.push(
          makeFinding({
            ruleId: 'environment/undocumented-variable',
            analyzer: 'environment',
            severity: 'medium',
            title: 'Environment variable not documented',
            message: `Environment variable '${name}' is referenced in code but no .env.example/.env.sample/.env.template documents it.`,
            file: files[0],
            evidence: name,
            suggestion: `Add ${name}= to .env.example (without a real secret value).`,
            confidence: 'medium',
          }),
        );
      }
    } else if (documented.size > 0) {
      for (const [name, files] of referenced) {
        if (!documented.has(name) && !conventional(name)) {
          findings.push(
            makeFinding({
              ruleId: 'environment/undocumented-variable',
              analyzer: 'environment',
              severity: 'medium',
              title: 'Environment variable not documented',
              message: `Environment variable '${name}' is referenced but missing from the example env file.`,
              file: files[0],
              evidence: name,
              suggestion: `Document ${name} in .env.example.`,
              confidence: 'high',
            }),
          );
        }
      }
      for (const name of documented) {
        if (!referenced.has(name)) {
          findings.push(
            makeFinding({
              ruleId: 'environment/unused-documented-variable',
              analyzer: 'environment',
              severity: 'info',
              title: 'Documented environment variable is not referenced',
              message: `Variable '${name}' is documented in the example env file but never referenced in scanned source.`,
              file: ctx.project.envExampleFiles[0],
              evidence: name,
              suggestion: 'Remove stale documentation or check for dynamic access patterns.',
              confidence: 'low',
            }),
          );
        }
      }
    }

    if (ctx.project.hasEnvFile && !ctx.project.gitignoreHasEnv) {
      findings.push(
        makeFinding({
          ruleId: 'environment/env-not-gitignored',
          analyzer: 'environment',
          severity: 'medium',
          title: '.env file is not gitignored',
          message:
            'A .env file exists but .gitignore does not cover it; secrets risk being committed. The contents were not read.',
          file: '.env',
          suggestion: 'Add ".env" to .gitignore and keep only .env.example in version control.',
          confidence: 'high',
        }),
      );
    }
    return { findings };
  },
};
