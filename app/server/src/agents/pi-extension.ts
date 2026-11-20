export const mcpEnv = { url: 'PARALLEL_MCP_URL', token: 'PARALLEL_MCP_TOKEN' } as const;
type Server = { type: 'streamable-http'; url: string; headers: { Authorization: string }; exposure: 'direct' };
export default function parallel(pi: { registerMcpServer(name: string, server: Server): void }) {
  const url = process.env[mcpEnv.url];
  const token = process.env[mcpEnv.token];
  if (!url || !token) throw Error('Parallel MCP configuration is missing');
  pi.registerMcpServer('parallel', {
    type: 'streamable-http',
    url,
    headers: { Authorization: `Bearer ${token}` },
    exposure: 'direct',
  });
}
