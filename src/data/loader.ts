import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { CATALOG_PATH, RUBRIC_PATH, SCENARIOS_PATH, SPECS_DIR } from "../config";
import { CatalogSchema, type Catalog, type Rubric, type ScenariosFile } from "./types";

/* Everything here is read once and memoized — the data set is static at runtime. */

let catalogCache: Catalog | null = null;
let rubricCache: Rubric | null = null;
let scenariosCache: ScenariosFile | null = null;
let specFilesCache: string[] | null = null;
const specCache = new Map<string, unknown>();

export function loadCatalog(): Catalog {
  if (!catalogCache) {
    const raw = JSON.parse(readFileSync(CATALOG_PATH, "utf8"));
    catalogCache = CatalogSchema.parse(raw);
  }
  return catalogCache;
}

export function loadRubric(): Rubric {
  if (!rubricCache) {
    rubricCache = JSON.parse(readFileSync(RUBRIC_PATH, "utf8")) as Rubric;
  }
  return rubricCache;
}

export function loadScenarios(): ScenariosFile {
  if (!scenariosCache) {
    scenariosCache = JSON.parse(readFileSync(SCENARIOS_PATH, "utf8")) as ScenariosFile;
  }
  return scenariosCache;
}

/** API names (without the `.yaml`) that have a spec file on disk. */
export function listSpecNames(): string[] {
  if (!specFilesCache) {
    specFilesCache = existsSync(SPECS_DIR)
      ? readdirSync(SPECS_DIR)
          .filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))
          .map((f) => f.replace(/\.ya?ml$/, ""))
          .sort()
      : [];
  }
  return specFilesCache;
}

export function hasSpecFile(apiName: string): boolean {
  return listSpecNames().includes(apiName);
}

/** Raw YAML text of a spec, or null if there is no spec file for this API. */
export function loadSpecRaw(apiName: string): string | null {
  for (const ext of [".yaml", ".yml"]) {
    const p = join(SPECS_DIR, apiName + ext);
    if (existsSync(p)) return readFileSync(p, "utf8");
  }
  return null;
}

/** Parsed OpenAPI document (memoized), or null if no spec file exists. */
export function loadSpec(apiName: string): unknown | null {
  if (specCache.has(apiName)) return specCache.get(apiName) ?? null;
  const raw = loadSpecRaw(apiName);
  const parsed = raw ? parseYaml(raw) : null;
  specCache.set(apiName, parsed);
  return parsed;
}
