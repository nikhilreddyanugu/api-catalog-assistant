import type { AppContext } from "../context";
import type { AgentResult, Citation, ToolCallRecord } from "../data/types";
import { toolSchemas, runTool } from "../tools";
import { MAX_AGENT_STEPS } from "../config";
import { SYSTEM_PROMPT } from "./prompt";
import type { LLMMessage, LLMProvider } from "./llm/provider";
import { selectProvider } from "./llm/factory";

function dedupeCitations(cites: Citation[]): Citation[] {
  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const c of cites) {
    const key = c.kind === "rule" ? `rule:${c.id}` : c.kind === "api" ? `api:${c.name}` : `spec:${c.file}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(c);
    }
  }
  return out;
}

/**
 * Run the tool-calling agent loop against whichever provider is configured.
 * The loop is provider-agnostic: it feeds tool results back until the provider
 * returns a final answer or MAX_AGENT_STEPS is hit (runaway guard).
 */
export async function runAgent(
  question: string,
  ctx: AppContext,
  provider: LLMProvider = selectProvider(ctx),
): Promise<AgentResult> {
  const schemas = toolSchemas();
  const messages: LLMMessage[] = [{ role: "user", content: question }];
  const trace: ToolCallRecord[] = [];
  const citations: Citation[] = [];

  for (let step = 0; step < MAX_AGENT_STEPS; step++) {
    const res = await provider.next(messages, schemas, SYSTEM_PROMPT);

    if (res.type === "final") {
      return { question, answer: res.text.trim(), citations: dedupeCitations(citations), trace, mode: provider.mode };
    }

    // Execute each requested tool call and feed the results back.
    messages.push({ role: "assistant", content: res.assistantText ?? "", toolCalls: res.toolCalls });
    for (const call of res.toolCalls) {
      const result = await runTool(call.name, call.input, ctx);
      trace.push({ name: call.name, input: call.input, output: result.data });
      citations.push(...result.citations);
      messages.push({
        role: "tool",
        toolCallId: call.id,
        name: call.name,
        content: JSON.stringify(result.data),
      });
    }
  }

  // Ran out of steps — return the best-effort context we gathered.
  return {
    question,
    answer:
      "I gathered data but reached the tool-call limit before finalizing an answer. Partial results are in the trace.",
    citations: dedupeCitations(citations),
    trace,
    mode: provider.mode,
  };
}
