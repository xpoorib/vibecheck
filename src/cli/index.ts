import { helpText, parseArgs } from './args.js';
import { runScanCommand } from './scan.js';
import { runDoctorCommand } from './doctor.js';
import { runInitCommand } from './init.js';
import { runRulesCommand } from './rules.js';
import { processIo, type CliIo } from './io.js';
import { VERSION } from '../version.js';

/**
 * CLI entry point. Returns the process exit code instead of calling
 * `process.exit`, which keeps the CLI testable and allows streams to flush.
 */
export async function main(argv: readonly string[], io: CliIo = processIo()): Promise<number> {
  const parsed = parseArgs(argv);

  if (parsed.version) {
    io.stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (parsed.help || parsed.command === 'help') {
    io.stdout.write(`${helpText(VERSION)}\n`);
    return 0;
  }

  if (parsed.errors.length > 0) {
    for (const error of parsed.errors) io.stderr.write(`error: ${error}\n`);
    io.stderr.write('\nRun `vibecheck --help` for usage.\n');
    return 2;
  }

  switch (parsed.command) {
    case 'scan':
      return runScanCommand(parsed, io);
    case 'doctor':
      return runDoctorCommand(parsed, io);
    case 'init':
      return runInitCommand(parsed, io);
    case 'rules':
      return runRulesCommand(parsed, io);
    default:
      io.stderr.write(`Unknown command. Run \`vibecheck --help\`.\n`);
      return 2;
  }
}

export { parseArgs, helpText } from './args.js';
export type { ParsedArgs, CommandName } from './args.js';
export type { CliIo } from './io.js';
