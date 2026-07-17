import { describe, it, expect } from "vitest";
import { buildIndex } from "../src/data/normalize";
import { DependencyGraph } from "../src/data/graph";
import { loadCatalog } from "../src/data/loader";

const index = buildIndex(loadCatalog());
const graph = new DependencyGraph(index);

describe("DependencyGraph impact (reverse deps)", () => {
  it("finds the direct dependents of ledger-api", () => {
    const { directDependents } = graph.getDependents("ledger-api");
    // Verified from catalog.json.
    for (const dep of [
      "payments-api",
      "payouts-api",
      "refunds-api",
      "invoicing-api",
      "loyalty-rewards-api",
      "points-api",
      "gift-cards-api",
    ]) {
      expect(directDependents).toContain(dep);
    }
  });

  it("includes transitive dependents beyond the direct set", () => {
    const { directDependents, transitiveDependents } = graph.getDependents("ledger-api");
    expect(transitiveDependents.length).toBeGreaterThanOrEqual(directDependents.length);
    // subscriptions-api depends on invoicing-api which depends on ledger-api.
    expect(transitiveDependents).toContain("subscriptions-api");
  });

  it("does not list a node as its own dependent (cycle-safe)", () => {
    const { transitiveDependents } = graph.getDependents("ledger-api");
    expect(transitiveDependents).not.toContain("ledger-api");
  });
});

describe("DependencyGraph forward deps", () => {
  it("returns declared dependencies for payments-api", () => {
    const { directDependencies } = graph.getDependencies("payments-api");
    expect(directDependencies.sort()).toEqual(
      ["fraud-detection-api", "identity-api", "ledger-api"].sort(),
    );
  });

  it("returns empty for a leaf like ledger-api", () => {
    expect(graph.getDependencies("ledger-api").directDependencies).toEqual([]);
  });
});

describe("S04 ground truth: no active API depends on a deprecated one", () => {
  it("reviews/referrals/geocoding have no active dependents", () => {
    for (const dep of ["reviews-api", "referrals-api", "geocoding-api"]) {
      expect(graph.getDependents(dep).activeDependents).toEqual([]);
    }
  });
});
