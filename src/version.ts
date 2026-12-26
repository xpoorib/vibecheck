/**
 * Tool version. Kept as a source constant so the CLI can report it without
 * filesystem lookups; `tests/unit/version.test.ts` asserts that it stays in
 * sync with package.json.
 */
export const VERSION = '0.1.0';
export const TOOL_NAME = 'vibecheck';
export const REPORT_SCHEMA_VERSION = 1;
