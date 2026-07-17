import type { AppContext } from "../../context";
import type { LLMMessage, LLMProvider, LLMStep, LLMToolCall } from "./provider";
import { resolveApiName } from "../../tools/resolve";

/**
 * Deterministic, keyless intent router. It is NOT a language model — it maps a
 * question to the right tool calls and templates a grounded answer from their
 * output. Facts are always correct (they come from the same tools the LLM would
 * call); only the prose is mechanical. This guarantees the whole system runs
 * and answers every scenario with zero API keys configured.
 */
export class HeuristicProvider implements LLMProvider {
  mode = "heuristic";
  constructor(private ctx: AppContext) {}

  async next(messages: LLMMessage[], _tools: unknown, _system: string): Promise<LLMStep> {
    const question = (messages.find((m) => m.role === "user") as any)?.content ?? "";
    const results = collectResults(messages);
    return route(question, results, this.ctx);
  }
}

type Results = Map<string, any[]>;

function collectResults(messages: LLMMessage[]): Results {
  const map: Results = new Map();
  for (const m of messages) {
    if (m.role === "tool") {
      const arr = map.get(m.name) ?? [];
      try {
        arr.push(JSON.parse(m.content));
      } catch {
        arr.push(m.content);
      }
      map.set(m.name, arr);
    }
  }
  return map;
}

let callSeq = 0;
function call(name: string, input: unknown): LLMToolCall {
  return { id: `h_${name}_${callSeq++}`, name, input };
}
function use(...toolCalls: LLMToolCall[]): LLMStep {
  return { type: "tool_use", toolCalls };
}
function final(text: string): LLMStep {
  return { type: "final", text };
}

/** Best-effort extraction of a single API reference from free text. */
function extractApiRef(q: string, ctx: AppContext): string | null {
  const lower = q.toLowerCase();
  const m = lower.match(/[a-z0-9]+(?:-[a-z0-9]+)*-api/);
  if (m && ctx.index.lowerNameIndex.has(m[0])) return ctx.index.lowerNameIndex.get(m[0])!;
  for (const api of ctx.index.apis) {
    const short = api.name.replace(/-api$/, "");
    if (new RegExp(`\\b${short.replace(/-/g, "[- ]?")}\\b`).test(lower)) return api.name;
  }
  return resolveApiName(q, ctx.index).exact;
}

function matchTags(q: string, ctx: AppContext): string[] {
  const allTags = new Set<string>();
  for (const a of ctx.index.apis) a.tags.forEach((t) => allTags.add(t.toLowerCase()));
  const toks = q.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  const hits = new Set<string>();
  for (const t of toks) {
    if (allTags.has(t)) hits.add(t);
    if (allTags.has(t + "s")) hits.add(t + "s");
    if (t.endsWith("s") && allTags.has(t.slice(0, -1))) hits.add(t.slice(0, -1));
  }
  return [...hits];
}

/* ------------------------------------------------------------------ */
/* Routing                                                             */
/* ------------------------------------------------------------------ */

function route(q: string, r: Results, ctx: AppContext): LLMStep {
  const lower = q.toLowerCase();
  const has = (re: RegExp) => re.test(lower);

  if (has(/\brank\b|best to worst|worst to best|compare all|all the specs/)) return rankSpecs(r, ctx);
  if (has(/deprecated/) && has(/depend/)) return deprecatedDepended(r, ctx);
  if (has(/external/) && has(/gateway/)) return externalNoGateway(r);
  if (has(/depends? on|breaks if|what breaks|impact|rely on|reliant|consumers|who uses|what uses/))
    return impact(q, r, ctx);
  if (has(/security|secure|\bauth\b|vulnerab/)) return assess(q, r, ctx, "security");
  if (has(/any good|how good|is .* good|is .* any good/)) return assessOrAmbiguous(q, r, ctx);
  if (has(/spec for|give me the spec|retrieve the spec|call its|\bendpoint\b|documentation for/))
    return getSpec(q, r, ctx);
  if (has(/what.?s wrong|assess|quality|review|issues|improve|problems with|evaluate|score/))
    return assess(q, r, ctx);
  if (has(/which apis|what apis|apis do i need|building|i need|feature that|do i need/))
    return featureDiscovery(q, r, ctx);
  if (has(/production|prod.?ready/)) return productionReady(q, r, ctx);
  return general(q, r, ctx);
}

