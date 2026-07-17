import { describe, it, expect } from "vitest";
import {
  normalizeStatus,
  isPublicGateway,
  isUngatewayed,
  isExternalApi,
  normalizeApi,
  buildIndex,
} from "../src/data/normalize";
import { loadCatalog } from "../src/data/loader";
import type { RawApi } from "../src/data/types";

describe("normalizeStatus", () => {
  it("lowercases dirty casing like sessions-api's 'Production'", () => {
    expect(normalizeStatus("Production")).toBe("production");
    expect(normalizeStatus("production")).toBe("production");
  });
  it("maps documented statuses through unchanged", () => {
    expect(normalizeStatus("beta")).toBe("beta");
    expect(normalizeStatus("deprecated")).toBe("deprecated");
    expect(normalizeStatus("development")).toBe("development");
  });
  it("flags anything outside the documented set as unknown", () => {
    expect(normalizeStatus("retired")).toBe("unknown");
  });
});

describe("gateway helpers", () => {
  it("treats kong-prod / apigee-edge as public edge", () => {
    expect(isPublicGateway("kong-prod")).toBe(true);
    expect(isPublicGateway("apigee-edge")).toBe(true);
  });
  it("treats internal-mesh / legacy-esb as not-public", () => {
    expect(isPublicGateway("internal-mesh")).toBe(false);
    expect(isPublicGateway("legacy-esb")).toBe(false);
  });
  it("treats null gateway as ungatewayed and not-public", () => {
    expect(isPublicGateway(null)).toBe(false);
    expect(isUngatewayed(null)).toBe(true);
    expect(isUngatewayed("kong-prod")).toBe(false);
  });
});

describe("isExternalApi", () => {
  it("detects the external tag case-insensitively", () => {
    expect(isExternalApi(["payments", "external"])).toBe(true);
    expect(isExternalApi(["payments", "core"])).toBe(false);
  });
});

describe("normalizeApi derived fields", () => {
  const raw: RawApi = {
    name: "sessions-api",
    domain: "Identity",
    status: "Production",
    tags: ["identity", "sessions"],
    endpoints: 5,
    onboardedDate: "2021-02-18",
    owner: "team-identity",
    dependencies: ["identity-api"],
    protocol: "REST",
    gateway: "kong-prod",
  };
  it("normalizes status and flags that it was dirty", () => {
    const n = normalizeApi(raw);
    expect(n.statusNorm).toBe("production");
    expect(n.statusWasDirty).toBe(true);
    expect(n.isActive).toBe(true);
  });
});

describe("buildIndex over the real catalog", () => {
  const index = buildIndex(loadCatalog());

  it("indexes all 60 APIs", () => {
    expect(index.apis.length).toBe(60);
    expect(index.byName.get("payments-api")).toBeDefined();
  });

  it("surfaces sessions-api's status casing as a data-quality issue", () => {
    const issue = index.issues.find(
      (i) => i.api === "sessions-api" && i.kind === "status-casing",
    );
    expect(issue).toBeDefined();
    // and it is still correctly treated as production after normalization
    expect(index.byName.get("sessions-api")!.statusNorm).toBe("production");
  });

  it("flags null owners (addresses-api, referrals-api)", () => {
    const nullOwners = index.issues.filter((i) => i.kind === "null-owner").map((i) => i.api);
    expect(nullOwners).toContain("addresses-api");
    expect(nullOwners).toContain("referrals-api");
  });

  it("flags null gateways (fleet-api, analytics-events-api)", () => {
    const nullGw = index.issues.filter((i) => i.kind === "null-gateway").map((i) => i.api);
    expect(nullGw).toContain("fleet-api");
    expect(nullGw).toContain("analytics-events-api");
  });

  it("finds no dangling dependency edges in the shipped catalog", () => {
    expect(index.issues.filter((i) => i.kind === "dangling-dependency")).toHaveLength(0);
  });
});
