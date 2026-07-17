/* Utilities shared by the rubric checks. OpenAPI documents are dynamic, so we
   treat the parsed spec loosely and access fields defensively. */

export type Spec = Record<string, any>;

export const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "options", "head", "trace"];
export const MUTATING_METHODS = new Set(["post", "put", "patch", "delete"]);

export interface OperationRef {
  path: string;
  method: string;
  op: Spec;
  /** Parameters declared at the path-item level (shared by all methods). */
  pathLevelParams: Spec[];
}

/** Yield every operation in the spec with its location. */
export function walkOperations(spec: Spec): OperationRef[] {
  const out: OperationRef[] = [];
  const paths = spec?.paths ?? {};
  for (const [path, pathItem] of Object.entries<Spec>(paths)) {
    if (!pathItem || typeof pathItem !== "object") continue;
    const pathLevelParams: Spec[] = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];
    for (const method of HTTP_METHODS) {
      const op = pathItem[method];
      if (op && typeof op === "object") out.push({ path, method, op, pathLevelParams });
    }
  }
  return out;
}

/** Resolve a local `#/...` JSON reference; returns undefined for external refs. */
export function resolveRef(spec: Spec, ref: string): Spec | undefined {
  if (typeof ref !== "string" || !ref.startsWith("#/")) return undefined;
  const parts = ref.slice(2).split("/");
  let node: any = spec;
  for (const p of parts) {
    node = node?.[p.replace(/~1/g, "/").replace(/~0/g, "~")];
    if (node === undefined) return undefined;
  }
  return node;
}

/** Follow a single level of `$ref` if present (cycle-guarded by the caller). */
export function deref(spec: Spec, node: Spec | undefined, seen = new Set<string>()): Spec | undefined {
  let cur = node;
  while (cur && typeof cur === "object" && typeof cur.$ref === "string") {
    if (seen.has(cur.$ref)) return undefined; // circular
    seen.add(cur.$ref);
    cur = resolveRef(spec, cur.$ref);
  }
  return cur;
}

export function isNonEmptyString(v: unknown): boolean {
  return typeof v === "string" && v.trim().length > 0;
}

/** All effective parameters for an operation (path-level + operation-level, refs resolved). */
export function effectiveParams(spec: Spec, opRef: OperationRef): Spec[] {
  const raw = [...opRef.pathLevelParams, ...(Array.isArray(opRef.op.parameters) ? opRef.op.parameters : [])];
  return raw.map((p) => deref(spec, p) ?? p).filter(Boolean);
}

/**
 * Effective security for an operation: operation-level overrides root-level.
 * Returns:
 *   - `undefined` when neither is declared (uncovered)
 *   - `[]` when explicitly public (empty security requirement)
 *   - a non-empty array when auth is required.
 */
export function effectiveSecurity(spec: Spec, op: Spec): any[] | undefined {
  if (Array.isArray(op.security)) return op.security;
  if (Array.isArray(spec.security)) return spec.security;
  return undefined;
}

/** Collect `properties` blocks from every schema under components.schemas (recursively). */
export function collectSchemaPropertyNames(spec: Spec): string[] {
  const names: string[] = [];
  const seen = new Set<any>();
  const visit = (node: any) => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (node.properties && typeof node.properties === "object") {
      for (const key of Object.keys(node.properties)) {
        names.push(key);
        visit(node.properties[key]);
      }
    }
    for (const comb of ["allOf", "anyOf", "oneOf"]) {
      if (Array.isArray(node[comb])) node[comb].forEach(visit);
    }
    if (node.items) visit(node.items);
  };
  const schemas = spec?.components?.schemas ?? {};
  for (const schema of Object.values(schemas)) visit(schema);
  return names;
}

/** Collect { name, schema } for every property, so DOC-02 can check descriptions. */
export function collectProperties(spec: Spec): { name: string; schema: Spec }[] {
  const out: { name: string; schema: Spec }[] = [];
  const seen = new Set<any>();
  const visit = (node: any) => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (node.properties && typeof node.properties === "object") {
      for (const [name, schema] of Object.entries<Spec>(node.properties)) {
        out.push({ name, schema });
        visit(schema);
      }
    }
    for (const comb of ["allOf", "anyOf", "oneOf"]) {
      if (Array.isArray(node[comb])) node[comb].forEach(visit);
    }
    if (node.items) visit(node.items);
  };
  const schemas = spec?.components?.schemas ?? {};
  for (const schema of Object.values(schemas)) visit(schema);
  return out;
}

export function is2xx(code: string): boolean {
  return /^2\d\d$/.test(code);
}
export function is4xx(code: string): boolean {
  return /^4\d\d$/.test(code);
}
export function is5xx(code: string): boolean {
  return /^5\d\d$/.test(code);
}
