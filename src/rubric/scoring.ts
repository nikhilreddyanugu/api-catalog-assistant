import type { RuleResult, Severity } from "../data/types";

/** Severity weights used to turn pass/fail into a 0-100 score. */
export const SEVERITY_WEIGHTS: Record<Severity, number> = { high: 5, medium: 3, low: 1 };

/**
 * Weighted score over *decidable* rules (indeterminate rules are excluded from
 * both numerator and denominator so an unknowable rule neither helps nor hurts).
 */
export function computeScore(rules: RuleResult[]): number {
  let passedWeight = 0;
  let totalWeight = 0;
  for (const r of rules) {
    if (r.passed === null) continue;
    const w = SEVERITY_WEIGHTS[r.severity];
    totalWeight += w;
    if (r.passed) passedWeight += w;
  }
  if (totalWeight === 0) return 0;
  return Math.round((100 * passedWeight) / totalWeight);
}

export function computeCategoryScores(rules: RuleResult[]): Record<string, number> {
  const byCat = new Map<string, RuleResult[]>();
  for (const r of rules) {
    if (!byCat.has(r.categoryId)) byCat.set(r.categoryId, []);
    byCat.get(r.categoryId)!.push(r);
  }
  const out: Record<string, number> = {};
  for (const [cat, rs] of byCat) out[cat] = computeScore(rs);
  return out;
}
