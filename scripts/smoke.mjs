#!/usr/bin/env node
// Smoke test the built CLI: help, version, doctor, scan of examples, JSON validity.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const cli = resolve('dist/cli/index.js');
if (!existsSync(cli)) { console.error('dist/cli/index.js missing — run npm run build first'); process.exit(2); }
const run = (args) => {
  try { return { status: 0, out: execFileSync('node', [cli, ...args], { encoding: 'utf8', shell: false }) }; }
  catch (e) { return { status: e.status ?? 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') }; }
};
let failures = 0;
const check = (name, ok) => { console.log(`${ok ? '✓' : '✗'} ${name}`); if (!ok) failures++; };

check('--help mentions scan', run(['--help']).out.includes('scan'));
check('--version is semver', /^\d+\.\d+\.\d+/.test(run(['--version']).out.trim()));
check('doctor runs', run(['doctor', '.']).out.includes('VibeCheck Doctor'));
for (const ex of ['examples/javascript', 'examples/typescript', 'examples/react', 'examples/nextjs']) {
  const r = run(['scan', ex, '--format', 'json', '--fail-on', 'info']);
  let ok = false; let proj;
  try { const j = JSON.parse(r.out); ok = j.tool === 'vibecheck'; proj = j.project; } catch { ok = false; }
  check(`scan ${ex} -> valid JSON report`, ok);
  if (proj) console.log(`   frameworks: ${proj.frameworks.join(', ') || 'none'}; languages: ${proj.languages.join(', ')}`);
}
console.log(failures === 0 ? 'SMOKE OK' : `SMOKE FAILURES: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
