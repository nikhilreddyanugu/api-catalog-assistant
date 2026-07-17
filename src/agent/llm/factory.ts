import type { LLMConfig } from "../../config";
import type { LLMProvider } from "./provider";
import type { AppContext } from "../../context";
import { HeuristicProvider } from "./heuristic";
import { AnthropicProvider } from "./anthropic";
import { OpenAIProvider } from "./openai";
import { GeminiProvider } from "./gemini";

/**
 * Choose the LLM provider from configuration. If a real API key is present the
 * matching cloud provider is used; otherwise we fall back to the deterministic
 * heuristic router so the system always answers, even with zero keys.
 */
export function selectProvider(ctx: AppContext): LLMProvider {
  const cfg: LLMConfig = ctx.llm;
  if (!cfg.provider || !cfg.apiKey) return new HeuristicProvider(ctx);
  switch (cfg.provider) {
    case "anthropic":
      return new AnthropicProvider(cfg.apiKey, cfg.model);
    case "openai":
      return new OpenAIProvider(cfg.apiKey, cfg.model);
    case "gemini":
      return new GeminiProvider(cfg.apiKey, cfg.model);
    default:
      return new HeuristicProvider(ctx);
  }
}
