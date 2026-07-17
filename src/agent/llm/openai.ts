import OpenAI from "openai";
import type { LLMMessage, LLMProvider, LLMStep } from "./provider";
import type { ToolSchema } from "../../tools";

/** OpenAI provider (Chat Completions function calling). */
export class OpenAIProvider implements LLMProvider {
  mode: string;
  private client: OpenAI;

  constructor(apiKey: string, private model: string) {
    this.client = new OpenAI({ apiKey });
    this.mode = `llm:openai:${model}`;
  }

  private toOpenAI(messages: LLMMessage[], system: string): OpenAI.Chat.ChatCompletionMessageParam[] {
    const out: OpenAI.Chat.ChatCompletionMessageParam[] = [{ role: "system", content: system }];
    for (const m of messages) {
      if (m.role === "user") {
        out.push({ role: "user", content: m.content });
      } else if (m.role === "assistant") {
        out.push({
          role: "assistant",
          content: m.content || null,
          tool_calls: (m.toolCalls ?? []).map((tc) => ({
            id: tc.id,
            type: "function",
            function: { name: tc.name, arguments: JSON.stringify(tc.input ?? {}) },
          })),
        });
      } else {
        out.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
      }
    }
    return out;
  }

  async next(messages: LLMMessage[], tools: ToolSchema[], system: string): Promise<LLMStep> {
    const res = await this.client.chat.completions.create({
      model: this.model,
      messages: this.toOpenAI(messages, system),
      tools: tools.map((t) => ({
        type: "function",
        function: { name: t.name, description: t.description, parameters: t.parameters },
      })),
    });

    const msg = res.choices[0]?.message;
    if (msg?.tool_calls?.length) {
      return {
        type: "tool_use",
        assistantText: msg.content ?? "",
        toolCalls: msg.tool_calls
          .filter((c): c is OpenAI.Chat.ChatCompletionMessageToolCall & { type: "function" } => c.type === "function")
          .map((c) => ({ id: c.id, name: c.function.name, input: safeParse(c.function.arguments) })),
      };
    }
    return { type: "final", text: msg?.content ?? "" };
  }
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s || "{}");
  } catch {
    return {};
  }
}
