/**
 * Import graph helpers: cycle detection and "is this file imported?" lookups.
 */

export interface CycleResult {
  cycles: string[][];
  truncated: boolean;
}

/** Rotate a cycle so that it starts with its smallest node (for deduping). */
function canonicalise(cycle: string[]): string[] {
  if (cycle.length === 0) return cycle;
  let startIndex = 0;
  for (let i = 1; i < cycle.length; i += 1) {
    if (cycle[i]! < cycle[startIndex]!) startIndex = i;
  }
  return [...cycle.slice(startIndex), ...cycle.slice(0, startIndex)];
}

/**
 * Find circular dependencies using iterative depth-first search.
 *
 * Only cycles of length >= 2 are reported. Each distinct cycle is returned
 * once, and the result is capped to keep reports readable.
 */
export function findCycles(
  graph: ReadonlyMap<string, readonly string[]>,
  options: { maxCycles?: number } = {},
): CycleResult {
  const maxCycles = options.maxCycles ?? 20;
  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const color = new Map<string, number>();
  const stack: string[] = [];
  const seen = new Set<string>();
  const cycles: string[][] = [];
  let truncated = false;

  for (const node of graph.keys()) color.set(node, WHITE);

  const visit = (start: string): void => {
    // Explicit stack of [node, childIndex].
    const frames: Array<{ node: string; index: number }> = [{ node: start, index: 0 }];
    color.set(start, GRAY);
    stack.push(start);

    while (frames.length > 0) {
      const frame = frames[frames.length - 1]!;
      const children = graph.get(frame.node) ?? [];
      if (frame.index >= children.length) {
        frames.pop();
        color.set(frame.node, BLACK);
        stack.pop();
        continue;
      }
      const child = children[frame.index]!;
      frame.index += 1;

      if (child === frame.node) continue; // self import, handled separately
      if (!graph.has(child)) continue; // external file
      const childColor = color.get(child) ?? WHITE;
      if (childColor === GRAY) {
        const position = stack.indexOf(child);
        if (position !== -1) {
          const cycle = canonicalise(stack.slice(position));
          if (cycle.length > 1) {
            const key = cycle.join('\u0000');
            if (!seen.has(key)) {
              seen.add(key);
              if (cycles.length < maxCycles) cycles.push(cycle);
              else truncated = true;
            }
          }
        }
        continue;
      }
      if (childColor === BLACK) continue;
      color.set(child, GRAY);
      stack.push(child);
      frames.push({ node: child, index: 0 });
    }
  };

  for (const node of graph.keys()) {
    if ((color.get(node) ?? WHITE) === WHITE) visit(node);
    if (cycles.length >= maxCycles) {
      truncated = true;
      break;
    }
  }

  return { cycles, truncated };
}

/** Collect every file that is the target of at least one import. */
export function importedFileSet(graph: ReadonlyMap<string, readonly string[]>): Set<string> {
  const imported = new Set<string>();
  for (const targets of graph.values()) {
    for (const target of targets) imported.add(target);
  }
  return imported;
}

/** Format a cycle for display: `a.ts → b.ts → a.ts`. */
export function formatCycle(cycle: readonly string[]): string {
  return [...cycle, cycle[0]].filter((entry): entry is string => entry !== undefined).join(' → ');
}
