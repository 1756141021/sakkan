import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/client';
import { toast } from '../src/api/workspace';
import { buildExternalMcpJson, copyExternalPrompt, ExternalPrompt } from '../src/comments/ExternalPrompt';

vi.mock('../src/api/client', () => ({
  api: vi.fn(),
}));

vi.mock('../src/api/workspace', () => ({
  run: (fn: () => Promise<unknown>) => fn(),
  toast: vi.fn(),
}));

const sampleUrl = 'http://127.0.0.1:8800/mcp/works/w-123/agents/a-456';
const sampleToken = 'secret-token-xyz';
const serverPrompt = `Sakkan 是我用來和 agent 一起審閱美術作品的本機開放畫布。
請用 Streamable HTTP 連到這個作品的 MCP 接口：
${sampleUrl}
請加上這個 HTTP 標頭：
Authorization: Bearer ${sampleToken}
連上後先呼叫 sakkan_info 了解畫布用法。`;

const expectedJson = JSON.stringify(
  {
    mcpServers: {
      sakkan: {
        url: sampleUrl,
        headers: {
          Authorization: `Bearer ${sampleToken}`,
        },
      },
    },
  },
  null,
  2,
);

const writeText = vi.fn();

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(toast).mockReset();
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ExternalPrompt Proposal 5b', () => {
  it('renders intro copy, per-work MCP URL note, and both copy buttons side-by-side', () => {
    const html = renderToStaticMarkup(<ExternalPrompt work="w-123" />);
    expect(html).toContain('想接上未列在內建清單的其他 AI 工具？把這段提示詞貼給它，它就能用這個作品的畫布。');
    expect(html).toContain('每個作品各有獨立 MCP 網址');
    expect(html).toContain('class="external-prompt-actions"');
    expect(html).toContain('>複製提示詞</button>');
    expect(html).toContain('class="secondary">複製 MCP JSON</button>');
  });

  it('builds formatted MCP JSON from server prompt, mock prompt, or structured fields', () => {
    expect(buildExternalMcpJson(serverPrompt)).toBe(expectedJson);

    const mockPrompt = `Sakkan 本機畫布。\nStreamable HTTP：${sampleUrl}\nAuthorization: Bearer <展示模式>\n`;
    expect(JSON.parse(buildExternalMcpJson(mockPrompt)!)).toEqual({
      mcpServers: {
        sakkan: {
          url: sampleUrl,
          headers: { Authorization: 'Bearer <展示模式>' },
        },
      },
    });

    expect(buildExternalMcpJson({ prompt: 'no inline creds', url: sampleUrl, token: sampleToken })).toBe(expectedJson);
    expect(buildExternalMcpJson('missing connection details')).toBeNull();
  });

  it('copies and previews the text prompt for 複製提示詞 and formatted JSON for 複製 MCP JSON', async () => {
    vi.mocked(api).mockResolvedValue({ agent: { id: 'a-456' }, prompt: serverPrompt });
    const previews: string[] = [];

    await copyExternalPrompt('w-123', 'prompt', (text) => previews.push(text));
    expect(api).toHaveBeenLastCalledWith('externalPrompt', { params: { id: 'w-123' } });
    expect(previews.at(-1)).toBe(serverPrompt);
    expect(writeText).toHaveBeenLastCalledWith(serverPrompt);
    expect(toast).toHaveBeenLastCalledWith('已複製');

    await copyExternalPrompt('w-123', 'json', (text) => previews.push(text));
    expect(api).toHaveBeenLastCalledWith('externalPrompt', { params: { id: 'w-123' } });
    expect(previews.at(-1)).toBe(expectedJson);
    expect(writeText).toHaveBeenLastCalledWith(expectedJson);
    expect(toast).toHaveBeenLastCalledWith('已複製 MCP JSON');
  });

  it('still previews and shows fallback toast when clipboard access fails', async () => {
    vi.mocked(api).mockResolvedValue({ agent: { id: 'a-456' }, prompt: serverPrompt });
    writeText.mockRejectedValueOnce(new Error('denied'));
    let preview = '';

    await copyExternalPrompt('w-123', 'json', (text) => {
      preview = text;
    });
    expect(preview).toBe(expectedJson);
    expect(toast).toHaveBeenCalledWith('無法使用剪貼簿，請選取 MCP JSON 複製');
  });
});
