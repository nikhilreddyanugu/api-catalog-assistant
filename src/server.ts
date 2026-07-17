import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { buildContext } from "./context";
import { PORT, HOST, PUBLIC_DIR } from "./config";
import { registerCatalogRoutes } from "./routes/catalog.routes";
import { registerAssessRoutes } from "./routes/assess.routes";
import { registerAskRoutes } from "./routes/ask.routes";

const app = Fastify({ logger: true });
const ctx = buildContext();

app.get("/health", async () => ({
  status: "ok",
  apis: ctx.index.apis.length,
  dataQualityIssues: ctx.index.issues.length,
  llm: ctx.llm.provider ? `${ctx.llm.provider}:${ctx.llm.model}` : "heuristic (no API key configured)",
}));

registerCatalogRoutes(app, ctx);
registerAssessRoutes(app, ctx);
registerAskRoutes(app, ctx);

// Serve the single-page demo UI, if present.
if (existsSync(PUBLIC_DIR)) {
  app.register(fastifyStatic, { root: PUBLIC_DIR, prefix: "/" });
}

app.listen({ port: PORT, host: HOST }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
