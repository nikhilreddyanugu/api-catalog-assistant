import { zodToJsonSchema } from "zod-to-json-schema";
import type { Tool, ToolResult } from "./types";
import type { AppContext } from "../context";
import { queryCatalogTool } from "./catalogQuery";
import { getImpactTool, getDependenciesTool } from "./impact";
import { getSpecTool, listSpecsTool } from "./specRetrieval";
import { assessSpecTool } from "./assessSpec";

export type { Tool, ToolResult } from "./types";

/** All tools the agent can call. Order is the order shown to the model. */
export const TOOLS: Tool[] = [
  queryCatalogTool,
  getImpactTool,
  getDependenciesTool,
  getSpecTool,
  listSpecsTool,
  assessSpecTool,
];

export const TOOL_MAP: Record<string, Tool> = Object.fromEntries(TOOLS.map((t) => [t.name, t]));

/** A provider-neutral JSON-schema description of a tool (name/description/parameters). */
export interface ToolSchema {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export function toolSchemas(): ToolSchema[] {
  return TOOLS.map((t) => {
    const json = zodToJsonSchema(t.inputSchema, { target: "jsonSchema7" }) as Record<string, unknown>;
    // Strip the $schema/$ref wrapper metadata providers don't want.
    delete (json as any).$schema;
    return { name: t.name, description: t.description, parameters: json };
  });
}

/** Execute a tool by name with runtime input validation. */
export async function runTool(name: string, rawInput: unknown, ctx: AppContext): Promise<ToolResult> {
  const tool = TOOL_MAP[name];
  if (!tool) return { data: { error: `Unknown tool "${name}".` }, citations: [] };
  const parsed = tool.inputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return { data: { error: `Invalid input for ${name}: ${parsed.error.message}` }, citations: [] };
  }
  return tool.handler(parsed.data, ctx);
}
