#!/usr/bin/env node
// Generates docs/rules.md from the rule registry so the documentation can never
// drift from the implementation. Run `npm run docs:rules` after changing rules.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES } from '../dist/core/rules.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SECTIONS = [
  {
    category: 'project',
    heading: 'Project',
    intro:
      'Project detection reads `package.json`, lockfiles and configuration files to work out what kind of project this is. These rules fire when the basic project definition is broken, because every later check depends on it.',
    order: 1,
  },
  {
    category: 'structure',
    heading: 'Structure',
    intro:
      'Structure rules compare what the project declares (entry points, TypeScript configuration, ignore files) with what actually exists on disk. They never modify or create files.',
    order: 2,
  },
  {
    category: 'imports',
    heading: 'Imports',
    intro:
      'The import analyzer resolves every static `import`, `require()` and re-export against the filesystem and `package.json`. It understands tsconfig path aliases, workspace scopes and bundler conventions, and flags cycles in the module graph.',
    order: 3,
  },
  {
    category: 'dependencies',
    heading: 'Dependencies',
    intro:
      'Dependency checks compare declared versions with installed packages and lockfiles, and relay results from `npm audit` when it is available. VibeCheck never invents vulnerability data: if the audit cannot run, it says so instead of guessing.',
    order: 4,
  },
  {
    category: 'environment',
    heading: 'Environment',
    intro:
      'Environment checks compare the variables your code references with the variables defined in `.env` files and documented in `.env.example`. Variable values are read only to detect names — they are never stored, printed or uploaded.',
    order: 5,
  },
  {
    category: 'security',
    heading: 'Security',
    intro:
      'Security rules look for credential formats and risky code patterns. **Verified** findings match a well-known credential format or an exact API usage; **heuristic** findings are clues that deserve a look, not proof of a vulnerability. Secret values are always redacted before a finding is created.',
    order: 6,
  },
  {
    category: 'quality',
    heading: 'Quality',
    intro:
      'Quality rules highlight the shortcuts that usually survive an AI-assisted rewrite: empty implementations, swallowed errors, unfinished markers, disabled type checking and files nobody imports.',
    order: 7,
  },
  {
    category: 'tooling',
    heading: 'Tooling',
    intro:
      'When the project has a TypeScript compiler or a local ESLint installation with a configuration, VibeCheck runs them read-only and maps their diagnostics onto the report. TypeScript runs with `--noEmit`; nothing is ever written to disk. These checks are skipped with `--no-tools`.',
    order: 8,
  },
  {
    category: 'build',
    heading: 'Build',
    intro:
      'The build validator only runs a command you explicitly allow: the declared `build` or `compile` npm script, or `build.command` from the VibeCheck configuration when `--build` is passed. It never installs dependencies and always enforces a timeout.',
    order: 10,
  },
];

const escapeCell = (value) => String(value).replace(/\|/g, '\\|');

const lines = [
  '# Rules reference',
  '',
  'Every finding VibeCheck emits has a stable rule id, a default severity and a default',
  'confidence. Use the rule id in `vibecheck.config.json` to silence it (`"off"`) or',
  're-grade it (for example `"low"`):',
  '',
  '```json',
  '{',
  '  "severity": {',
  '    "quality/unused-file": "low",',
  '    "security/generic-secret": "high"',
  '  },',
  '  "ignoreRules": ["quality/todo"]',
  '}',
  '```',
  '',
  'Severities are `critical`, `high`, `medium`, `low` and `info`. Confidence is',
  '`confirmed` (directly verified on disk or by a tool), `likely` (strong signal) or',
  '`heuristic` (worth reviewing, not proof). The score weighs each finding by severity',
  'and confidence, so heuristic findings deduct less than confirmed ones.',
  '',
  '> This page is generated from the rule registry with `npm run docs:rules`.',
  '',
];

const documented = new Set(SECTIONS.map((section) => section.category));
for (const [id, rule] of Object.entries(RULES)) {
  const anchor = rule.docs ?? rule.category;
  if (!documented.has(anchor)) {
    throw new Error(`Rule ${id} points at docs anchor "${anchor}", which has no section.`);
  }
}

for (const section of SECTIONS) {
  const entries = Object.entries(RULES).filter(
    ([, rule]) => (rule.docs ?? rule.category) === section.category,
  );
  if (entries.length === 0) continue;
  lines.push(`## ${section.heading}`, '', section.intro, '');
  lines.push('| Rule | Default severity | Confidence | What it detects |');
  lines.push('| --- | --- | --- | --- |');
  for (const [id, rule] of entries) {
    lines.push(`| \`${id}\` | ${rule.severity} | ${rule.confidence} | ${escapeCell(rule.title)} |`);
  }
  lines.push('');
}

lines.push(
  '## Exit codes',
  '',
  '| Code | Meaning |',
  '| --- | --- |',
  '| `0` | Scan completed, no finding at or above `--fail-on`. |',
  '| `1` | At least one finding reached the `--fail-on` threshold (default `high`). |',
  '| `2` | Invalid usage, configuration error or internal failure. |',
  '| `130` | Scan cancelled (Ctrl+C). |',
  '',
  '## A note on guarantees',
  '',
  'A clean report means the enabled checks found nothing to report. It does not mean',
  'the project is secure, correct or ready to ship. VibeCheck deliberately reports',
  'what it can verify locally and stays quiet about everything else.',
  '',
);

const target = path.join(root, 'docs', 'rules.md');
const previous = await readFile(target, 'utf8').catch(() => null);
const next = lines.join('\n');
if (previous === next) {
  console.log('docs/rules.md is already up to date.');
} else {
  await writeFile(target, next, 'utf8');
  console.log(`Wrote ${path.relative(root, target)} (${Object.keys(RULES).length} rules).`);
}
