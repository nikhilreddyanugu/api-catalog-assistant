import type { ToolSchema } from "../../tools";

export interface LLMToolCall {
  id: string;
  name: string;
  input: unknown;
}

/** Provider-neutral conversation message. */
export type LLMMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: LLMToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

/** One step of the agent loop: either finish, or request tool calls. */
export type LLMStep =
  | { type: "final"; text: string }
  | { type: "tool_use"; toolCalls: LLMToolCall[]; assistantText?: string };

/**
 * Every LLM backend (and the keyless heuristic) implements this one interface,
 * so the agent loop is provider-agnostic.
 */
export interface LLMProvider {
  /** Identifier surfaced to the user, e.g. "llm:anthropic" or "heuristic". */
  mode: string;
  next(messages: LLMMessage[], tools: ToolSchema[], system: string): Promise<LLMStep>;
}
