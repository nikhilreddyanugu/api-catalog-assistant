import { z } from "zod";
import type { Tool } from "./types";
import type { NormalizedApi } from "../data/types";
import { normalizeStatus } from "../data/normalize";

const InputSchema = z.object({
  domain: z.string().optional().describe("Business domain, e.g. 'Payments' (case-insensitive)."),
  status: z.string().optional().describe("Lifecycle status: production | beta | deprecated | development."),
  isActive: z.boolean().optional().describe("If true, only production or beta APIs."),
  tags: z.array(z.string()).optional().describe("Require ALL of these tags (case-insensitive)."),
  anyTags: z.array(z.string()).optional().describe("Require ANY of these tags (case-insensitive)."),
  protocol: z.string().optional().describe("Protocol, e.g. REST, gRPC, GraphQL, Kafka."),
  external: z.boolean().optional().describe("Filter by the 'external' tag."),
  publicGateway: z.boolean().optional().describe("Whether it sits behind a public edge gateway (kong-prod/apigee-edge)."),
  ungatewayed: z.boolean().optional().describe("Whether it has no managed gateway (gateway null/none)."),
  dependsOn: z.string().optional().describe("Only APIs that directly depend on this API name."),
  nameContains: z.string().optional().describe("Substring match on the API name."),
  hasSpec: z.boolean().optional().describe("Whether an OpenAPI spec file exists for the API."),
});
type Input = z.infer<typeof InputSchema>;

function trim(api: NormalizedApi) {
  return {
    name: api.name,
    domain: api.domain,
    status: api.statusNorm,
    tags: api.tags,
    protocol: api.protocol,
    gateway: api.gateway ?? null,
    isExternal: api.isExternal,
    isPublicGateway: api.isPublicGateway,
    endpoints: api.endpoints,
    owner: api.owner ?? null,
    dependencies: api.dependencies,
    hasSpec: api.hasSpec,
  };
}

const lower = (s: string) => s.trim().toLowerCase();

/** Deterministic structured filter over the catalog — no LLM, exact results. */
export const queryCatalogTool: Tool<Input> = {
  name: "query_catalog",
  description:
    "Filter the API catalog by structured fields (domain, status, tags, protocol, gateway, external, dependsOn, etc.). Use this for precise questions like 'production payment APIs' or 'external APIs not behind a gateway'. Returns matching APIs.",
  inputSchema: InputSchema,
  handler: (input, ctx) => {
    let apis = ctx.index.apis;
    const f = input;

    if (f.domain) apis = apis.filter((a) => lower(a.domain) === lower(f.domain!));
    if (f.status) apis = apis.filter((a) => a.statusNorm === normalizeStatus(f.status!));
    if (f.isActive !== undefined) apis = apis.filter((a) => a.isActive === f.isActive);
    if (f.protocol) apis = apis.filter((a) => lower(a.protocol) === lower(f.protocol!));
    if (f.external !== undefined) apis = apis.filter((a) => a.isExternal === f.external);
    if (f.publicGateway !== undefined) apis = apis.filter((a) => a.isPublicGateway === f.publicGateway);
    if (f.ungatewayed !== undefined) apis = apis.filter((a) => a.isUngatewayed === f.ungatewayed);
    if (f.hasSpec !== undefined) apis = apis.filter((a) => a.hasSpec === f.hasSpec);
    if (f.nameContains) apis = apis.filter((a) => a.name.toLowerCase().includes(lower(f.nameContains!)));
    if (f.dependsOn) apis = apis.filter((a) => a.dependencies.includes(f.dependsOn!));
    if (f.tags?.length) {
      const want = f.tags.map(lower);
      apis = apis.filter((a) => want.every((t) => a.tags.map(lower).includes(t)));
    }
    if (f.anyTags?.length) {
      const want = f.anyTags.map(lower);
      apis = apis.filter((a) => want.some((t) => a.tags.map(lower).includes(t)));
    }

    const results = apis.map(trim);
    return {
      data: { count: results.length, filters: f, results },
      citations: results.map((r) => ({ kind: "api" as const, name: r.name })),
    };
  },
};
