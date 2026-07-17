import { z } from "zod";
import type { Tool } from "./types";
import { resolveApiName } from "./resolve";
import { loadSpec, loadSpecRaw, listSpecNames } from "../data/loader";
import { walkOperations, type Spec } from "../rubric/helpers";

const GetSpecInput = z.object({
  api: z.string().describe("API name (or close reference) whose spec you want."),
  includeRaw: z.boolean().optional().describe("Include the raw YAML text (default false; endpoints are always summarized)."),
});
type GetSpecInput = z.infer<typeof GetSpecInput>;

function endpointSummary(spec: Spec) {
  return walkOperations(spec).map(({ method, path, op }) => ({
    method: method.toUpperCase(),
    path,
    summary: op.summary ?? null,
    operationId: op.operationId ?? null,
  }));
}

/**
 * get_spec — retrieve an API's OpenAPI spec. Crucially returns hasSpec:false
 * with candidate names when no spec exists, rather than inventing one (S10).
 */
export const getSpecTool: Tool<GetSpecInput> = {
  name: "get_spec",
  description:
    "Retrieve the OpenAPI spec for an API: its endpoints (method + path + summary), and optionally the raw YAML. If no spec file exists for the API, returns hasSpec:false plus candidate API names — do NOT fabricate a spec in that case.",
  inputSchema: GetSpecInput,
  handler: (input, ctx) => {
    const { exact, candidates } = resolveApiName(input.api, ctx.index);
    const name = exact ?? input.api;
    const spec = exact ? loadSpec(exact) : null;

    if (!spec) {
      return {
        data: {
          resolved: exact,
          hasSpec: false,
          message: exact
            ? `"${exact}" exists in the catalog but has no OpenAPI spec file on record.`
            : `Could not resolve "${input.api}" to a catalog API.`,
          candidates,
        },
        citations: exact ? [{ kind: "api" as const, name: exact }] : [],
      };
    }

    const endpoints = endpointSummary(spec as Spec);
    return {
      data: {
        resolved: name,
        hasSpec: true,
        title: (spec as Spec).info?.title ?? name,
        endpointCount: endpoints.length,
        endpoints,
        rawYaml: input.includeRaw ? loadSpecRaw(name) : undefined,
      },
      citations: [{ kind: "spec" as const, file: `${name}.yaml` }],
    };
  },
};

/** list_specs — which catalog APIs have (and lack) an OpenAPI spec. */
export const listSpecsTool: Tool<Record<string, never>> = {
  name: "list_specs",
  description:
    "List which APIs have an OpenAPI spec file available for assessment, and which catalog APIs have no spec. Use before ranking specs or when asked what can be assessed.",
  inputSchema: z.object({}),
  handler: (_input, ctx) => {
    const withSpec = listSpecNames();
    const withSpecSet = new Set(withSpec);
    const withoutSpec = ctx.index.apis.map((a) => a.name).filter((n) => !withSpecSet.has(n));
    return {
      data: { total: ctx.index.apis.length, withSpecCount: withSpec.length, withSpec, withoutSpecCount: withoutSpec.length, withoutSpec },
      citations: withSpec.map((n) => ({ kind: "spec" as const, file: `${n}.yaml` })),
    };
  },
};
