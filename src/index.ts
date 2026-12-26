/**
 * VibeCheck programmatic API.
 *
 * ```ts
 * import { vibecheck } from 'vibecheck';
 * const report = await vibecheck('./my-app', { failOn: 'high' });
 * console.log(report.summary.score, report.summary.counts);
 * ```
 */

import { resolveOptions, loadConfig } from './core/config.js';
import { resolveTarget, runScan } from './core/engine.js';
import { createLogger, createSilentLogger } from './utils/logger.js';
import { readJsonFile } from './utils/fs.js';
import { isPlainObject } from './utils/text.js';
import type { CliOverrides } from './core/config.js';
import type { ScanReport } from './types/project.js';
import type { Logger } from './utils/logger.js';

export { VERSION } from './version.js';

export {
  runScan,
  resolveTarget,
  ScanError,
  applyFindingPolicy,
  scannerOrder,
} from './core/engine.js';
export {
  loadConfig,
  resolveOptions,
  validateConfig,
  ConfigError,
  CHECK_IDS,
} from './core/config.js';
export { computeSummary, exitCodeForSummary, countAtOrAbove } from './core/scoring.js';
export { ALL_SCANNERS, scannerIds, findScanner } from './core/registry.js';
export { RULES, getRule, isKnownRule, rulesByCategory } from './core/rules.js';
export { createFinding, statusForFindings, summarizeFindings } from './core/finding.js';
export { renderTerminalReport, renderGithubAnnotations } from './reporters/terminal/index.js';
export { renderJsonReport, parseJsonReport } from './reporters/json/index.js';
export { renderHtmlReport } from './reporters/html/index.js';
export { renderWorkflowTemplate, WORKFLOW_PATH } from './integrations/github-actions/workflow.js';
export { supportsColor, createPalette, stripAnsi } from './utils/color.js';
export { createLogger, createSilentLogger } from './utils/logger.js';
export { VERSION as TOOL_VERSION } from './version.js';
export * from './types/index.js';

export interface VibeCheckOptions extends CliOverrides {
  cwd?: string;
  signal?: AbortSignal;
  logger?: Logger;
  /** Skip loading configuration files. */
  noConfig?: boolean;
}

/**
 * Run a scan in one call: resolves the project, loads configuration and
 * returns the report. Rendering is left to the caller.
 */
export async function vibecheck(target = '.', options: VibeCheckOptions = {}): Promise<ScanReport> {
  const cwd = options.cwd ?? process.cwd();
  const logger =
    options.logger ?? (options.verbose ? createLogger({ level: 'verbose' }) : createSilentLogger());
  const resolved = await resolveTarget(target, cwd);
  const packageJsonResult = await readJsonFile<unknown>(`${resolved.root}/package.json`);
  const packageJson = isPlainObject(packageJsonResult.value) ? packageJsonResult.value : null;
  const loaded = await loadConfig(resolved.root, {
    ...(options.configPath ? { configPath: options.configPath } : {}),
    ...(options.noConfig ? { noConfig: true } : {}),
    packageJson,
  });
  const scanOptions = resolveOptions({
    root: resolved.root,
    displayRoot: resolved.displayRoot,
    cwd,
    config: loaded.config,
    ...(loaded.path ? { configPath: loaded.path } : {}),
    overrides: options,
    isTTY: false,
  });
  return runScan({
    target,
    cwd,
    options: scanOptions,
    logger,
    ...(options.signal ? { signal: options.signal } : {}),
  });
}
