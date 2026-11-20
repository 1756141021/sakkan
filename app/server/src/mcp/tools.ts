import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { itemSchema, messageSchema, type Actor } from '@parallel/shared';

export const id = itemSchema.shape.id;
export const label = messageSchema.options[0].shape.text;
export const text = (value: unknown) => ({
  type: 'text' as const,
  text: typeof value === 'string' ? value : JSON.stringify(value),
});
export const result = (value: unknown): CallToolResult => ({ content: [text(value)] });
const author = label.optional().describe('Optional subagent name; omit when acting as the main agent.');

// The SDK converts tool exceptions to isError results, preserving the service message.
export function toolsFor(server: McpServer, agentId: string) {
  return function tool<S extends z.ZodRawShape>(
    name: string,
    description: string,
    shape: S,
    run: (input: z.output<z.ZodObject<S>>, actor: Actor) => CallToolResult | Promise<CallToolResult>,
  ) {
    const schema = z.strictObject({ ...shape, author });
    server.registerTool<never, z.ZodType>(name, { description, inputSchema: schema }, (args) => {
      // The SDK validated args against the strict merged schema above.
      const { author: by, ...input } = args as { author?: string } & Record<string, unknown>;
      const actor: Actor = by ? `subagent:${agentId}:${by}` : `agent:${agentId}`;
      return run(input as z.output<z.ZodObject<S>>, actor);
    });
  };
}
export type Tool = ReturnType<typeof toolsFor>;