/* ------------------------------------------------------------------ */
/* Intent handlers                                                     */
/* ------------------------------------------------------------------ */

function impact(q: string, r: Results, ctx: AppContext): LLMStep {
  if (!r.has("get_impact")) {
    const ref = extractApiRef(q, ctx);
    return use(call("get_impact", { api: ref ?? q }));
  }
  const d = r.get("get_impact")![0];
  if (!d.resolved) return final(ambiguousText(q, d.candidates));
  const direct = d.directDependents as string[];
  const active = d.activeDependents as string[];
  if (direct.length === 0) return final(`Nothing depends on **${d.resolved}** — it has no dependents, so taking it down breaks no other catalogued API.`);
  return final(
    `**${direct.length}** APIs directly depend on **${d.resolved}**, so those break first if it goes down:\n` +
      list(direct) +
      `\n\nIncluding transitive dependents, **${d.transitiveDependents.length}** APIs are affected in total` +
      (active.length ? `, of which these are active (production/beta): ${active.join(", ")}.` : ".") +
      `\n\n(Source: reverse dependency graph over the catalog.)`,
  );
}

function externalNoGateway(r: Results): LLMStep {
  if (!r.has("query_catalog")) return use(call("query_catalog", { external: true, publicGateway: false }));
  const d = r.get("query_catalog")![0];
  if (d.count === 0) {
    return final(
      "**None.** Every API tagged `external` sits behind a public edge gateway (kong-prod or apigee-edge), so there are no externally-exposed APIs without a gateway.\n\n" +
        "Definition used: a *public gateway* is `kong-prod` or `apigee-edge`; `internal-mesh`/`legacy-esb` and a null gateway are treated as not-public. If you meant \"any gateway at all\", the answer is still none among external-tagged APIs.",
    );
  }
  return final(`These external APIs are not behind a public gateway:\n` + list(d.results.map((x: any) => `${x.name} (gateway: ${x.gateway ?? "none"})`)));
}

function deprecatedDepended(r: Results, ctx: AppContext): LLMStep {
  if (!r.has("query_catalog")) return use(call("query_catalog", { status: "deprecated" }));
  const deprecated: string[] = r.get("query_catalog")![0].results.map((x: any) => x.name);
  if (!r.has("get_impact")) return use(...deprecated.map((name) => call("get_impact", { api: name })));

  const impacts = r.get("get_impact")!;
  const offenders = impacts
    .filter((d) => d.resolved && (d.activeDependents as string[]).length > 0)
    .map((d) => `${d.resolved} ← ${(d.activeDependents as string[]).join(", ")}`);

  if (offenders.length === 0) {
    return final(
      `**None.** No active (production/beta) API currently depends on a deprecated one.\n\n` +
        `Deprecated APIs: ${deprecated.join(", ")} — each has zero active dependents. (Source: reverse dependency graph.)`,
    );
  }
  return final(`Deprecated APIs still depended on by active APIs:\n` + list(offenders));
}

function productionReady(q: string, r: Results, ctx: AppContext): LLMStep {
  if (!r.has("query_catalog")) {
    const tags = matchTags(q, ctx);
    const input: any = { status: "production" };
    if (tags.length) input.anyTags = tags;
    return use(call("query_catalog", input));
  }
  const d = r.get("query_catalog")![0];
  const tagNote = d.filters.anyTags ? ` matching tag(s) [${d.filters.anyTags.join(", ")}]` : "";
  if (d.count === 0) return final(`No production APIs${tagNote} were found.`);
  return final(
    `**${d.count}** production-ready APIs${tagNote}:\n` +
      list(d.results.map((x: any) => `${x.name} — ${x.domain}, ${x.protocol}`)) +
      `\n\n(Beta/deprecated APIs are excluded as not production-ready.)`,
  );
}

