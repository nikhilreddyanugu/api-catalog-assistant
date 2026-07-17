import type { CatalogIndex } from "../data/normalize";

export interface ResolveResult {
  /** The confidently-resolved catalog API name, or null if ambiguous/unknown. */
  exact: string | null;
  /** Ranked alternative candidates with a short reason (for disambiguation). */
  candidates: { name: string; reason: string }[];
}

const NOISE = new Set(["api", "apis", "service", "services", "the", "a", "an", "spec", "for"]);

function tokens(q: string): string[] {
  return q
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((t) => t && !NOISE.has(t));
}

/**
 * Resolve a free-text API reference to a catalog name. This is the ambiguity
 * backbone: it returns an exact match only when confident, otherwise a ranked
 * candidate list so the assistant can ask rather than guess (S09/S10).
 */
export function resolveApiName(query: string, index: CatalogIndex): ResolveResult {
  const q = query.trim().toLowerCase();

  // 1. Exact name, or name + "-api".
  if (index.byName.has(q)) return { exact: q, candidates: [] };
  if (index.lowerNameIndex.has(q)) return { exact: index.lowerNameIndex.get(q)!, candidates: [] };
  const withApi = q.endsWith("-api") ? q : `${q}-api`;
  if (index.lowerNameIndex.has(withApi)) return { exact: index.lowerNameIndex.get(withApi)!, candidates: [] };

  const qt = tokens(query);
  const scored: { name: string; reason: string; score: number }[] = [];

  for (const api of index.apis) {
    const nameTokens = tokens(api.name);
    const tagTokens = api.tags.map((t) => t.toLowerCase());
    let score = 0;
    const reasons: string[] = [];

    for (const t of qt) {
      if (nameTokens.includes(t)) {
        score += 3;
        reasons.push(`name matches "${t}"`);
      } else if (api.name.toLowerCase().includes(t)) {
        score += 2;
        reasons.push(`name contains "${t}"`);
      }
      if (tagTokens.includes(t)) {
        score += 2;
        reasons.push(`tagged "${t}"`);
      }
      if (api.domain.toLowerCase() === t) {
        score += 2;
        reasons.push(`domain ${api.domain}`);
      }
      if (api.owner && api.owner.toLowerCase().includes(t)) {
        score += 1;
        reasons.push(`owned by ${api.owner}`);
      }
    }
    if (score > 0) scored.push({ name: api.name, reason: reasons[0] ?? "partial match", score });
  }

  scored.sort((a, b) => b.score - a.score);

  // Confident single winner: a clear name-token match with no close rival.
  const top = scored[0];
  const second = scored[1];
  if (top && top.score >= 3 && (!second || top.score - second.score >= 2)) {
    return { exact: top.name, candidates: scored.slice(1, 5).map(({ name, reason }) => ({ name, reason })) };
  }

  return { exact: null, candidates: scored.slice(0, 5).map(({ name, reason }) => ({ name, reason })) };
}
