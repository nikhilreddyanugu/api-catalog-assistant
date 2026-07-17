import type { RuleFinding } from "../../data/types";
import { type Spec, walkOperations, deref, is2xx, is4xx, is5xx, MUTATING_METHODS } from "../helpers";

/**
 * CMP-01 (medium): every operation declares at least one 4xx; mutating
 * operations (POST/PUT/PATCH/DELETE) also declare a server (5xx) error.
 */
export function cmpErrorResponses(spec: Spec): RuleFinding[] {
  const findings: RuleFinding[] = [];
  for (const { path, method, op } of walkOperations(spec)) {
    const codes = Object.keys(op.responses ?? {});
    const loc = `paths.${path}.${method}`;
    if (!codes.some(is4xx)) {
      findings.push({ path: loc, message: "Operation declares no 4xx (client error) response." });
    }
    if (MUTATING_METHODS.has(method) && !codes.some(is5xx)) {
      findings.push({ path: loc, message: `Mutating ${method.toUpperCase()} declares no 5xx (server error) response.` });
    }
  }
  return findings;
}

/**
 * CMP-02 (high): every 2xx response with a body references a schema; no empty
 * content and no untyped `{ type: object }` placeholder.
 */
export function cmpResponsesReferenceSchema(spec: Spec): RuleFinding[] {
  const findings: RuleFinding[] = [];
  for (const { path, method, op } of walkOperations(spec)) {
    for (const [code, resp] of Object.entries<Spec>(op.responses ?? {})) {
      if (!is2xx(code)) continue;
      const content = resp?.content;
      if (!content || typeof content !== "object" || Object.keys(content).length === 0) continue; // e.g. 204
      for (const [mediaType, mediaObj] of Object.entries<Spec>(content)) {
        const loc = `paths.${path}.${method}.responses.${code}.${mediaType}`;
        const schema = mediaObj?.schema;
        if (!schema) {
          findings.push({ path: loc, message: "2xx response has content but no schema." });
          continue;
        }
        if (typeof schema.$ref === "string") continue; // referenced schema — fine
        const resolved = deref(spec, schema) ?? schema;
        const isUntypedObject =
          resolved.type === "object" &&
          !resolved.properties &&
          !resolved.additionalProperties &&
          !resolved.allOf &&
          !resolved.oneOf &&
          !resolved.anyOf;
        const isTyped =
          resolved.type === "array" ||
          resolved.type === "string" ||
          resolved.type === "integer" ||
          resolved.type === "number" ||
          resolved.type === "boolean" ||
          !!resolved.properties ||
          !!resolved.allOf ||
          !!resolved.oneOf ||
          !!resolved.anyOf;
        if (isUntypedObject || !isTyped) {
          findings.push({ path: loc, message: "2xx response uses an untyped `object` placeholder (no schema)." });
        }
      }
    }
  }
  return findings;
}

/** CMP-03 (low): info.version, info.title, info.contact, and ≥1 servers[] are present. */
export function cmpMetadataComplete(spec: Spec): RuleFinding[] {
  const findings: RuleFinding[] = [];
  const info = spec?.info ?? {};
  if (!info.title) findings.push({ path: "info.title", message: "Missing info.title." });
  if (!info.version) findings.push({ path: "info.version", message: "Missing info.version." });
  if (!info.contact) findings.push({ path: "info.contact", message: "Missing info.contact." });
  if (!Array.isArray(spec?.servers) || spec.servers.length === 0) {
    findings.push({ path: "servers", message: "No servers[] entry." });
  }
  return findings;
}
