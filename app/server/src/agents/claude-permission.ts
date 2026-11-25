import type { CanUseTool } from '@anthropic-ai/claude-agent-sdk';
import { MCP_SERVER_NAME } from '@sakkan/shared';
import type { AgentContext } from './adapter.js';

function action(name: string) {
  switch (name) {
    case 'Bash':
    case 'PowerShell':
      return '執行指令';
    case 'Write':
      return '寫入檔案';
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return '修改檔案';
    case 'Read':
      return '讀取檔案';
    case 'WebFetch':
      return '讀取網頁';
    case 'WebSearch':
      return '搜尋網路';
    default: {
      const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
      if (!mcp) return `使用 ${name}`;
      return mcp[1] === MCP_SERVER_NAME ? `使用畫布工具 ${mcp[2]}` : `使用 ${mcp[1]} 的 ${mcp[2]}`;
    }
  }
}
function detail(input: Record<string, unknown>, blockedPath?: string) {
  const fields = ['command', 'file_path', 'notebook_path', 'path', 'url', 'query'];
  const first = [...fields.map((key) => input[key]), blockedPath].find(
    (value): value is string => typeof value === 'string' && !!value,
  );
  return first ?? Array.from(JSON.stringify(input)).slice(0, 300).join('');
}
export function claudePermission(ask: AgentContext['ask']): CanUseTool {
  return async (name, input, opts) => {
    const persistent = opts.suggestions?.length && !opts.suppressAlwaysAllowRule ? opts.suggestions : undefined;
    const options: Parameters<typeof ask>[0]['options'] = [{ id: 'allow', label: '允許', role: 'allow' }];
    if (persistent) options.push({ id: 'always', label: '以後都允許', role: 'always' });
    options.push({ id: 'deny', label: '拒絕', role: 'deny' });
    const choice = await ask({
      kind: 'tool',
      title: `Claude Code 想要${action(name)}`,
      detail: detail(input, opts.blockedPath),
      options,
      ...(opts.defaultToNo ? { default_option: 'deny' } : {}),
      signal: opts.signal,
    });
    if (choice === 'allow') return { behavior: 'allow', updatedInput: input, decisionClassification: 'user_temporary' };
    if (choice === 'always' && persistent)
      return {
        behavior: 'allow',
        updatedInput: input,
        updatedPermissions: persistent,
        decisionClassification: 'user_permanent',
      };
    if (choice === 'deny')
      return { behavior: 'deny', message: '妹妹拒絕了這一步', decisionClassification: 'user_reject' };
    return { behavior: 'deny', message: '這次詢問被取消了，妹妹沒有回答' };
  };
}
