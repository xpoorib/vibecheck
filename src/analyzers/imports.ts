import { makeFinding } from '../finding.js';
import {
  extractImports,
  isBareSpecifier,
  NODE_BUILTINS,
  packageNameOf,
  relativePosix,
  resolveSpecifier,
} from '../core/imports.js';
import type { Analyzer, Finding } from '../types/index.js';

export function findCycles(graph: Map<string, string[]>): string[][] {
  const cycles: string[][] = [];
  const state = new Map<string, number>(); // 0 unvisited 1 visiting 2 done
  const stack: string[] = [];
  const seen = new Set<string>();
  const visit = (node: string): void => {
    state.set(node, 1);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      const s = state.get(next) ?? 0;
      if (s === 1) {
        const idx = stack.indexOf(next);
        const cyc = [...stack.slice(idx), next];
        const key = [...cyc].sort().join('|');
        if (!seen.has(key)) {
          seen.add(key);
          cycles.push(cyc);
        }
      } else if (s === 0) {
        visit(next);
      }
    }
    stack.pop();
    state.set(node, 2);
  };
  for (const n of graph.keys()) if ((state.get(n) ?? 0) === 0) visit(n);
  return cycles;
}

/** Build local import graph (relPath -> relPaths). Exposed for architecture analyzer. */
export function buildLocalGraph(
  ctxFiles: Array<{ absPath: string; relPath: string; content: string }>,
  root: string,
  aliases: Record<string, string[]>,
): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  const known = new Set(ctxFiles.map((f) => f.relPath));
  for (const f of ctxFiles) {
    const targets: string[] = [];
    for (const imp of extractImports(f.content)) {
      const resolved = resolveSpecifier(imp.specifier, f.absPath, root, aliases);
      if (resolved) {
        const rp = relativePosix(root, resolved);
        if (known.has(rp) && !targets.includes(rp)) targets.push(rp);
      }
    }
    graph.set(f.relPath, targets);
  }
  return graph;
}

export const importAnalyzer: Analyzer = {
  id: 'imports',
  name: 'Import Analyzer',
  description:
    'Resolves local, aliased and package imports; detects missing modules and circular dependencies.',
  run(ctx) {
    const findings: Finding[] = [];
    const graph = buildLocalGraph(ctx.files, ctx.root, ctx.project.tsConfigPathAliases);
    const declared = new Set(Object.keys(ctx.project.declaredDeps));

    for (const file of ctx.files) {
      if (!/\.(ts|tsx|js|jsx|mjs|cjs|mts|cts|vue|svelte)$/.test(file.relPath)) continue;
      for (const imp of extractImports(file.content)) {
        const spec = imp.specifier;
        if (isBareSpecifier(spec)) {
          const pkgName = spec.startsWith('node:')
            ? spec.slice(5).split('/')[0]
            : packageNameOf(spec);
          if (!pkgName) continue;
          if (spec.startsWith('node:') || NODE_BUILTINS.has(pkgName)) continue;
          // scoped / subpath of builtin handled above; check declared or installed
          if (!declared.has(pkgName)) {
            // only warn if project has a manifest (otherwise everything is "missing")
            if (ctx.project.packageJson) {
              findings.push(
                makeFinding({
                  ruleId: 'imports/missing-package',
                  analyzer: 'imports',
                  severity: 'medium',
                  title: 'Imported package is not declared',
                  message: `Package '${pkgName}' is imported but not listed in package.json dependencies.`,
                  file: file.relPath,
                  line: imp.line,
                  column: imp.column,
                  evidence: spec,
                  suggestion: `Add '${pkgName}' to dependencies (or remove the import).`,
                  confidence: 'high',
                }),
              );
            }
          }
          continue;
        }
        const resolved = resolveSpecifier(
          spec,
          file.absPath,
          ctx.root,
          ctx.project.tsConfigPathAliases,
        );
        if (!resolved) {
          findings.push(
            makeFinding({
              ruleId: 'imports/unresolved',
              analyzer: 'imports',
              severity: 'high',
              title: 'Unresolved import',
              message: `Cannot resolve '${spec}' from this file. The target module does not exist or is not covered by path aliases.`,
              file: file.relPath,
              line: imp.line,
              column: imp.column,
              evidence: spec,
              suggestion: 'Check the path, file extension and any tsconfig path aliases.',
              confidence: 'high',
            }),
          );
        }
      }
    }

    for (const cyc of findCycles(graph)) {
      const first = cyc[0] ?? '';
      findings.push(
        makeFinding({
          ruleId: 'imports/circular-dependency',
          analyzer: 'imports',
          severity: 'medium',
          title: 'Circular dependency',
          message: `Circular import chain detected: ${cyc.join(' -> ')}.`,
          file: first,
          evidence: cyc.join(' -> '),
          suggestion:
            'Break the cycle by extracting shared code into a third module or using dependency inversion.',
          confidence: 'high',
        }),
      );
    }

    return { findings };
  },
};
