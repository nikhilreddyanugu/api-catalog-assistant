import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Catalog                                                             */
/* ------------------------------------------------------------------ */

/** A raw API record exactly as it appears in data/catalog.json. */
export const RawApiSchema = z.object({
  name: z.string(),
  domain: z.string(),
  status: z.string(),
  tags: z.array(z.string()).default([]),
  endpoints: z.number(),
  onboardedDate: z.string(),
  owner: z.string().nullable().optional(),
  dependencies: z.array(z.string()).default([]),
  protocol: z.string(),
  gateway: z.string().nullable().optional(),
});
export type RawApi = z.infer<typeof RawApiSchema>;

export const CatalogSchema = z.object({ apis: z.array(RawApiSchema) });
export type Catalog = z.infer<typeof CatalogSchema>;

/** Canonical lifecycle states after normalization. */
export type NormalizedStatus = "production" | "beta" | "deprecated" | "development" | "unknown";

/**
 * An API enriched with derived, query-friendly fields. This is what every
 * tool and route reasons over — never the raw record, so casing/null quirks
 * are handled in exactly one place (normalize.ts).
 */
export interface NormalizedApi extends RawApi {
  /** Lowercased, canonicalized status. */
  statusNorm: NormalizedStatus;
  /** production || beta — i.e. something teams actively build against. */
  isActive: boolean;
  /** Tag list contains "external" (case-insensitive). */
  isExternal: boolean;
  /** Gateway is a public edge gateway (kong-prod / apigee-edge). */
  isPublicGateway: boolean;
  /** Gateway is null / "none" — not fronted by any managed gateway. */
  isUngatewayed: boolean;
  /** A matching OpenAPI spec file exists on disk for this API. */
  hasSpec: boolean;
  /** True when the raw status value was outside the documented set / oddly cased. */
  statusWasDirty: boolean;
}

/** A single data-quality issue detected while normalizing/indexing. */
export interface DataQualityIssue {
  api: string;
  kind: "status-casing" | "unknown-status" | "null-owner" | "null-gateway" | "dangling-dependency";
  message: string;
}

/* ------------------------------------------------------------------ */
/* Rubric                                                              */
/* ------------------------------------------------------------------ */

export type Severity = "low" | "medium" | "high";

export interface RubricRule {
  id: string;
  title: string;
  severity: Severity;
  description: string;
  example?: string;
}

export interface RubricCategory {
  id: string;
  name: string;
  rules: RubricRule[];
}

export interface Rubric {
  version: string;
  description: string;
  categories: RubricCategory[];
}

/** A citation points the reader at the underlying evidence for a claim. */
export type Citation =
  | { kind: "api"; name: string }
  | { kind: "spec"; file: string }
  | { kind: "rule"; id: string };

export interface RuleFinding {
  /** JSON-pointer-ish location in the spec, e.g. `paths./stock.get.parameters[0]`. */
  path: string;
  message: string;
}

export interface RuleResult {
  id: string;
  category: string;
  categoryId: string;
  title: string;
  severity: Severity;
  /** null = indeterminate (checker cannot confidently decide for this spec). */
  passed: boolean | null;
  findings: RuleFinding[];
}

export interface RubricResult {
  api: string;
  hasSpec: boolean;
  score: number; // 0-100
  maxScore: 100;
  categoryScores: Record<string, number>;
  rules: RuleResult[];
  summary: {
    passed: number;
    failed: number;
    indeterminate: number;
    highSeverityFailures: string[]; // rule ids
  };
}

/* ------------------------------------------------------------------ */
/* Agent                                                               */
/* ------------------------------------------------------------------ */

export interface ToolCallRecord {
  name: string;
  input: unknown;
  output: unknown;
}

export interface AgentResult {
  question: string;
  answer: string;
  citations: Citation[];
  trace: ToolCallRecord[];
  /** "llm:<provider>" when a real model answered, "heuristic" for the keyless router. */
  mode: string;
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

export interface Scenario {
  id: string;
  type: "qa" | "assess" | "ambiguous";
  prompt: string;
}

export interface ScenariosFile {
  version: string;
  description: string;
  types: Record<string, string>;
  scenarios: Scenario[];
}
