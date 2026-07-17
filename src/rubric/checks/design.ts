import type { RuleFinding } from "../../data/types";
import { type Spec, walkOperations, collectSchemaPropertyNames } from "../helpers";

/**
 * DES-01 (medium): consistent path naming — lowercase, hyphenated segments,
 * no snake_case, no camelCase/verbs, no trailing slashes.
 *
 * We flag static (non-`{param}`) segments that contain uppercase (camelCase /
 * verbs like `sendNotification`) or underscores (snake_case like
 * `notification_templates`), and any trailing slash. This deliberately does not
 * try to detect lowercase verbs (e.g. `/search`) to avoid false positives on
 * legitimate nouns such as `addresses`.
 */
export function desPathNaming(spec: Spec): RuleFinding[] {
  const findings: RuleFinding[] = [];
  for (const path of Object.keys(spec?.paths ?? {})) {
    if (path.length > 1 && path.endsWith("/")) {
      findings.push({ path: `paths.${path}`, message: "Path has a trailing slash." });
    }
    for (const seg of path.split("/")) {
      if (!seg || (seg.startsWith("{") && seg.endsWith("}"))) continue;
      if (/[A-Z]/.test(seg)) {
        findings.push({ path: `paths.${path}`, message: `Segment "${seg}" is not lowercase (camelCase/verb).` });
      } else if (seg.includes("_")) {
        findings.push({ path: `paths.${path}`, message: `Segment "${seg}" uses snake_case; prefer hyphens.` });
      }
    }
  }
  return findings;
}

/**
 * DES-02 (low): consistent property casing. We look only at `properties` keys
 * (never enum values like `in_transit`). If both snake_case and camelCase names
 * coexist, the convention is inconsistent.
 */
export function desPropertyCasing(spec: Spec): RuleFinding[] {
  const names = collectSchemaPropertyNames(spec);
  const snake = names.filter((n) => n.includes("_"));
  const camel = names.filter((n) => /[a-z][A-Z]/.test(n));
  if (snake.length > 0 && camel.length > 0) {
    return [
      {
        path: "components.schemas",
        message: `Mixed property casing: snake_case (${snake.slice(0, 3).join(", ")}) and camelCase (${camel
          .slice(0, 3)
          .join(", ")}) coexist.`,
      },
    ];
  }
  return [];
}

/** DES-03 (medium): every operation has an operationId, and all are unique. */
export function desUniqueOperationIds(spec: Spec): RuleFinding[] {
  const findings: RuleFinding[] = [];
  const seen = new Map<string, string>();
  for (const { path, method, op } of walkOperations(spec)) {
    const loc = `paths.${path}.${method}`;
    const id = op.operationId;
    if (typeof id !== "string" || id.trim() === "") {
      findings.push({ path: loc, message: "Operation has no operationId." });
      continue;
    }
    if (seen.has(id)) {
      findings.push({ path: loc, message: `Duplicate operationId "${id}" (also at ${seen.get(id)}).` });
    } else {
      seen.set(id, loc);
    }
  }
  return findings;
}
