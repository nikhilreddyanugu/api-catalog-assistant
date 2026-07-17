import type { CatalogIndex } from "./normalize";

export interface ImpactResult {
  api: string;
  /** APIs that directly declare `api` in their dependencies. */
  directDependents: string[];
  /** All transitive dependents (who breaks, at any depth, if `api` goes down). */
  transitiveDependents: string[];
  /** Transitive dependents that are active (production||beta). */
  activeDependents: string[];
}

export interface DependencyResult {
  api: string;
  directDependencies: string[];
  transitiveDependencies: string[];
}

/**
 * Bidirectional dependency graph over the catalog.
 *
 * `forward[a]` = what a depends on (declared).
 * `reverse[a]` = who depends on a (inverted) — powers impact / blast-radius
 * analysis (S02) and "deprecated-but-still-depended-on" (S04).
 *
 * All traversals are cycle-safe via a visited set.
 */
export class DependencyGraph {
  private forward = new Map<string, string[]>();
  private reverse = new Map<string, string[]>();

  constructor(private index: CatalogIndex) {
    for (const api of index.apis) {
      if (!this.forward.has(api.name)) this.forward.set(api.name, []);
      if (!this.reverse.has(api.name)) this.reverse.set(api.name, []);
    }
    for (const api of index.apis) {
      for (const dep of api.dependencies) {
        this.forward.get(api.name)!.push(dep);
        if (!this.reverse.has(dep)) this.reverse.set(dep, []); // dangling target
        this.reverse.get(dep)!.push(api.name);
      }
    }
  }

  private bfs(start: string, edges: Map<string, string[]>): string[] {
    const visited = new Set<string>();
    const queue = [...(edges.get(start) ?? [])];
    while (queue.length) {
      const node = queue.shift()!;
      if (visited.has(node) || node === start) continue;
      visited.add(node);
      for (const next of edges.get(node) ?? []) {
        if (!visited.has(next)) queue.push(next);
      }
    }
    return [...visited].sort();
  }

  getDependents(api: string): ImpactResult {
    const directDependents = [...(this.reverse.get(api) ?? [])].sort();
    const transitiveDependents = this.bfs(api, this.reverse);
    const activeDependents = transitiveDependents.filter(
      (name) => this.index.byName.get(name)?.isActive,
    );
    return { api, directDependents, transitiveDependents, activeDependents };
  }

  getDependencies(api: string): DependencyResult {
    return {
      api,
      directDependencies: [...(this.forward.get(api) ?? [])].sort(),
      transitiveDependencies: this.bfs(api, this.forward),
    };
  }
}
