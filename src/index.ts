export { runScan, shouldFail, DEFAULT_ANALYZERS } from './core/engine.js';
export type { ScanOptions, ScanOutcome } from './core/engine.js';
export { loadConfig, ConfigSchema, DEFAULT_CONFIG } from './core/config.js';
export { discoverProject, parseTsConfig } from './core/discovery.js';
export { scanFiles } from './core/scanner.js';
export { extractImports, resolveSpecifier } from './core/imports.js';
export {
  renderReport,
  formatTerminal,
  formatJson,
  formatHtml,
  formatMarkdown,
  formatGithub,
} from './reporters/reporters.js';
export { writeBaseline, readBaseline, applyBaseline } from './core/baseline.js';
export {
  customRulesAnalyzer,
  loadCustomRules,
  CustomRuleSchema,
  CUSTOM_RULES_DIR,
} from './analyzers/customRules.js';
export type { CustomRule, LoadedCustomRules } from './analyzers/customRules.js';
export { VERSION } from './version.js';
export * from './types/index.js';
export type { Analyzer } from './types/index.js';
