import type { CliIo } from './io.js';
import { createLogger } from '../utils/logger.js';
import { supportsColor } from '../utils/color.js';
import { rulesByCategory } from '../core/rules.js';
import type { ParsedArgs } from './args.js';

/** `vibecheck rules` — list every rule, its severity and confidence. */
export async function runRulesCommand(parsed: ParsedArgs, io: CliIo): Promise<number> {
  const color = parsed.overrides.color ?? supportsColor({ isTTY: io.stdout.isTTY, env: io.env });
  const logger = createLogger({ color, stdout: io.stdout, stderr: io.stderr });
  const p = logger.palette;
  const grouped = rulesByCategory();

  logger.print('');
  logger.print(`${p.bold(p.cyan('VIBECHECK RULES'))}`);
  logger.print(
    p.gray(
      'Override severities in vibecheck.config.json: { "severity": { "rule/id": "low" | "off" } }',
    ),
  );

  let total = 0;
  for (const [category, rules] of grouped) {
    logger.print('');
    logger.print(p.bold(`${category.toUpperCase()} (${rules.length})`));
    for (const { id, rule } of rules) {
      total += 1;
      const severity = rule.severity.padEnd(8);
      const painted =
        rule.severity === 'critical'
          ? p.bold(p.red(severity))
          : rule.severity === 'high'
            ? p.red(severity)
            : rule.severity === 'medium'
              ? p.yellow(severity)
              : rule.severity === 'low'
                ? p.blue(severity)
                : p.gray(severity);
      logger.print(
        `  ${painted} ${p.cyan(id.padEnd(40))} ${rule.title} ${p.gray(`(${rule.confidence})`)}`,
      );
    }
  }

  logger.print('');
  logger.print(p.gray(`${total} rules across ${grouped.size} categories.`));
  logger.print('');
  return 0;
}
