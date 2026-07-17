import { z } from "zod";
import type { AppContext } from "../context";
import type { Citation } from "../data/types";

export interface ToolResult {
  data: unknown;
  citations: Citation[];
}

export interface Tool<I = any> {
  name: string;
  description: string;
  inputSchema: z.ZodType<I>;
  handler: (input: I, ctx: AppContext) => ToolResult | Promise<ToolResult>;
}
