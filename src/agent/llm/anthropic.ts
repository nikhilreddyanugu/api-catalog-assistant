import Anthropic from "@anthropic-ai/sdk";
import type { LLMMessage, LLMProvider, LLMStep } from "./provider";
import type { ToolSchema } from "../../tools";

/** Anthropic Claude provider (native tool use). Model id comes from config. */
export class AnthropicProvider implements LLMProvider {
  mode: string;
  private client: Anthropic;

  constructor(apiKey: string, private model: string) {
    this.client = new Anthropic({ apiKey });
    this.mode = `llm:anthropic:${model}`;
  }

  /** Convert the neutral history into Anthropic's message shape (grouping tool results). */
  private toAnthropic(messages: LLMMessage[]): Anthropic.MessageParam[] {
    const out: Anthropic.MessageParam[] = [];
    for (const m of messages) {
      if (m.role === "user") {
        out.push({ role: "user", content: m.content });
      } else if (m.role === "assistant") {
        const blocks: Anthropic.ContentBlockParam[] = [];
        if (m.content) blocks.push({ type: "text", text: m.content });
        for (const tc of m.toolCalls ?? []) {
          blocks.push({ type: "tool_use", id: tc.id, name: tc.name, input: (tc.input ?? {}) as any });
        }
        out.push({ role: "assistant", content: blocks });
      } else {
        // tool result — merge into the preceding user turn if it already holds tool_results
        const block: Anthropic.ContentBlockParam = {
          type: "tool_result",
          tool_use_id: m.toolCallId,
          content: m.content,
        };
        const last = out[out.length - 1];
        if (last && last.role === "user" && Array.isArray(last.content)) {
          (last.content as Anthropic.ContentBlockParam[]).push(block);
        } else {
          out.push({ role: "user", content: [block] });
        }
      }
    }
    return out;
  }

  async next(messages: LLMMessage[], tools: ToolSchema[], system: string): Promise<LLMStep> {
    const res = await this.client.messages.create({
      model: this.model,
      max_tokens: 4096,
      system,
      tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as any })),
      messages: this.toAnthropic(messages),
    });

    const toolUses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (res.stop_reason === "tool_use" && toolUses.length) {
      const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("");
      return {
        type: "tool_use",
        assistantText: text,
        toolCalls: toolUses.map((b) => ({ id: b.id, name: b.name, input: b.input })),
      };
    }

    const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("");
    return { type: "final", text };
  }
}
