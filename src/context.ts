import { loadCatalog, loadRubric } from "./data/loader";
import { buildIndex, type CatalogIndex } from "./data/normalize";
import { DependencyGraph } from "./data/graph";
import { resolveLLMConfig, type LLMConfig } from "./config";
import type { Rubric } from "./data/types";

/**
 * Everything the routes, tools, and agent need, assembled once at boot.
 * Pure data + graph; no network. The LLM provider is resolved lazily so the
 * deterministic layer never depends on any API key being present.
 */
export interface AppContext {
  index: CatalogIndex;
  graph: DependencyGraph;
  rubric: Rubric;
  llm: LLMConfig;
}

let cached: AppContext | null = null;

export function buildContext(): AppContext {
  if (cached) return cached;
  const index = buildIndex(loadCatalog());
  cached = {
    index,
    graph: new DependencyGraph(index),
    rubric: loadRubric(),
    llm: resolveLLMConfig(),
  };
  return cached;
}
