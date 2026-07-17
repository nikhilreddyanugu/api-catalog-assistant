import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context";
import { runAgent } from "../agent/loop";

/** Natural-language endpoint — routes through the tool-calling agent. */
export function registerAskRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post<{ Body: { question?: string } }>("/ask", async (req, reply) => {
    const question = req.body?.question?.trim();
    if (!question) return reply.code(400).send({ error: "Body must include a non-empty 'question'." });
    try {
      return await runAgent(question, ctx);
    } catch (err) {
      req.log.error(err);
      return reply.code(502).send({
        error: "The LLM provider failed. The deterministic endpoints (/catalog, /assess) still work, and setting no API key falls back to the heuristic agent.",
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  });
}
