import type { RubricResult, RuleResult, Severity, RuleFinding } from "../data/types";
import type { Spec } from "./helpers";
import { computeScore, computeCategoryScores } from "./scoring";
import { docOperationsDocumented, docParamsAndPropsDescribed, docExamplesProvided } from "./checks/documentation";
import { secSchemesDefined, secOperationsRequireAuth, secTransportAndExamplesSafe } from "./checks/security";
import { desPathNaming, desPropertyCasing, desUniqueOperationIds } from "./checks/design";
import { cmpErrorResponses, cmpResponsesReferenceSchema, cmpMetadataComplete } from "./checks/completeness";

interface RuleDef {
  id: string;
  title: string;
  category: string;
  categoryId: string;
  severity: Severity;
  check: (spec: Spec) => RuleFinding[];
}

/** The 12 rules from data/rubric.json, each bound to its deterministic check. */
export const RULE_DEFS: RuleDef[] = [
  { id: "DOC-01", title: "Operations are documented", category: "Documentation", categoryId: "documentation", severity: "medium", check: docOperationsDocumented },
  { id: "DOC-02", title: "Parameters and schema properties are described", category: "Documentation", categoryId: "documentation", severity: "low", check: docParamsAndPropsDescribed },
  { id: "DOC-03", title: "Request and response bodies provide examples", category: "Documentation", categoryId: "documentation", severity: "low", check: docExamplesProvided },
  { id: "SEC-01", title: "Security schemes are defined", category: "Security", categoryId: "security", severity: "high", check: secSchemesDefined },
  { id: "SEC-02", title: "Operations require authentication", category: "Security", categoryId: "security", severity: "high", check: secOperationsRequireAuth },
  { id: "SEC-03", title: "Transport and examples are safe", category: "Security", categoryId: "security", severity: "medium", check: secTransportAndExamplesSafe },
  { id: "DES-01", title: "Consistent path naming", category: "Design & Consistency", categoryId: "design", severity: "medium", check: desPathNaming },
  { id: "DES-02", title: "Consistent property casing", category: "Design & Consistency", categoryId: "design", severity: "low", check: desPropertyCasing },
  { id: "DES-03", title: "Operations have unique operationIds", category: "Design & Consistency", categoryId: "design", severity: "medium", check: desUniqueOperationIds },
  { id: "CMP-01", title: "Error responses are declared", category: "Completeness & Reliability", categoryId: "completeness", severity: "medium", check: cmpErrorResponses },
  { id: "CMP-02", title: "Responses reference a schema", category: "Completeness & Reliability", categoryId: "completeness", severity: "high", check: cmpResponsesReferenceSchema },
  { id: "CMP-03", title: "Spec metadata is complete", category: "Completeness & Reliability", categoryId: "completeness", severity: "low", check: cmpMetadataComplete },
];

/**
 * Run the full rubric against a parsed OpenAPI document. Fully deterministic:
 * the same spec always yields the same score. The LLM never touches this.
 */
export function runRubric(api: string, spec: Spec): RubricResult {
  const rules: RuleResult[] = RULE_DEFS.map((def) => {
    const findings = def.check(spec) ?? [];
    return {
      id: def.id,
      category: def.category,
      categoryId: def.categoryId,
      title: def.title,
      severity: def.severity,
      passed: findings.length === 0,
      findings,
    };
  });

  const highSeverityFailures = rules.filter((r) => r.severity === "high" && r.passed === false).map((r) => r.id);

  return {
    api,
    hasSpec: true,
    score: computeScore(rules),
    maxScore: 100,
    categoryScores: computeCategoryScores(rules),
    rules,
    summary: {
      passed: rules.filter((r) => r.passed === true).length,
      failed: rules.filter((r) => r.passed === false).length,
      indeterminate: rules.filter((r) => r.passed === null).length,
      highSeverityFailures,
    },
  };
}

/** Result shape for an API that has no spec file on disk. */
export function noSpecResult(api: string): RubricResult {
  return {
    api,
    hasSpec: false,
    score: 0,
    maxScore: 100,
    categoryScores: {},
    rules: [],
    summary: { passed: 0, failed: 0, indeterminate: 0, highSeverityFailures: [] },
  };
}
