import { mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_PORT, HOST, MCP_SERVER_NAME, type Agent } from '@sakkan/shared';
import { agentMcpPath } from '../mcp/route.js';
import { directPath, programRoot } from '../works/paths.js';
import { hookCommand } from '../platform/terminal.js';

export type BridgeConfig = { origin: string; work: string; agent: string; tokenPath: string; mcpUrl: string };
export const origin = `http://${HOST}:${API_PORT}`;
export const mcpUrl = (work: string, agent: string, session?: string) =>
  origin + agentMcpPath(work, agent) + (session ? `?session=${encodeURIComponent(session)}` : '');
export function terminalFiles(platform: string, work: string, agent: Agent, token: string) {
  const base = directPath(platform, 'agents');
  mkdirSync(base, { recursive: true, mode: 0o700 });
  const directory = directPath(directPath(base, agent.id), work);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const dist = join(programRoot, 'app', 'server', 'dist', 'agents');
  const config: BridgeConfig = {
    origin,
    work,
    agent: agent.id,
    tokenPath: directPath(platform, 'token'),
    mcpUrl: mcpUrl(work, agent.id),
  };
  function save(name: string, body: string) {
    const tmp = directPath(directory, randomUUID() + '.tmp');
    try {
      writeFileSync(tmp, body, { mode: 0o600, flag: 'wx' });
      renameSync(tmp, directPath(directory, name));
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  if (agent.kind === 'claude-code') {
    save(
      'mcp.json',
      JSON.stringify({
        mcpServers: {
          [MCP_SERVER_NAME]: { type: 'http', url: config.mcpUrl, headers: { Authorization: `Bearer ${token}` } },
        },
      }),
    );
    const hook = hookCommand([
      process.execPath,
      join(dist, 'claude-stop-hook.js'),
      config.origin,
      config.work,
      config.agent,
      config.tokenPath,
    ]);
    save('settings.json', JSON.stringify({ hooks: { Stop: [{ hooks: [hook] }] } }));
  } else {
    const extension = pathToFileURL(join(dist, 'pi-extension.js')).href;
    save(
      'pi-bridge.mjs',
      `import sakkan from ${JSON.stringify(extension)};\nexport default pi => sakkan(pi, ${JSON.stringify(config)});\n`,
    );
  }
  return directory;
}
