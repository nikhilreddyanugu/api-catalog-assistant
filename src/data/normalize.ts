import type {
  Catalog,
  DataQualityIssue,
  NormalizedApi,
  NormalizedStatus,
  RawApi,
} from "./types";
import { hasSpecFile } from "./loader";

const KNOWN_STATUSES: NormalizedStatus[] = [
  "production",
  "beta",
  "deprecated",
  "development",
];

/** Public edge gateways that actually expose an API to external callers. */
const PUBLIC_GATEWAYS = new Set(["kong-prod", "apigee-edge"]);
/** Values that mean "no managed gateway at all". */
const NO_GATEWAY = new Set(["", "none", "null"]);

/**
 * Canonicalize a raw status string. Handles the deliberate dirty data such as
 * sessions-api's `"Production"` (capital P). Returns `"unknown"` for anything
 * outside the documented set so callers can flag rather than silently drop it.
 */
export function normalizeStatus(raw: string): NormalizedStatus {
  const s = raw.trim().toLowerCase();
  return (KNOWN_STATUSES as string[]).includes(s) ? (s as NormalizedStatus) : "unknown";
}

export function isPublicGateway(gateway: string | null | undefined): boolean {
  if (!gateway) return false;
  return PUBLIC_GATEWAYS.has(gateway.trim().toLowerCase());
}

export function isUngatewayed(gateway: string | null | undefined): boolean {
  if (gateway === null || gateway === undefined) return true;
  return NO_GATEWAY.has(gateway.trim().toLowerCase());
}

export function isExternalApi(tags: string[]): boolean {
  return tags.some((t) => t.trim().toLowerCase() === "external");
}

/** Enrich a single raw API record with derived query-friendly fields. */
export function normalizeApi(raw: RawApi): NormalizedApi {
  const statusNorm = normalizeStatus(raw.status);
  const statusWasDirty = raw.status !== statusNorm; // casing changed or unknown value
  return {
    ...raw,
    statusNorm,
    statusWasDirty,
    isActive: statusNorm === "production" || statusNorm === "beta",
    isExternal: isExternalApi(raw.tags),
    isPublicGateway: isPublicGateway(raw.gateway),
    isUngatewayed: isUngatewayed(raw.gateway),
    hasSpec: hasSpecFile(raw.name),
  };
}

export interface CatalogIndex {
  apis: NormalizedApi[];
  byName: Map<string, NormalizedApi>;
  /** lowercased-name -> canonical name, for fuzzy resolution. */
  lowerNameIndex: Map<string, string>;
  issues: DataQualityIssue[];
}

/**
 * Build the in-memory index every tool queries. Also collects data-quality
 * issues (dirty status casing, null owner/gateway, dangling dependency edges)
 * so the system can *surface* bad data instead of silently mishandling it.
 */
export function buildIndex(catalog: Catalog): CatalogIndex {
  const apis = catalog.apis.map(normalizeApi);
  const byName = new Map<string, NormalizedApi>();
  const lowerNameIndex = new Map<string, string>();
  const issues: DataQualityIssue[] = [];

  for (const api of apis) {
    byName.set(api.name, api);
    lowerNameIndex.set(api.name.toLowerCase(), api.name);
  }

  for (const api of apis) {
    if (api.statusNorm === "unknown") {
      issues.push({
        api: api.name,
        kind: "unknown-status",
        message: `Status "${api.status}" is outside the documented set (production/beta/deprecated).`,
      });
    } else if (api.statusWasDirty) {
      issues.push({
        api: api.name,
        kind: "status-casing",
        message: `Status "${api.status}" was normalized to "${api.statusNorm}".`,
      });
    }
    if (api.owner === null || api.owner === undefined) {
      issues.push({ api: api.name, kind: "null-owner", message: "Owner is null." });
    }
    if (api.gateway === null || api.gateway === undefined) {
      issues.push({ api: api.name, kind: "null-gateway", message: "Gateway is null." });
    }
    for (const dep of api.dependencies) {
      if (!byName.has(dep)) {
        issues.push({
          api: api.name,
          kind: "dangling-dependency",
          message: `Depends on "${dep}", which is not in the catalog.`,
        });
      }
    }
  }

  return { apis, byName, lowerNameIndex, issues };
}
