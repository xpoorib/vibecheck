import path from 'node:path';
import type { ParsedArgs } from './args.js';
import type { CliIo } from './io.js';
import { createLogger } from '../utils/logger.js';
import { supportsColor } from '../utils/color.js';
import { ensureDirectory, pathExists, writeTextFile } from '../utils/fs.js';
import { resolveTarget, ScanError } from '../core/engine.js';
import { renderWorkflowTemplate, WORKFLOW_PATH } from '../integrations/github-actions/workflow.js';
import { FileIndex } from '../core/fileIndex.js';
import { detectProject } from '../scanners/project/detect.js';

const CONFIG_TEMPLATE = `{
  "$schema": "https://raw.githubusercontent.com/xpoorib/vibecheck/main/docs/config.schema.json",
  "failOn": "high",
  "ignore": [],
  "ignoreRules": [],
  "severity": {},
  "checks": {},
  "tools": {
    "typescript": true,
    "eslint": true,
    "audit": true,
    "outdated": false
  }
}
`;

export function configTemplate(): string {
  return CONFIG_TEMPLATE;
}

/** `vibecheck init` — add CI workflow and config without ever overwriting silently. */
export async function runInitCommand(parsed: ParsedArgs, io: CliIo): Promise<number> {
  const color = parsed.overrides.color ?? supportsColor({ isTTY: io.stdout.isTTY, env: io.env });
  const logger = createLogger({ color, stdout: io.stdout, stderr: io.stderr });
  const palette = logger.palette;
  const target = parsed.target ?? '.';

  let root: string;
  try {
    const resolved = await resolveTarget(target, io.cwd);
    root = resolved.root;
  } catch (error) {
    if (error instanceof ScanError) {
      logger.error(`error: ${error.message}`);
      if (error.hint) logger.error(`hint: ${error.hint}`);
      return 2;
    }
    throw error;
  }

  const files = await FileIndex.create(root, {});
  const detection = await detectProject({ root, displayRoot: target, files });
  const packageManager = detection.project.packageManagers[0]?.id ?? 'npm';

  const workflowPath = path.join(root, WORKFLOW_PATH);
  const configPath = path.join(root, 'vibecheck.config.json');
  const created: string[] = [];
  const skipped: string[] = [];

  logger.print('');
  logger.print(`${palette.bold(palette.cyan('VIBECHECK INIT'))}`);
  logger.print('');

  if ((await pathExists(workflowPath)) && !parsed.force) {
    skipped.push(WORKFLOW_PATH);
  } else {
    await ensureDirectory(path.dirname(workflowPath));
    await writeTextFile(
      workflowPath,
      renderWorkflowTemplate({
        packageManager,
        branch: packageManager === 'npm' ? 'main' : 'main',
        nodeVersion: detection.project.nodeEngine?.replace(/[^\d.]/g, '').split('.')[0] || 20,
      }),
    );
    created.push(WORKFLOW_PATH);
  }

  if ((await pathExists(configPath)) && !parsed.force) {
    skipped.push('vibecheck.config.json');
  } else {
    await writeTextFile(configPath, CONFIG_TEMPLATE);
    created.push('vibecheck.config.json');
  }

  for (const file of created) logger.print(`  ${palette.green('created')}  ${file}`);
  for (const file of skipped) {
    logger.print(
      `  ${palette.yellow('exists')}   ${file} ${palette.gray('(use --force to overwrite)')}`,
    );
  }

  logger.print('');
  logger.print(palette.bold('Next steps'));
  logger.print('  1. Commit the new files.');
  logger.print('  2. Push to GitHub — the workflow runs on every pull request.');
  logger.print('  3. Run `vibecheck scan .` locally before pushing.');
  logger.print('');
  logger.print(
    palette.gray(
      'The workflow installs dependencies, runs the scan and uploads vibecheck-report.json/html as artifacts.',
    ),
  );
  logger.print('');

  return 0;
}
