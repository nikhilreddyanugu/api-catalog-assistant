import type { RuleFinding } from "../../data/types";
import {
  type Spec,
  walkOperations,
  effectiveParams,
  collectProperties,
  isNonEmptyString,
  is2xx,
} from "../helpers";

/** DOC-01 (medium): every operation defines a non-empty summary AND description. */
export function docOperationsDocumented(spec: Spec): RuleFinding[] {
  const findings: RuleFinding[] = [];
  for (const { path, method, op } of walkOperations(spec)) {
    const missing: string[] = [];
    if (!isNonEmptyString(op.summary)) missing.push("summary");
    if (!isNonEmptyString(op.description)) missing.push("description");
    if (missing.length) {
      findings.push({
        path: `paths.${path}.${method}`,
        message: `Operation is missing ${missing.join(" and ")}.`,
      });
    }
  }
  return findings;
}

/** DOC-02 (low): every parameter and every (inline) schema property has a description. */
export function docParamsAndPropsDescribed(spec: Spec): RuleFinding[] {
  const findings: RuleFinding[] = [];
  for (const opRef of walkOperations(spec)) {
    effectiveParams(spec, opRef).forEach((p, i) => {
      if (!isNonEmptyString(p.description)) {
        findings.push({
          path: `paths.${opRef.path}.${opRef.method}.parameters[${i}]`,
          message: `Parameter "${p.name ?? "?"}" has no description.`,
        });
      }
    });
  }
  for (const { name, schema } of collectProperties(spec)) {
    // A property that is purely a $ref inherits meaning from its target schema
    // (which is checked on its own) — don't require a redundant description.
    if (schema && typeof schema.$ref === "string") continue;
    if (!isNonEmptyString(schema?.description)) {
      findings.push({ path: `components.schemas.*.${name}`, message: `Property "${name}" has no description.` });
    }
  }
  return findings;
}

/** DOC-03 (low): request bodies and 2xx responses include at least one example. */
export function docExamplesProvided(spec: Spec): RuleFinding[] {
  const findings: RuleFinding[] = [];
  const hasExample = (mediaObj: Spec | undefined): boolean =>
    !!mediaObj &&
    (mediaObj.example !== undefined ||
      (mediaObj.examples && Object.keys(mediaObj.examples).length > 0) ||
      mediaObj.schema?.example !== undefined);

  for (const { path, method, op } of walkOperations(spec)) {
    const rbContent = op.requestBody?.content;
    if (rbContent && typeof rbContent === "object") {
      const anyExample = Object.values<Spec>(rbContent).some(hasExample);
      if (!anyExample) {
        findings.push({ path: `paths.${path}.${method}.requestBody`, message: "Request body has no example." });
      }
    }
    for (const [code, resp] of Object.entries<Spec>(op.responses ?? {})) {
      if (!is2xx(code)) continue;
      const content = resp?.content;
      if (content && typeof content === "object") {
        const anyExample = Object.values<Spec>(content).some(hasExample);
        if (!anyExample) {
          findings.push({
            path: `paths.${path}.${method}.responses.${code}`,
            message: `2xx response ${code} has no example.`,
          });
        }
      }
    }
  }
  return findings;
}
