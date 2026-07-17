import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)); // .../src

/** Absolute path to the bundled data directory (catalog, specs, rubric, scenarios). */
export const DATA_DIR = join(here, "..", "data");
export const SPECS_DIR = join(DATA_DIR, "specs");
export const CATALOG_PATH = join(DATA_DIR, "catalog.json");
export const RUBRIC_PATH = join(DATA_DIR, "rubric.json");
export const SCENARIOS_PATH = join(DATA_DIR, "scenarios.json");
export const PUBLIC_DIR = join(here, "..", "public");
export const RESULTS_DIR = join(here, "..", "results");

export type ProviderName = "anthropic" | "openai" | "gemini";

export interface LLMConfig {
  /** Which provider to use, or null when no key is configured (heuristic fallback). */
  provider: ProviderName | null;
  apiKey: string | null;
  model: string;
}

/**
 * Resolve the LLM configuration from the environment.
 *
 * Selection order when LLM_PROVIDER is not set: Anthropic -> OpenAI -> Gemini,
 * picking the first provider whose API key is present. If none is present we
 * return `provider: null`, and the agent falls back to the deterministic
 * heuristic router so the whole system still runs with zero keys.
 */
export function resolveLLMConfig(env: NodeJS.ProcessEnv = process.env): LLMConfig {
  const forced = env.LLM_PROVIDER?.toLowerCase() as ProviderName | undefined;

  const candidates: { provider: ProviderName; apiKey?: string; model: string }[] = [
    {
      provider: "anthropic",
      apiKey: env.ANTHROPIC_API_KEY,
      model: env.ANTHROPIC_MODEL ?? "claude-opus-4-8",
    },
    {
      provider: "openai",
      apiKey: env.OPENAI_API_KEY,
      model: env.OPENAI_MODEL ?? "gpt-4.1",
    },
    {
      provider: "gemini",
      apiKey: env.GEMINI_API_KEY ?? env.GOOGLE_API_KEY,
      model: env.GEMINI_MODEL ?? "gemini-2.5-flash",
    },
  ];

  const ordered = forced
    ? [...candidates].sort((a, b) => (a.provider === forced ? -1 : b.provider === forced ? 1 : 0))
    : candidates;

  for (const c of ordered) {
    if (c.apiKey && c.apiKey.trim().length > 0) {
      // If a provider was forced but has no key, skip it and fall through.
      if (forced && c.provider !== forced) continue;
      return { provider: c.provider, apiKey: c.apiKey, model: c.model };
    }
  }

  return { provider: null, apiKey: null, model: "" };
}

export const PORT = Number(process.env.PORT ?? 3000);
export const HOST = process.env.HOST ?? "0.0.0.0";
/** Max tool-calling iterations before the agent loop gives up. */
export const MAX_AGENT_STEPS = Number(process.env.MAX_AGENT_STEPS ?? 6);
