import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context";
import { runTool } from "../tools";

const bool = (v: unknown): boolean | undefined =>
  v === undefined ? undefined : v === "true" || v === "1" || v === true;
const list = (v: unknown): string[] | undefined =>
  v === undefined ? undefined : String(v).split(",").map((s) => s.trim()).filter(Boolean);

/** Catalog & spec read endpoints. All back onto the same deterministic tools. */
export function registerCatalogRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get("/catalog", async (req) => {
    const q = req.query as Record<string, unknown>;
    const input = {
      domain: q.domain as string | undefined,
      status: q.status as string | undefined,
      protocol: q.protocol as string | undefined,
      nameContains: q.nameContains as string | undefined,
      dependsOn: q.dependsOn as string | undefined,
      external: bool(q.external),
      publicGateway: bool(q.publicGateway),
      ungatewayed: bool(q.ungatewayed),
      hasSpec: bool(q.hasSpec),
      isActive: bool(q.isActive),
      tags: list(q.tags),
      anyTags: list(q.anyTags),
    };
    return (await runTool("query_catalog", input, ctx)).data;
  });

  app.get("/catalog/data-quality", async () => ({ issues: ctx.index.issues, count: ctx.index.issues.length }));

  app.get<{ Params: { name: string } }>("/catalog/:name", async (req, reply) => {
    const api = ctx.index.byName.get(req.params.name);
    if (!api) return reply.code(404).send({ error: `Unknown API "${req.params.name}".` });
    return api;
  });

  app.get<{ Params: { name: string } }>("/catalog/:name/impact", async (req) => {
    return (await runTool("get_impact", { api: req.params.name }, ctx)).data;
  });

  app.get<{ Params: { name: string } }>("/catalog/:name/dependencies", async (req) => {
    return (await runTool("get_dependencies", { api: req.params.name }, ctx)).data;
  });

  app.get("/specs", async () => (await runTool("list_specs", {}, ctx)).data);

  app.get<{ Params: { name: string }; Querystring: { raw?: string } }>("/specs/:name", async (req) => {
    return (await runTool("get_spec", { api: req.params.name, includeRaw: req.query.raw === "true" }, ctx)).data;
  });
}
