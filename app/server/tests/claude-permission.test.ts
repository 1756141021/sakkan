import { expect, it, vi } from 'vitest';
import type { CanUseTool, Options } from '@anthropic-ai/claude-agent-sdk';
import { claudeAdapter } from '../src/agents/claude.js';

const { query } = vi.hoisted(() => ({ query: vi.fn((_req: { options: Options }) => ({})) }));
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({ query }));

const suggestions = [
  { type: 'addRules', rules: [{ toolName: 'Bash' }], behavior: 'allow', destination: 'userSettings' },
] satisfies NonNullable<Parameters<CanUseTool>[2]['suggestions']>;
const signal = new AbortController().signal;
const input = { command: 'npm test', file_path: 'package.json' };
async function permission(choice: string | null, opts: Partial<Parameters<CanUseTool>[2]> = {}) {
  const ask = vi.fn(async () => choice);
  await claudeAdapter(() => 'unused').open({
    ask,
    cwd: '.',
    nativeSessionId: null,
    mcp: { url: 'http://localhost/fixture', token: '' },
    onSessionId() {},
    onExit() {},
  });
  const { options } = query.mock.lastCall![0];
  expect(options).not.toHaveProperty('permissionMode');
  expect(options).not.toHaveProperty('allowedTools');
  expect(options).not.toHaveProperty('settingSources');
  const result = await options.canUseTool!('Bash', input, {
    signal,
    suggestions,
    toolUseID: 'fake-tool',
    requestId: 'fake-request',
    ...opts,
  });
  return { ask, result, options };
}

it('Claude SDK keeps the claude_code preset with no appended platform instructions', async () => {
  const { options } = await permission(null);
  expect(options.systemPrompt).toStrictEqual({ type: 'preset', preset: 'claude_code' });
});

it.each([
  ['allow', { behavior: 'allow', updatedInput: input, decisionClassification: 'user_temporary' }],
  [
    'always',
    {
      behavior: 'allow',
      updatedInput: input,
      updatedPermissions: suggestions,
      decisionClassification: 'user_permanent',
    },
  ],
  ['deny', { behavior: 'deny', message: '妹妹拒絕了這一步', decisionClassification: 'user_reject' }],
  [null, { behavior: 'deny', message: '這次詢問被取消了，妹妹沒有回答' }],
] as const)('Claude canUseTool asks and translates %s', async (choice, expected) => {
  const { ask, result } = await permission(choice);
  expect(ask).toHaveBeenCalledWith({
    kind: 'tool',
    title: 'Claude Code 想要執行指令',
    detail: 'npm test',
    signal,
    options: [
      { id: 'allow', label: '允許', role: 'allow' },
      { id: 'always', label: '以後都允許', role: 'always' },
      { id: 'deny', label: '拒絕', role: 'deny' },
    ],
  });
  expect(result).toEqual(expected);
});

it('Claude suppressAlwaysAllowRule hides always and defaultToNo focuses deny', async () => {
  const { ask } = await permission('deny', { suppressAlwaysAllowRule: true, defaultToNo: true });
  expect(ask).toHaveBeenCalledWith(
    expect.objectContaining({
      default_option: 'deny',
      options: [
        { id: 'allow', label: '允許', role: 'allow' },
        { id: 'deny', label: '拒絕', role: 'deny' },
      ],
    }),
  );
});
