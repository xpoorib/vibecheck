import type { ParsedArgs } from './args.js';
import { ConfigError, loadConfig, resolveOptions } from '../core/config.js';
import { exitCodeForSummary } from '../core/scoring.js';
import { runScan, resolveTarget, ScanError } from '../core/engine.js';
import { createLogger } from '../utils/logger.js';
import { supportsColor } from '../utils/color.js';
import { readJsonFile } from '../utils/fs.js';
import { isPlainObject } from '../utils/text.js';
import { renderTerminalReport, renderGithubAnnotations } from '../reporters/terminal/index.js';
import { writeReports } from './output.js';
import type { CliIo } from './io.js';

/** Execute `vibecheck scan` (also the default command). */
export async function runScanCommand(parsed: ParsedArgs, io: CliIo): Promise<number> {
  const target = parsed.target ?? '.';
  const color =
    parsed.overrides.color ??
    supportsColor({
      isTTY: io.stdout.isTTY,
      env: io.env,
      platform: process.platform,
      ...(io.stdout.getColorDepth ? { getColorDepth: () => io.stdout.getColorDepth!() } : {}),
    });

  const logger = createLogger({
    color,
    level: parsed.overrides.quiet ? 'quiet' : parsed.overrides.verbose ? 'verbose' : 'normal',
    stdout: io.stdout,
    stderr: io.stderr,
  });

  let root: string;
  let displayRoot: string;
  try {
    const resolved = await resolveTarget(target, io.cwd);
    root = resolved.root;
    displayRoot = resolved.displayRoot;
  } catch (error) {
    if (error instanceof ScanError) {
      logger.error(`error: ${error.message}`);
      if (error.hint) logger.error(`hint: ${error.hint}`);
      return 2;
    }
    throw error;
  }

  // Inline configuration lives in package.json.
  const packageJsonResult = await readJsonFile<unknown>(`${root}/package.json`);
  const packageJson = isPlainObject(packageJsonResult.value) ? packageJsonResult.value : null;

  let loadedConfig;
  try {
    loadedConfig = await loadConfig(root, {
      ...(parsed.overrides.configPath ? { configPath: parsed.overrides.configPath } : {}),
      ...(parsed.noConfig ? { noConfig: true } : {}),
      packageJson,
    });
  } catch (error) {
    if (error instanceof ConfigError) {
      logger.error(`config error: ${error.message}`);
      if (error.hint) logger.error(`hint: ${error.hint}`);
      return 2;
    }
    throw error;
  }

  const options = resolveOptions({
    root,
    displayRoot,
    cwd: io.cwd,
    config: loadedConfig.config,
    ...(loadedConfig.path ? { configPath: loadedConfig.path } : {}),
    overrides: { ...parsed.overrides, color },
    isTTY: io.stdout.isTTY,
  });

  for (const warning of [...loadedConfig.warnings, ...options.configWarnings]) {
    logger.warn(warning);
  }
  if (loadedConfig.path && parsed.overrides.verbose) {
    logger.detail(`Using configuration: ${loadedConfig.path}`);
  }

  const controller = new AbortController();
  const onInterrupt = () => {
    if (controller.signal.aborted) return;
    logger.warn('Cancelling scan (press Ctrl+C again to force quit)…');
    controller.abort();
  };
  process.on('SIGINT', onInterrupt);
  process.on('SIGTERM', onInterrupt);

  try {
    const report = await runScan({
      target,
      cwd: io.cwd,
      options,
      logger,
      signal: controller.signal,
    });

    const jsonOnly =
      options.formats.length === 1 && options.formats[0] === 'json' && !parsed.overrides.output;

    const { written, jsonText } = await writeReports(report, options, {
      jsonToStdout: jsonOnly,
      ...(parsed.overrides.output ? { output: parsed.overrides.output } : {}),
    });

    if (jsonText !== undefined) {
      io.stdout.write(jsonText);
    }

    if (!jsonOnly && options.formats.includes('terminal')) {
      const text = renderTerminalReport(report, {
        color: options.color,
        verbose: options.verbose,
        quiet: options.quiet,
        unicode: io.env.VIBECHECK_ASCII !== '1',
        writtenReports: written,
        width: io.stdout.columns ?? 100,
      });
      io.stdout.write(`${text}\n`);
    } else if (jsonText === undefined && !options.quiet) {
      // Only file based formats were requested: still tell the user where they are.
      for (const file of written) {
        logger.info(`Report generated: ${file.path} (${file.format})`);
      }
    }

    const inGithubActions = io.env.GITHUB_ACTIONS === 'true';
    if (inGithubActions && !jsonOnly) {
      const annotations = renderGithubAnnotations(report);
      if (annotations !== '') io.stdout.write(`${annotations}\n`);
    }

    if (controller.signal.aborted) {
      logger.warn('Scan cancelled — the report above is partial.');
      return 130;
    }

    return exitCodeForSummary(report.summary, options.failOn, report.checks);
  } catch (error) {
    if (error instanceof ScanError) {
      logger.error(`error: ${error.message}`);
      if (error.hint) logger.error(`hint: ${error.hint}`);
      return 2;
    }
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`internal error: ${message}`);
    if (parsed.overrides.verbose && error instanceof Error && error.stack) {
      logger.error(error.stack);
    } else {
      logger.error('Run again with --verbose for a stack trace, and please report this issue.');
    }
    return 2;
  } finally {
    process.off('SIGINT', onInterrupt);
    process.off('SIGTERM', onInterrupt);
  }
}