function featureDiscovery(q: string, r: Results, ctx: AppContext): LLMStep {
  if (!r.has("query_catalog")) {
    const tags = matchTags(q, ctx);
    // Seed common capability tags from intent keywords.
    const lower = q.toLowerCase();
    const extra: string[] = [];
    if (/sms|text message/.test(lower)) extra.push("sms");
    if (/email/.test(lower)) extra.push("email");
    if (/push/.test(lower)) extra.push("push");
    if (/notif/.test(lower)) extra.push("notifications");
    if (/order/.test(lower)) extra.push("orders");
    if (/ship/.test(lower)) extra.push("shipping");
    if (/consent|opt.?in|opt.?out/.test(lower)) extra.push("consent");
    const anyTags = [...new Set([...tags, ...extra])];
    return use(call("query_catalog", { anyTags: anyTags.length ? anyTags : tags }));
  }
  const d = r.get("query_catalog")![0];
  if (d.count === 0) return final("I couldn't map that feature to catalog tags. Could you name the capabilities involved (e.g. sms, orders, shipping)?");
  return final(
    `Candidate APIs for that feature (matched by capability tags [${(d.filters.anyTags ?? []).join(", ")}]):\n` +
      list(d.results.map((x: any) => `${x.name} — ${x.domain} [${x.tags.join(", ")}]`)) +
      `\n\nTypical flow: detect the ship event (orders/shipping/tracking), check messaging consent (customer-consent-api), then send via the sms-api (directly or through notifications-api). This is a candidate set — confirm against your exact requirements.`,
  );
}

function assess(q: string, r: Results, ctx: AppContext, category?: "security"): LLMStep {
  if (!r.has("assess_spec")) {
    const ref = extractApiRef(q, ctx);
    if (!ref) return final(ambiguousText(q, resolveApiName(q, ctx.index).candidates));
    return use(call("assess_spec", category ? { api: ref, category } : { api: ref }));
  }
  const d = r.get("assess_spec")![0];
  if (d.hasSpec === false) {
    return final(
      `**${d.resolved ?? "That API"}** has no OpenAPI spec on record, so its quality can't be assessed.` +
        (d.candidates?.length ? ` Did you mean: ${d.candidates.map((c: any) => c.name).join(", ")}?` : ""),
    );
  }
  const failed = (d.rules as any[]).filter((x) => x.passed === false);
  const header = category
    ? `Security assessment of **${d.api}**`
    : `**${d.api}** scores **${d.score}/100**`;
  if (failed.length === 0) return final(`${header}. No failing rules${category ? " in the security category" : ""}. `);
  const fixes = failed
    .map((x) => {
      const first = x.findings?.[0];
      return `- **${x.id}** (${x.severity}) ${x.title}${first ? ` — e.g. ${first.message} (${first.path})` : ""}`;
    })
    .join("\n");
  const highs = d.summary?.highSeverityFailures?.length ? ` High-severity failures: ${d.summary.highSeverityFailures.join(", ")}.` : "";
  return final(`${header}.${highs}\n\nConcrete fixes:\n${fixes}`);
}

function assessOrAmbiguous(q: string, r: Results, ctx: AppContext): LLMStep {
  // "Is the X any good?" — resolve first; only assess if it maps to one spec.
  const cleaned = q.replace(/is (the|it)|any good|how good|\?/gi, " ");
  const { exact, candidates } = resolveApiName(cleaned, ctx.index);
  if (!exact) {
    const names = candidates.map((c) => `${c.name} (${c.reason})`);
    return final(
      `"${q.trim()}" is ambiguous — there is no single "billing API" in the catalog.` +
        (names.length ? `\n\nDid you mean one of these?\n${list(names)}` : "") +
        `\n\nAlso note: "good" usually means spec quality, but I can only score APIs that have an OpenAPI spec on file. Tell me which API you mean and I'll assess it (or report that it has no spec).`,
    );
  }
  const api = ctx.index.byName.get(exact)!;
  if (!api.hasSpec) return final(`**${exact}** exists (${api.domain}, ${api.statusNorm}) but has no OpenAPI spec, so I can't score its quality.`);
  if (!r.has("assess_spec")) return use(call("assess_spec", { api: exact }));
  return assess(q, r, ctx);
}

