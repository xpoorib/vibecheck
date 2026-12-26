import { join } from 'node:path';
import { makeFinding } from '../finding.js';
import { exists, listDir, readText } from '../utils/fs.js';
import type { Analyzer, Finding } from '../types/index.js';

export const configurationAnalyzer: Analyzer = {
  id: 'configuration',
  name: 'Configuration Analyzer',
  description: 'Validates tsconfig, package.json and common tool configuration files.',
  run(ctx) {
    const findings: Finding[] = [];
    const rootFiles = listDir(ctx.root);

    // malformed package.json
    if (exists(join(ctx.root, 'package.json'))) {
      try {
        JSON.parse(readText(join(ctx.root, 'package.json')));
      } catch (e) {
        findings.push(
          makeFinding({
            ruleId: 'configuration/invalid-package-json',
            analyzer: 'configuration',
            severity: 'critical',
            title: 'Invalid package.json',
            message: `package.json is not valid JSON: ${e instanceof Error ? e.message : String(e)}`,
            file: 'package.json',
            suggestion: 'Fix the JSON syntax so tools can parse the manifest.',
          }),
        );
      }
    } else if (ctx.files.some((f) => /\.(ts|js)$/.test(f.relPath))) {
      findings.push(
        makeFinding({
          ruleId: 'configuration/missing-package-json',
          analyzer: 'configuration',
          severity: 'low',
          title: 'No package.json',
          message: 'Source files were found but there is no package.json at the project root.',
          suggestion: 'Add a package.json so dependencies and scripts are declared.',
          confidence: 'medium',
        }),
      );
    }

    // tsconfig checks
    if (ctx.project.hasTsConfig && ctx.project.tsConfig) {
      const co = (ctx.project.tsConfig['compilerOptions'] ?? {}) as Record<string, unknown>;
      if (co['strict'] === false) {
        findings.push(
          makeFinding({
            ruleId: 'configuration/tsconfig-strict-disabled',
            analyzer: 'configuration',
            severity: 'medium',
            title: 'TypeScript strict mode disabled',
            message: 'tsconfig.json sets "strict": false, disabling a large set of safety checks.',
            file: 'tsconfig.json',
            evidence: '"strict": false',
            suggestion: 'Enable strict mode and fix the errors it surfaces incrementally.',
          }),
        );
      } else if (co['strict'] === undefined && ctx.project.tsConfig) {
        findings.push(
          makeFinding({
            ruleId: 'configuration/tsconfig-strict-missing',
            analyzer: 'configuration',
            severity: 'info',
            title: 'TypeScript strict mode not enabled',
            message: 'tsconfig.json does not enable "strict".',
            file: 'tsconfig.json',
            suggestion: 'Consider enabling "strict": true.',
            confidence: 'medium',
          }),
        );
      }
      if (co['allowJs'] === true) {
        findings.push(
          makeFinding({
            ruleId: 'configuration/tsconfig-allowjs',
            analyzer: 'configuration',
            severity: 'info',
            title: 'allowJs enabled',
            message:
              'tsconfig allows JavaScript files; make sure this is intentional for a TS project.',
            file: 'tsconfig.json',
            confidence: 'low',
          }),
        );
      }
    } else if (ctx.files.some((f) => /\.tsx?$/.test(f.relPath))) {
      findings.push(
        makeFinding({
          ruleId: 'configuration/missing-tsconfig',
          analyzer: 'configuration',
          severity: 'low',
          title: 'TypeScript files without tsconfig',
          message: 'TypeScript sources were found but no tsconfig.json exists at the root.',
          file: 'tsconfig.json',
          suggestion: 'Add a tsconfig.json (run `npx tsc --init` or your framework generator).',
          confidence: 'medium',
        }),
      );
    }

    // malformed JSON among scanned json files (excluding lockfiles)
    for (const f of ctx.files) {
      if (f.ext !== '.json') continue;
      if (/package-lock\.json$/.test(f.relPath)) continue;
      try {
        JSON.parse(f.content.replace(/^\s*\/\/.*$/gm, ''));
      } catch {
        // tsconfig allows comments/trailing commas; skip it here (handled by ts parsing)
        if (/tsconfig.*\.json$/.test(f.relPath)) continue;
        findings.push(
          makeFinding({
            ruleId: 'configuration/invalid-json',
            analyzer: 'configuration',
            severity: 'high',
            title: 'Invalid JSON file',
            message: 'This JSON file could not be parsed.',
            file: f.relPath,
            suggestion: 'Check for trailing commas, comments (in strict JSON) or syntax errors.',
          }),
        );
      }
    }

    // alias sanity: tsconfig paths pointing at non-existent directories (pattern-level)
    for (const [pattern, targets] of Object.entries(ctx.project.tsConfigPathAliases)) {
      for (const t of targets) {
        const dirPart = t.replace(/\*.*$/, '').replace(/\/$/, '');
        if (
          dirPart &&
          !exists(join(ctx.root, dirPart)) &&
          !exists(join(ctx.root, dirPart + '.ts'))
        ) {
          findings.push(
            makeFinding({
              ruleId: 'configuration/alias-target-missing',
              analyzer: 'configuration',
              severity: 'medium',
              title: 'Path alias target does not exist',
              message: `tsconfig path alias '${pattern}' maps to '${t}', which does not exist on disk.`,
              file: 'tsconfig.json',
              evidence: `${pattern} -> ${t}`,
              suggestion: 'Fix the alias target or remove the alias.',
              confidence: 'medium',
            }),
          );
          break;
        }
      }
    }

    void rootFiles;
    return { findings };
  },
};
