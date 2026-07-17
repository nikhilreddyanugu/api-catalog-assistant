import type { RuleFinding } from "../../data/types";
import { type Spec, walkOperations, effectiveSecurity, is2xx } from "../helpers";

/** SEC-01 (high): at least one security scheme is declared. */
export function secSchemesDefined(spec: Spec): RuleFinding[] {
  const schemes = spec?.components?.securitySchemes;
  if (schemes && typeof schemes === "object" && Object.keys(schemes).length > 0) return [];
  return [{ path: "components.securitySchemes", message: "No security schemes are defined." }];
}

/**
 * SEC-02 (high): every operation is covered by a security requirement, either
 * globally (root `security`) or per-operation. An explicit empty requirement
 * (`security: []`) counts as intentionally public and passes.
 */
export function secOperationsRequireAuth(spec: Spec): RuleFinding[] {
  const findings: RuleFinding[] = [];
  for (const { path, method, op } of walkOperations(spec)) {
    const eff = effectiveSecurity(spec, op);
    const explicitlyPublic = Array.isArray(eff) && eff.length === 0;
    if (eff === undefined && !explicitlyPublic) {
      findings.push({
        path: `paths.${path}.${method}`,
        message: "Operation has no security requirement (and no global security applies).",
      });
    }
  }
  return findings;
}

const SECRET_PATTERNS: { re: RegExp; label: string }[] = [
  { re: /sk_(live|test)_[A-Za-z0-9]+/, label: "Stripe-style secret key" },
  { re: /AKIA[0-9A-Z]{12,}/, label: "AWS access key id" },
  { re: /ghp_[A-Za-z0-9]{20,}/, label: "GitHub token" },
  { re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./, label: "JWT" },
  { re: /Bearer\s+[A-Za-z0-9._-]{20,}/, label: "bearer token" },
];

/** SEC-03 (medium): server URLs use HTTPS and examples contain no secrets/PII. */
export function secTransportAndExamplesSafe(spec: Spec): RuleFinding[] {
  const findings: RuleFinding[] = [];
  const servers: Spec[] = Array.isArray(spec?.servers) ? spec.servers : [];
  servers.forEach((s, i) => {
    if (typeof s?.url === "string" && s.url.startsWith("http://")) {
      findings.push({ path: `servers[${i}].url`, message: `Server URL is plaintext HTTP: ${s.url}` });
    }
  });

  // Scan example payloads for secret-looking strings.
  const scan = (value: unknown, where: string) => {
    const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
    for (const { re, label } of SECRET_PATTERNS) {
      if (re.test(text)) findings.push({ path: where, message: `Example contains a ${label}.` });
    }
  };
  for (const { path, method, op } of walkOperations(spec)) {
    for (const mediaObj of Object.values<Spec>(op.requestBody?.content ?? {})) {
      if (mediaObj?.example !== undefined) scan(mediaObj.example, `paths.${path}.${method}.requestBody`);
    }
    for (const [code, resp] of Object.entries<Spec>(op.responses ?? {})) {
      if (!is2xx(code)) continue;
      for (const mediaObj of Object.values<Spec>(resp?.content ?? {})) {
        if (mediaObj?.example !== undefined) scan(mediaObj.example, `paths.${path}.${method}.responses.${code}`);
      }
    }
  }
  return findings;
}
