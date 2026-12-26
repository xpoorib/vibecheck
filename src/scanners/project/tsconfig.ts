import { isPlainObject, parseJsonTolerant } from '../../utils/text.js';
import type { ScanContext } from '../../types/context.js';

export interface TsConfigInfo {
  exists: boolean;
  valid: boolean;
  /** Path of the file that was read (tsconfig.json or jsconfig.json). */
  path?: string;
  error?: { message: string; line?: number; column?: number };
  strict?: boolean;
  noImplicitAny?: boolean;
  baseUrl?: string;
  paths?: Record<string, string[]>;
  moduleResolution?: string;
  module?: string;
}

/** Read tsconfig.json / jsconfig.json without executing TypeScript. */
export async function readTsConfig(ctx: ScanContext): Promise<TsConfigInfo> {
  for (const file of ['tsconfig.json', 'jsconfig.json']) {
    const raw = await ctx.files.read(file);
    if (raw === null) continue;
    const parsed = parseJsonTolerant<Record<string, unknown>>(raw);
    if (!parsed.ok || !isPlainObject(parsed.value)) {
      return {
        exists: true,
        valid: false,
        path: file,
        error: parsed.ok ? { message: 'Configuration must be a JSON object' } : parsed.error,
      };
    }
    const compilerOptions = isPlainObject(parsed.value.compilerOptions)
      ? parsed.value.compilerOptions
      : {};
    const paths = isPlainObject(compilerOptions.paths)
      ? Object.fromEntries(
          Object.entries(compilerOptions.paths).map(([key, value]) => [
            key,
            Array.isArray(value)
              ? value.filter((entry): entry is string => typeof entry === 'string')
              : [],
          ]),
        )
      : undefined;
    return {
      exists: true,
      valid: true,
      path: file,
      strict: compilerOptions.strict === true,
      noImplicitAny: compilerOptions.noImplicitAny === true,
      ...(typeof compilerOptions.baseUrl === 'string' ? { baseUrl: compilerOptions.baseUrl } : {}),
      ...(paths ? { paths } : {}),
      ...(typeof compilerOptions.moduleResolution === 'string'
        ? { moduleResolution: compilerOptions.moduleResolution }
        : {}),
      ...(typeof compilerOptions.module === 'string' ? { module: compilerOptions.module } : {}),
    };
  }
  return { exists: false, valid: false };
}

const cache = new WeakMap<ScanContext, Promise<TsConfigInfo>>();

/** Load the tsconfig once per scan and share the result between checks. */
export function loadTsConfig(ctx: ScanContext): Promise<TsConfigInfo> {
  let entry = cache.get(ctx);
  if (!entry) {
    entry = readTsConfig(ctx);
    cache.set(ctx, entry);
  }
  return entry;
}
