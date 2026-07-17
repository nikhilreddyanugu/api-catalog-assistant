import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context";
import { runTool } from "../tools";
import { loadSpec, listSpecNames } from "../data/loader";
import { runRubric } from "../rubric";
import type { Spec } from "../rubric/helpers";

/** Rubric assessment endpoints (deterministic — no LLM). */
export function registerAssessRoutes(app: FastifyInstance, ctx: AppContext) {
  // Rank every spec by score — S08. Pure, cache-friendly, computed on demand.
  app.get("/assess", async () => {
    const ranked = listSpecNames()
      .map((name) => runRubric(name, loadSpec(name) as Spec))
      .map((r) => ({
        api: r.api,
        score: r.score,
        categoryScores: r.categoryScores,
        failed: r.summary.failed,
        highSeverityFailures: r.summary.highSeverityFailures,
      }))
      .sort((a, b) => b.score - a.score || a.highSeverityFailures.length - b.highSeverityFailures.length);
    return { count: ranked.length, ranked };
  });

  app.post<{ Params: { name: string }; Body: { category?: string } }>("/assess/:name", async (req) => {
    const input = { api: req.params.name, category: req.body?.category as any };
    return (await runTool("assess_spec", input, ctx)).data;
  });

  // GET variant for convenience / browser use.
  app.get<{ Params: { name: string }; Querystring: { category?: string } }>("/assess/:name", async (req) => {
    return (await runTool("assess_spec", { api: req.params.name, category: req.query.category as any }, ctx)).data;
  });
}
