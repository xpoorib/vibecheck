import { createCheckResult } from '../../core/finding.js';
import type { Scanner } from '../../types/findings.js';
import type { ScanContext } from '../../types/context.js';
import { runStructureCheck } from './structure.js';

export { detectProject } from './detect.js';
export { parseManifest, allDeclaredDependencies, dependencyCount } from './packageJson.js';
export type { PackageManifest, ManifestEntryPoint } from './packageJson.js';
export { loadTsConfig, readTsConfig } from './tsconfig.js';
export type { TsConfigInfo } from './tsconfig.js';
export { runStructureCheck } from './structure.js';

function describeStack(ctx: ScanContext): string {
  const parts: string[] = [];
  const mainFramework = ctx.project.frameworks.find((framework) => framework.kind !== 'tooling');
  parts.push(mainFramework?.name ?? 'Node.js project');
  parts.push(ctx.project.primaryLanguage);
  const packageManager = ctx.project.packageManagers[0];
  if (packageManager) parts.push(packageManager.name);
  return parts.join(' · ');
}

/** Detection summary: always runs, never fails a scan on its own. */
export const projectScanner: Scanner = {
  id: 'project',
  title: 'Project detection',
  category: 'project',
  async run(ctx) {
    const started = Date.now();
    const notes: string[] = [];
    notes.push(
      `Languages: ${
        ctx.project.languages
          .slice(0, 4)
          .map((language) => `${language.name} (${language.files})`)
          .join(', ') || 'none detected'
      }`,
    );
    if (ctx.project.frameworks.length > 0) {
      notes.push(
        `Detected: ${ctx.project.frameworks.map((framework) => framework.name).join(', ')}`,
      );
    }
    if (ctx.project.packageManagers.length > 0) {
      notes.push(
        `Package manager: ${ctx.project.packageManagers
          .map((manager) => `${manager.name}${manager.evidence ? ` (${manager.evidence})` : ''}`)
          .join(', ')}`,
      );
    }
    if (ctx.project.isMonorepo) {
      notes.push(`Monorepo workspaces: ${ctx.project.workspaces.join(', ') || 'detected'}`);
    }
    if (ctx.project.configFiles.length > 0) {
      notes.push(`Config files: ${ctx.project.configFiles.slice(0, 10).join(', ')}`);
    }

    return createCheckResult('project', 'Project detection', [], Date.now() - started, {
      status: 'pass',
      summary: describeStack(ctx),
      notes,
    });
  },
};

export const structureScanner: Scanner = {
  id: 'structure',
  title: 'Project structure',
  category: 'project',
  run: runStructureCheck,
};
