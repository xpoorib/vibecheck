import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { makeFinding } from '../finding.js';
import { globMatch } from '../utils/fs.js';
import { redactSnippet } from '../security/redact.js';
import type { Analyzer, AnalyzerResult, Finding, ScanContext } from '../types/index.js';

export const CUSTOM_RULES_DIR = '.vibecheck/rules';
const MAX_PATTERN_LENGTH = 500;
const MAX_MATCHES_PER_FILE = 20;

const SeveritySchema = z.enum(['critical', 'high', 'medium', 'low', 'info']);

export const CustomRuleSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-_]*$/, 'id must be kebab-case')
    .max(80),
  severity: SeveritySchema.default('medium'),
  title: z.string().min(1).max(200),
  message: z.string().max(500).optional(),
  pattern: z.string().min(1).max(MAX_PATTERN_LENGTH),
  flags: z
    .string()
    .regex(/^[ims]*$/, 'only i, m, s flags are allowed')
    .default(''),
  files: z.array(z.string()).default([]),
  suggestion: z.string().max(500).optional(),
});
export type CustomRule = z.infer<typeof CustomRuleSchema>;

export interface LoadedCustomRules {
  rules: CustomRule[];
  errors: Array<{ file: string; message: string }>;
}

function parseRuleFile(file: string, content: string): unknown[] {
  const data = JSON.parse(content) as unknown;
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object' && Array.isArray((data as { rules?: unknown }).rules)) {
    return (data as { rules: unknown[] }).rules;
  }
  throw new Error(`expected an array of rules or an object with a "rules" array in ${file}`);
}

function nestedQuantifierHeuristic(pattern: string): boolean {
  // Reject obvious catastrophic-backtracking shapes like (a+)+ or (.*)*
  return /\([^)]*[+*][^)]*\)[+*]/.test(pattern);
}

/** Load and validate declarative rules from `<root>/.vibecheck/rules/*.json`. Never throws. */
export function loadCustomRules(root: string): LoadedCustomRules {
  const dir = join(root, ...CUSTOM_RULES_DIR.split('/'));
  const rules: CustomRule[] = [];
  const errors: LoadedCustomRules['errors'] = [];
  if (!existsSync(dir)) return { rules, errors };
  let entries: string[] = [];
  try {
    entries = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .sort();
  } catch {
    return { rules, errors };
  }
  for (const entry of entries) {
    const file = `${CUSTOM_RULES_DIR}/${entry}`;
    let raw: unknown[];
    try {
      raw = parseRuleFile(file, readFileSync(join(dir, entry), 'utf8'));
    } catch (e) {
      errors.push({ file, message: e instanceof Error ? e.message : String(e) });
      continue;
    }
    raw.forEach((item, idx) => {
      const parsed = CustomRuleSchema.safeParse(item);
      if (!parsed.success) {
        const issues = parsed.error.issues
          .map((i) => `${i.path.join('.')}: ${i.message}`)
          .join('; ');
        errors.push({ file, message: `rule #${idx + 1}: ${issues}` });
        return;
      }
      const rule = parsed.data;
      if (nestedQuantifierHeuristic(rule.pattern)) {
        errors.push({
          file,
          message: `rule '${rule.id}': pattern looks like a nested quantifier (possible catastrophic backtracking); rejected`,
        });
        return;
      }
      try {
        new RegExp(rule.pattern, rule.flags);
      } catch (e) {
        errors.push({
          file,
          message: `rule '${rule.id}': invalid regex: ${e instanceof Error ? e.message : String(e)}`,
        });
        return;
      }
      rules.push(rule);
    });
  }
  return { rules, errors };
}

function ruleApplies(rule: CustomRule, relPath: string): boolean {
  if (rule.files.length === 0) return true;
  return rule.files.some((g) => globMatch(g, relPath));
}

export const customRulesAnalyzer: Analyzer = {
  id: 'custom-rules',
  name: 'Custom Rules (declarative)',
  description:
    'Runs user-defined declarative regex rules from .vibecheck/rules/*.json. No code execution.',
  run(ctx: ScanContext) {
    const { rules, errors } = loadCustomRules(ctx.root);
    const findings: Finding[] = [];
    for (const err of errors) {
      findings.push(
        makeFinding({
          ruleId: 'custom-rules/invalid-rule',
          analyzer: 'custom-rules',
          severity: 'medium',
          title: 'Invalid custom rule definition',
          message: `Custom rule file could not be loaded: ${err.message}`,
          file: err.file,
          evidence: err.file,
          suggestion:
            'Fix the JSON/schema in the rule file (see docs/plugins.md). The rule was skipped.',
          confidence: 'high',
        }),
      );
    }
    if (rules.length === 0) {
      const result: AnalyzerResult = { findings };
      if (!errors.length) result.note = `No declarative rules found in ${CUSTOM_RULES_DIR}/.`;
      return result;
    }
    for (const rule of rules) {
      const re = new RegExp(rule.pattern, rule.flags);
      for (const file of ctx.files) {
        if (!ruleApplies(rule, file.relPath)) continue;
        let count = 0;
        file.lines.forEach((line, i) => {
          if (count >= MAX_MATCHES_PER_FILE) return;
          if (re.test(line)) {
            count++;
            findings.push(
              makeFinding({
                ruleId: `custom/${rule.id}`,
                analyzer: 'custom-rules',
                severity: rule.severity,
                title: rule.title,
                message: rule.message ?? `Custom rule '${rule.id}' matched this line.`,
                file: file.relPath,
                line: i + 1,
                evidence: redactSnippet(line),
                ...(rule.suggestion ? { suggestion: rule.suggestion } : {}),
                confidence: 'high',
              }),
            );
          }
        });
      }
    }
    return { findings };
  },
};
