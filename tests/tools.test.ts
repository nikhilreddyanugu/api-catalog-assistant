import { describe, it, expect } from "vitest";
import { buildContext } from "../src/context";
import { runTool, toolSchemas } from "../src/tools";
import { resolveApiName } from "../src/tools/resolve";

const ctx = buildContext();

describe("query_catalog", () => {
  it("S01: production payment-domain APIs excludes beta refunds-api", async () => {
    const { data } = await runTool("query_catalog", { domain: "Payments", status: "production" }, ctx);
    const names = (data as any).results.map((r: any) => r.name);
    expect(names).toContain("payments-api");
    expect(names).toContain("ledger-api");
    expect(names).not.toContain("refunds-api"); // beta
  });

  it("S03: external APIs that are not behind a public gateway", async () => {
    const { data } = await runTool("query_catalog", { external: true, publicGateway: false }, ctx);
    // Ground truth: every external-tagged API sits behind kong-prod/apigee-edge => none.
    expect((data as any).count).toBe(0);
  });

  it("normalizes dirty status casing in filters (sessions-api is production)", async () => {
    const { data } = await runTool("query_catalog", { domain: "Identity", status: "production" }, ctx);
    const names = (data as any).results.map((r: any) => r.name);
    expect(names).toContain("sessions-api"); // raw status was "Production"
  });
});

describe("get_impact", () => {
  it("S02: resolves ledger-api and lists dependents", async () => {
    const { data } = await runTool("get_impact", { api: "ledger" }, ctx);
    expect((data as any).resolved).toBe("ledger-api");
    expect((data as any).directDependents).toContain("payments-api");
  });
});

describe("get_spec ambiguity handling", () => {
  it("S10: search-api has no spec, returns hasSpec:false", async () => {
    const { data } = await runTool("get_spec", { api: "search service" }, ctx);
    expect((data as any).resolved).toBe("search-api");
    expect((data as any).hasSpec).toBe(false);
  });

  it("returns real endpoints for a spec'd API", async () => {
    const { data } = await runTool("get_spec", { api: "shipping-api" }, ctx);
    expect((data as any).hasSpec).toBe(true);
    expect((data as any).endpointCount).toBeGreaterThan(0);
  });
});

describe("resolveApiName", () => {
  it("S09: 'billing' does not resolve to one API, offers billing-tagged candidates", () => {
    const { exact, candidates } = resolveApiName("billing", ctx.index);
    const names = candidates.map((c) => c.name);
    // There is no billing-api; invoicing/subscriptions/dunning carry the billing tag.
    expect(exact === null || names.length > 0).toBe(true);
    expect(names.some((n) => ["invoicing-api", "subscriptions-api", "dunning-api"].includes(n))).toBe(true);
  });
});

describe("assess_spec", () => {
  it("S07: security-only assessment of shipping-api flags SEC failures", async () => {
    const { data } = await runTool("assess_spec", { api: "shipping-api", category: "security" }, ctx);
    const failed = (data as any).rules.filter((r: any) => r.passed === false).map((r: any) => r.id);
    expect(failed).toContain("SEC-01");
    expect(failed).toContain("SEC-02");
  });

  it("no-spec API returns hasSpec:false", async () => {
    const { data } = await runTool("assess_spec", { api: "search-api" }, ctx);
    expect((data as any).hasSpec).toBe(false);
  });
});

describe("tool schemas", () => {
  it("produces a JSON schema per tool for the LLM", () => {
    const schemas = toolSchemas();
    expect(schemas.length).toBe(6);
    for (const s of schemas) {
      expect(s.name).toBeTruthy();
      expect(s.parameters).toHaveProperty("type", "object");
    }
  });
});