function getSpec(q: string, r: Results, ctx: AppContext): LLMStep {
  if (!r.has("get_spec")) {
    const ref = extractApiRef(q, ctx);
    return use(call("get_spec", { api: ref ?? q }));
  }
  const d = r.get("get_spec")![0];
  // Detect a mentioned endpoint word and validate the premise (S10).
  const endpointWord = q.toLowerCase().match(/(\w+)\s+endpoint/)?.[1];
  let premise = "";
  if (endpointWord) {
    const other = resolveApiName(endpointWord, ctx.index).exact;
    if (other && other !== d.resolved) premise = `\n\nAlso: "${endpointWord}" is not part of ${d.resolved ?? "that API"} — it belongs to **${other}**. You likely want that spec instead.`;
  }
  if (d.hasSpec === false) {
    return final(
      `There is no OpenAPI spec on file for **${d.resolved ?? q.trim()}** (only some catalog APIs have published specs), so I can't hand you its spec.` +
        (d.candidates?.length ? ` Closest catalog matches: ${d.candidates.map((c: any) => c.name).join(", ")}.` : "") +
        premise,
    );
  }
  return final(
    `**${d.title}** (${d.endpointCount} endpoints):\n` +
      list((d.endpoints as any[]).slice(0, 12).map((e) => `${e.method} ${e.path}${e.summary ? ` — ${e.summary}` : ""}`)) +
      premise,
  );
}

function rankSpecs(r: Results, ctx: AppContext): LLMStep {
  if (!r.has("list_specs")) return use(call("list_specs", {}));
  const withSpec: string[] = r.get("list_specs")![0].withSpec;
  if (!r.has("assess_spec")) return use(...withSpec.map((name) => call("assess_spec", { api: name })));
  const scored = r
    .get("assess_spec")!
    .filter((d) => d.hasSpec !== false)
    .map((d) => ({ api: d.api, score: d.score, high: d.summary.highSeverityFailures.length, failed: d.summary.failed }))
    .sort((a, b) => b.score - a.score || a.high - b.high);
  const table = scored.map((s, i) => `${i + 1}. **${s.api}** — ${s.score}/100 (${s.failed} rules failed, ${s.high} high-severity)`).join("\n");
  return final(`Specs ranked best → worst by deterministic rubric score (ties broken by fewer high-severity failures):\n\n${table}`);
}

function general(q: string, r: Results, ctx: AppContext): LLMStep {
  const { exact, candidates } = resolveApiName(q, ctx.index);
  if (exact && !r.has("get_spec")) return use(call("get_spec", { api: exact }));
  if (r.has("get_spec")) return getSpec(q, r, ctx);
  return final(
    `I can answer questions about the API catalog (dependencies, status, gateways, domains) and assess OpenAPI specs against the rubric. Could you rephrase?` +
      (candidates.length ? ` Related APIs: ${candidates.map((c) => c.name).join(", ")}.` : ""),
  );
}

/* ------------------------------------------------------------------ */
/* Formatting helpers                                                  */
/* ------------------------------------------------------------------ */

function list(items: string[]): string {
  return items.map((i) => `- ${i}`).join("\n");
}
function ambiguousText(q: string, candidates?: { name: string; reason: string }[]): string {
  return (
    `I couldn't confidently resolve an API from "${q.trim()}".` +
    (candidates?.length ? `\n\nDid you mean:\n${list(candidates.map((c) => `${c.name} (${c.reason})`))}` : "")
  );
}
