import { z } from "zod";
import type { Tool } from "./types";
import { resolveApiName } from "./resolve";
import { loadSpec } from "../data/loader";
import { runRubric, noSpecResult } from "../rubric";
import type { Spec } from "../rubric/helpers";
import type { Citation } from "../data/types";

const Input = z.object({
  api: z.string().describe("API name (or close reference) whose spec to assess."),
  category: z
    .enum(["documentation", "security", "design", "completeness"])
    .optional()
    .describe("Optionally restrict the report to a single rubric category (e.g. 'security' for S07)."),
});
type Input = z.infer<typeof Input>;

/**
 * assess_spec — deterministic rubric scoring of a spec. The score and pass/fail
 * come entirely from code; the LLM only narrates the findings into fixes.
 */
export const assessSpecTool: Tool<Input> = {
  name: "assess_spec",
  description:
    "Assess an API's OpenAPI spec against the 12-rule quality rubric. Returns a deterministic 0-100 score, per-rule pass/fail with concrete findings (file locations), and category scores. Optionally filter to one category. If the API has no spec, returns hasSpec:false.",
  inputSchema: Input,
  handler: (input, ctx) => {
    const { exact, candidates } = resolveApiName(input.api, ctx.index);
    if (!exact) {
      return { data: { resolved: null, hasSpec: false, candidates, message: `Could not resolve "${input.api}".` }, citations: [] };
    }
    const spec = loadSpec(exact);
    if (!spec) {
      return {
        data: { ...noSpecResult(exact), message: `"${exact}" has no OpenAPI spec to assess.`, candidates },
        citations: [{ kind: "api", name: exact }],
      };
    }

    let result = runRubric(exact, spec as Spec);
    if (input.category) {
      const rules = result.rules.filter((r) => r.categoryId === input.category);
      result = { ...result, rules };
    }

    const citations: Citation[] = [
      { kind: "spec", file: `${exact}.yaml` },
      ...result.rules.filter((r) => r.passed === false).map((r) => ({ kind: "rule" as const, id: r.id })),
    ];
    return { data: result, citations };
  },
};
