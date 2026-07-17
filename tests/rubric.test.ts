import { describe, it, expect } from "vitest";
import { runRubric } from "../src/rubric";
import { loadSpec } from "../src/data/loader";
import type { Spec } from "../src/rubric/helpers";

/** Helper: run the rubric on an inline spec and return a rule by id. */
function rule(spec: Spec, id: string) {
  return runRubric("inline", spec).rules.find((r) => r.id === id)!;
}

const bearer = {
  components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } } },
};

describe("individual rule checks (pass + fail)", () => {
  it("DOC-01 fails when an operation lacks summary/description", () => {
    const bad: Spec = { paths: { "/x": { get: { operationId: "getX" } } } };
    const good: Spec = { paths: { "/x": { get: { operationId: "getX", summary: "Get X", description: "Gets an X." } } } };
    expect(rule(bad, "DOC-01").passed).toBe(false);
    expect(rule(good, "DOC-01").passed).toBe(true);
  });

  it("SEC-01 fails when no security schemes are declared", () => {
    expect(rule({ paths: {} }, "SEC-01").passed).toBe(false);
    expect(rule({ ...bearer, paths: {} }, "SEC-01").passed).toBe(true);
  });

  it("SEC-02 respects GLOBAL security (no false positive)", () => {
    const global: Spec = { ...bearer, security: [{ bearerAuth: [] }], paths: { "/x": { get: { operationId: "g" } } } };
    const none: Spec = { ...bearer, paths: { "/x": { get: { operationId: "g" } } } };
    expect(rule(global, "SEC-02").passed).toBe(true); // covered globally
    expect(rule(none, "SEC-02").passed).toBe(false);
  });

  it("SEC-03 flags http:// servers", () => {
    expect(rule({ servers: [{ url: "http://api.example.com" }], paths: {} }, "SEC-03").passed).toBe(false);
    expect(rule({ servers: [{ url: "https://api.example.com" }], paths: {} }, "SEC-03").passed).toBe(true);
  });

  it("DES-02 flags mixed casing but ignores enum values", () => {
    const mixed: Spec = { components: { schemas: { A: { properties: { templateId: {}, template_id: {} } } } } };
    const enumsOnly: Spec = {
      components: { schemas: { A: { properties: { status: { enum: ["in_transit", "delivered"] } } } } },
    };
    expect(rule(mixed, "DES-02").passed).toBe(false);
    expect(rule(enumsOnly, "DES-02").passed).toBe(true); // in_transit is a value, not a prop name
  });

  it("DES-03 flags duplicate operationIds", () => {
    const dup: Spec = { paths: { "/a": { get: { operationId: "same" } }, "/b": { get: { operationId: "same" } } } };
    expect(rule(dup, "DES-03").passed).toBe(false);
  });

  it("CMP-02 flags an untyped object placeholder but accepts $ref", () => {
    const untyped: Spec = {
      paths: { "/x": { get: { responses: { "200": { content: { "application/json": { schema: { type: "object" } } } } } } } },
    };
    const refd: Spec = {
      paths: { "/x": { get: { responses: { "200": { content: { "application/json": { schema: { $ref: "#/c/S" } } } } } } } },
    };
    expect(rule(untyped, "CMP-02").passed).toBe(false);
    expect(rule(refd, "CMP-02").passed).toBe(true);
  });

  it("CMP-03 fails when contact is missing", () => {
    const noContact: Spec = { info: { title: "T", version: "1" }, servers: [{ url: "https://x" }], paths: {} };
    expect(rule(noContact, "CMP-03").passed).toBe(false);
  });
});

describe("golden tests against the real specs", () => {
  it("shipping-api has the three security failures (S07)", () => {
    const res = runRubric("shipping-api", loadSpec("shipping-api") as Spec);
    const by = (id: string) => res.rules.find((r) => r.id === id)!;
    expect(by("SEC-01").passed).toBe(false); // no securitySchemes
    expect(by("SEC-02").passed).toBe(false); // no security anywhere
    expect(by("SEC-03").passed).toBe(false); // http:// server
    expect(res.summary.highSeverityFailures).toContain("SEC-01");
  });

  it("inventory-api fails documentation rules (S06)", () => {
    const res = runRubric("inventory-api", loadSpec("inventory-api") as Spec);
    const by = (id: string) => res.rules.find((r) => r.id === id)!;
    expect(by("DOC-01").passed).toBe(false); // summaries but no descriptions
    expect(by("DOC-02").passed).toBe(false); // undescribed params/props
    expect(by("CMP-03").passed).toBe(false); // no contact
    expect(by("SEC-01").passed).toBe(true); // it does define bearerAuth
    expect(res.score).toBeGreaterThan(0);
    expect(res.score).toBeLessThan(100);
  });

  it("notifications-api fails design rules (duplicate operationId, mixed casing, verb paths)", () => {
    const res = runRubric("notifications-api", loadSpec("notifications-api") as Spec);
    const by = (id: string) => res.rules.find((r) => r.id === id)!;
    expect(by("DES-01").passed).toBe(false); // /sendNotification, /notification_templates
    expect(by("DES-02").passed).toBe(false); // template_id vs templateId
    expect(by("DES-03").passed).toBe(false); // duplicate listTemplates operationId
  });

  it("fraud-detection-api is NOT flagged by SEC-02 if it uses global security", () => {
    const spec = loadSpec("fraud-detection-api") as Spec;
    const res = runRubric("fraud-detection-api", spec);
    const sec02 = res.rules.find((r) => r.id === "SEC-02")!;
    // Whatever the outcome, it must be consistent with the spec's declared security,
    // never a per-operation false positive when root security is present.
    if (Array.isArray(spec.security) && spec.security.length > 0) {
      expect(sec02.passed).toBe(true);
    }
  });
});
