import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { VibeCheckConfig } from '../types/index.js';

const SeveritySchema = z.enum(['critical', 'high', 'medium', 'low', 'info']);

export const ConfigSchema = z.object({
  ignore: z.array(z.string()).default([]),
  disabledAnalyzers: z.array(z.string()).default([]),
  failOn: SeveritySchema.default('high'),
  allowExecution: z.boolean().default(false),
  timeoutMs: z.number().int().positive().default(120000),
  maxFileLines: z.number().int().positive().default(1000),
  maxFanIn: z.number().int().positive().default(25),
  rules: z.record(z.string(), SeveritySchema).default({}),
});
export type PartialConfig = z.input<typeof ConfigSchema>;

export const DEFAULT_CONFIG: VibeCheckConfig = {
  ignore: [],
  disabledAnalyzers: [],
  failOn: 'high',
  allowExecution: false,
  timeoutMs: 120000,
  maxFileLines: 1000,
  maxFanIn: 25,
  rules: {},
};

export const CONFIG_FILE_NAMES = ['.vibecheckrc.json', 'vibecheck.config.json'];

export function findConfigFile(root: string): string | null {
  for (const n of CONFIG_FILE_NAMES) {
    const p = join(root, n);
    if (existsSync(p)) return p;
  }
  return null;
}

/** Load config from .vibecheckrc.json / vibecheck.config.json / package.json "vibecheck". Throws with details on invalid config. */
export function loadConfig(root: string): { config: VibeCheckConfig; source: string | null } {
  let raw: unknown = undefined;
  let source: string | null = null;
  const file = findConfigFile(root);
  if (file) {
    source = file;
    try {
      raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    } catch (e) {
      throw new Error(
        `Invalid JSON in config file ${file}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  } else {
    const pkgPath = join(root, 'package.json');
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
        if (pkg['vibecheck'] !== undefined) {
          raw = pkg['vibecheck'];
          source = `${pkgPath}#vibecheck`;
        }
      } catch {
        /* malformed package.json is reported by the configuration analyzer */
      }
    }
  }
  if (raw === undefined) return { config: { ...DEFAULT_CONFIG }, source: null };
  const parsed = ConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid VibeCheck configuration in ${source}: ${issues}`);
  }
  return { config: { ...DEFAULT_CONFIG, ...parsed.data }, source };
}

export const DEFAULT_CONFIG_JSON = JSON.stringify(
  {
    ignore: [],
    disabledAnalyzers: [],
    failOn: 'high',
    allowExecution: false,
    timeoutMs: 120000,
    maxFileLines: 1000,
    maxFanIn: 25,
    rules: {},
  },
  null,
  2,
);
