import { z } from "zod";
import type { Tool } from "./types";
import { resolveApiName } from "./resolve";

const ApiInput = z.object({
  api: z.string().describe("The API name (or a close reference) to analyze."),
});
type ApiInput = z.infer<typeof ApiInput>;

/** get_impact — reverse dependency / blast-radius analysis (S02, S04). */
export const getImpactTool: Tool<ApiInput> = {
  name: "get_impact",
  description:
    "Find what depends on an API — i.e. what breaks if it goes down. Returns direct dependents, all transitive dependents, and which of those are active (production/beta). Use for 'what depends on X' or 'what breaks if I take down X'.",
  inputSchema: ApiInput,
  handler: (input, ctx) => {
    const { exact, candidates } = resolveApiName(input.api, ctx.index);
    if (!exact) {
      return { data: { resolved: null, candidates, message: `Could not resolve "${input.api}" to a single API.` }, citations: [] };
    }
    const impact = ctx.graph.getDependents(exact);
    const citations = [
      { kind: "api" as const, name: exact },
      ...impact.directDependents.map((n) => ({ kind: "api" as const, name: n })),
    ];
    return { data: { resolved: exact, ...impact }, citations };
  },
};

/** get_dependencies — forward dependencies of an API. */
export const getDependenciesTool: Tool<ApiInput> = {
  name: "get_dependencies",
  description:
    "Find what an API depends on (its upstreams), directly and transitively. Use for 'what does X need to work'.",
  inputSchema: ApiInput,
  handler: (input, ctx) => {
    const { exact, candidates } = resolveApiName(input.api, ctx.index);
    if (!exact) {
      return { data: { resolved: null, candidates, message: `Could not resolve "${input.api}".` }, citations: [] };
    }
    const deps = ctx.graph.getDependencies(exact);
    return {
      data: { resolved: exact, ...deps },
      citations: [{ kind: "api" as const, name: exact }, ...deps.directDependencies.map((n) => ({ kind: "api" as const, name: n }))],
    };
  },
};
