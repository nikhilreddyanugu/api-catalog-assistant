import { GoogleGenAI } from "@google/genai";
import type { LLMMessage, LLMProvider, LLMStep, LLMToolCall } from "./provider";
import type { ToolSchema } from "../../tools";

/** Google Gemini provider (function calling via @google/genai). */
export class GeminiProvider implements LLMProvider {
  mode: string;
  private ai: GoogleGenAI;

  constructor(apiKey: string, private model: string) {
    this.ai = new GoogleGenAI({ apiKey });
    this.mode = `llm:gemini:${model}`;
  }

  private toContents(messages: LLMMessage[]): any[] {
    const contents: any[] = [];
    for (const m of messages) {
      if (m.role === "user") {
        contents.push({ role: "user", parts: [{ text: m.content }] });
      } else if (m.role === "assistant") {
        const parts: any[] = [];
        if (m.content) parts.push({ text: m.content });
        for (const tc of m.toolCalls ?? []) parts.push({ functionCall: { name: tc.name, args: tc.input ?? {} } });
        contents.push({ role: "model", parts });
      } else {
        const part = { functionResponse: { name: m.name, response: { result: safeParse(m.content) } } };
        const last = contents[contents.length - 1];
        if (last && last.role === "user" && last.parts[0]?.functionResponse) {
          last.parts.push(part);
        } else {
          contents.push({ role: "user", parts: [part] });
        }
      }
    }
    return contents;
  }

  async next(messages: LLMMessage[], tools: ToolSchema[], system: string): Promise<LLMStep> {
    const res = await this.ai.models.generateContent({
      model: this.model,
      contents: this.toContents(messages),
      config: {
        systemInstruction: system,
        tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: geminiSchema(t.parameters) })) }],
      },
    });

    const calls = res.functionCalls ?? [];
    if (calls.length) {
      const toolCalls: LLMToolCall[] = calls.map((c, i) => ({ id: `g_${c.name}_${i}`, name: c.name!, input: c.args ?? {} }));
      return { type: "tool_use", assistantText: "", toolCalls };
    }
    return { type: "final", text: res.text ?? "" };
  }
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

/** Strip JSON-schema keys Gemini's function-declaration schema doesn't accept. */
function geminiSchema(schema: any): any {
  if (!schema || typeof schema !== "object") return schema;
  const { $schema, additionalProperties, ...rest } = schema;
  const out: any = { ...rest };
  if (out.properties) {
    out.properties = Object.fromEntries(Object.entries(out.properties).map(([k, v]) => [k, geminiSchema(v)]));
  }
  if (out.items) out.items = geminiSchema(out.items);
  return out;
}
