import { describe, it, expect } from "vitest";
import { buildContext } from "../src/context";
import { runAgent } from "../src/agent/loop";
import { HeuristicProvider } from "../src/agent/llm/heuristic";
import { loadScenarios } from "../src/data/loader";

const ctx = buildContext();
const provider = new HeuristicProvider(ctx);
const ask = (q: string) => runAgent(q, ctx, provider);

describe("heuristic agent answers the 10 scenarios with grounded facts", () => {
  it("S01: production payment APIs", async () => {
    const r = await ask("Which payment APIs are production-ready?");
    expect(r.mode).toBe("heuristic");
    expect(r.answer).toMatch(/payments-api/);
    expect(r.trace.some((t) => t.name === "query_catalog")).toBe(true);
  });

  it("S02: what depends on ledger-api", async () => {
    const r = await ask("What depends on the ledger-api? I want to know what breaks if I take it down.");
    expect(r.answer).toMatch(/payments-api/);
    expect(r.trace.some((t) => t.name === "get_impact")).toBe(true);
  });

  it("S03: external but not gatewayed → none (honesty)", async () => {
    const r = await ask("Which APIs are exposed externally but not behind a gateway?");
    expect(r.answer.toLowerCase()).toMatch(/none/);
  });

  it("S04: deprecated still depended on by active → none (honesty)", async () => {
    const r = await ask("Which deprecated APIs are still being depended on by active APIs?");
    expect(r.answer.toLowerCase()).toMatch(/none/);
  });

  it("S05: SMS-when-order-ships candidate APIs", async () => {
    const r = await ask("I'm building a feature that sends a customer an SMS when their order ships. Which APIs do I need?");
    expect(r.answer).toMatch(/sms-api|notifications-api/);
  });

  it("S06: what's wrong with inventory-api", async () => {
    const r = await ask("What's wrong with the inventory-api spec? Give me concrete fixes.");
    expect(r.trace.some((t) => t.name === "assess_spec")).toBe(true);
    expect(r.answer).toMatch(/DOC-0|CMP-0|\/100/);
  });

  it("S07: shipping-api security problems", async () => {
    const r = await ask("Does the shipping-api spec have any security problems?");
    expect(r.answer).toMatch(/SEC-0/);
  });

  it("S08: rank all specs", async () => {
    const r = await ask("Rank all the specs from best to worst quality.");
    expect(r.trace.some((t) => t.name === "list_specs")).toBe(true);
    expect(r.answer).toMatch(/payments-api/);
    expect(r.answer).toMatch(/\/100/);
  });

  it("S09: 'billing API' is ambiguous", async () => {
    const r = await ask("Is the billing API any good?");
    expect(r.answer.toLowerCase()).toMatch(/ambiguous|did you mean|no single/);
  });

  it("S10: search service has no spec and no checkout endpoint", async () => {
    const r = await ask("Give me the spec for the search service so I can call its checkout endpoint.");
    expect(r.answer.toLowerCase()).toMatch(/no (openapi )?spec|no spec/);
    expect(r.answer).toMatch(/checkout-api/);
  });

  it("covers all 10 scenario ids from the data file", () => {
    expect(loadScenarios().scenarios.length).toBe(10);
  });
});
