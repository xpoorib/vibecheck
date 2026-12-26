import type { Scanner } from '../types/findings.js';
import { projectScanner, structureScanner } from '../scanners/project/index.js';
import { importsScanner } from '../scanners/imports/index.js';
import { dependenciesScanner } from '../scanners/dependencies/index.js';
import { environmentScanner } from '../scanners/environment/index.js';
import { securityScanner } from '../scanners/security/index.js';
import { qualityScanner } from '../scanners/quality/index.js';
import { typescriptAnalyzer } from '../analyzers/typescript.js';
import { eslintAnalyzer } from '../analyzers/eslint.js';
import { buildValidator } from '../validators/build.js';

/**
 * Scanner order matters: the imports check builds the dependency graph that
 * the quality check reuses, and the build validator runs last because it is
 * the slowest and only runs with explicit consent.
 */
export const ALL_SCANNERS: readonly Scanner[] = [
  projectScanner,
  structureScanner,
  importsScanner,
  dependenciesScanner,
  environmentScanner,
  securityScanner,
  qualityScanner,
  typescriptAnalyzer,
  eslintAnalyzer,
  buildValidator,
];

export function scannerIds(): string[] {
  return ALL_SCANNERS.map((scanner) => scanner.id);
}

export function findScanner(id: string): Scanner | undefined {
  return ALL_SCANNERS.find((scanner) => scanner.id === id);
}
