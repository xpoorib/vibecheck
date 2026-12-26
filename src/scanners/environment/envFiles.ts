/**
 * Environment file handling.
 *
 * VibeCheck only ever extracts *key names* from `.env` files. Values are
 * discarded immediately and are never stored, printed or included in reports.
 */

export interface EnvFileParseResult {
  file: string;
  keys: Set<string>;
  errors: Array<{ line: number; message: string }>;
  duplicateKeys: string[];
}

export const ENV_FILE_PATTERN = /(^|\/)\.env(\.[\w-]+)*$/;
export const ENV_EXAMPLE_PATTERN = /(^|\/)\.env\.(example|sample|template|dist)$/;

export function isEnvExampleFile(relativePath: string): boolean {
  return ENV_EXAMPLE_PATTERN.test(relativePath);
}

export function isEnvFile(relativePath: string): boolean {
  const base = relativePath.split('/').pop() ?? relativePath;
  if (!ENV_FILE_PATTERN.test(base)) return false;
  return !isEnvExampleFile(base) && base !== '.env.example';
}

/**
 * Parse the keys of an `.env` file without retaining values.
 * Supports `export KEY=value`, comments, quoted values and bare keys.
 */
export function parseEnvKeys(relativePath: string, content: string): EnvFileParseResult {
  const keys = new Set<string>();
  const errors: Array<{ line: number; message: string }> = [];
  const duplicates = new Set<string>();
  const lines = content.split(/\r?\n/);

  lines.forEach((rawLine, index) => {
    const lineNumber = index + 1;
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) return;

    const withoutExport = line.startsWith('export ') ? line.slice(7).trim() : line;
    const equals = withoutExport.indexOf('=');
    if (equals === -1) {
      // A bare key without "=" is tolerated by dotenv but suspicious.
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(withoutExport)) {
        keys.add(withoutExport);
        return;
      }
      errors.push({ line: lineNumber, message: 'Line is not a KEY=value assignment.' });
      return;
    }

    const key = withoutExport.slice(0, equals).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      errors.push({ line: lineNumber, message: 'Invalid variable name.' });
      return;
    }
    if (keys.has(key)) duplicates.add(key);
    keys.add(key);
    // The value is deliberately dropped here.
  });

  return { file: relativePath, keys, errors, duplicateKeys: [...duplicates] };
}

export interface ParsedEnvFiles {
  /** Keys provided by real env files (excluding examples). */
  provided: Map<string, string[]>;
  /** Keys documented in example files. */
  documented: Map<string, string[]>;
  files: string[];
  examples: string[];
  errors: Array<{ file: string; line: number; message: string }>;
  duplicates: Array<{ file: string; key: string }>;
}

export async function readEnvFiles(
  files: { read(path: string): Promise<string | null>; files: readonly string[] },
  extraFiles: readonly string[] = [],
): Promise<ParsedEnvFiles> {
  const provided = new Map<string, string[]>();
  const documented = new Map<string, string[]>();
  const envFiles: string[] = [];
  const exampleFiles: string[] = [];
  const errors: ParsedEnvFiles['errors'] = [];
  const duplicates: ParsedEnvFiles['duplicates'] = [];

  const candidates = new Set<string>();
  for (const file of files.files) {
    const base = file.split('/').pop() ?? file;
    if (!/^\.env(\..+)?$/.test(base)) continue;
    if (file.split('/').length > 2) continue;
    candidates.add(file);
  }
  for (const extra of extraFiles) candidates.add(extra.replace(/^\.\//, ''));

  for (const file of [...candidates].sort()) {
    if (!files.files.includes(file)) continue;
    const content = await files.read(file);
    if (content === null) continue;
    const parsed = parseEnvKeys(file, content);
    for (const error of parsed.errors)
      errors.push({ file, line: error.line, message: error.message });
    for (const duplicate of parsed.duplicateKeys) duplicates.push({ file, key: duplicate });

    const isExample = isEnvExampleFile(file);
    const target = isExample ? documented : provided;
    if (isExample) exampleFiles.push(file);
    else envFiles.push(file);

    for (const key of parsed.keys) {
      const list = target.get(key) ?? [];
      list.push(file);
      target.set(key, list);
    }
  }

  return { provided, documented, files: envFiles, examples: exampleFiles, errors, duplicates };
}
