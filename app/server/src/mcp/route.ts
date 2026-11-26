import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { MCP_SERVER_NAME } from '@sakkan/shared';
import { getAgent } from '../db/agents.js';
import { claimedThread } from '../db/discussion.js';
import { commentPosition } from '../agents/input.js';
import type { Catalog } from '../works/catalog.js';
import { toolsFor } from './tools.js';
import { instructions } from './instructions.js';
import { readTools } from './read-tools.js';
import { editTools } from './edit-tools.js';
import { debugError } from '../debug-log.js';
import { debugSubject } from '../debug-subject.js';

export const agentMcpPath = (work = ':work_id', agent = ':agent_id') => `/mcp/works/${work}/agents/${agent}`;
export function mcpRoute(app: FastifyInstance, works: Catalog) {
  app.route<{ Params: { work_id: string; agent_id: string }; Querystring: { session?: unknown } }>({
    method: ['POST', 'GET', 'DELETE'],
    url: agentMcpPath(),
    config: { auth: 'bearer' },
    handler: async (request, reply) => {
      const h = works.get(request.params.work_id);
      const agent = getAgent(h, request.params.agent_id);
      if (request.method !== 'POST') return reply.header('Allow', 'POST').code(405).send();
      const server = new McpServer({ name: `${MCP_SERVER_NAME}-canvas`, version: '1.0.0' }, { instructions });
      const subject = debugSubject(h, agent);
      const tool = toolsFor(server, agent.id, subject);
      readTools(tool, h, agent.id);
      const { session } = request.query;
      const commentPoint = () => {
        const thread = typeof session === 'string' ? claimedThread(h, agent.id, session) : undefined;
        return thread && commentPosition(h, thread);
      };
      editTools(tool, h, commentPoint);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      await tool.connect(transport);
      reply.hijack();
      reply.raw.setHeader('X-Content-Type-Options', 'nosniff');
      reply.raw.setHeader('Cache-Control', 'no-store');
      try {
        await transport.handleRequest(request.raw, reply.raw, request.body);
      } catch (error) {
        debugError(error, `MCP ${subject}`);
        throw error;
      } finally {
        await server.close();
      }
    },
  });
}
