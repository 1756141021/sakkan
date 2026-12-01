import { useState } from 'react';
import { MCP_SERVER_NAME } from '@sakkan/shared';
import { api } from '../api/client';
import { run, toast } from '../api/workspace';

export type ExternalPromptData = { prompt: string; url?: string; token?: string };
export type ExternalPromptMode = 'prompt' | 'json';

export function extractMcpConnection(data: ExternalPromptData): { url: string; token: string } | null {
  const url = data.url?.trim() || data.prompt.match(/https?:\/\/[^\s"'<>]+/)?.[0];
  const token = data.token?.trim() || data.prompt.match(/Authorization:\s*Bearer\s+([^\r\n]+)/i)?.[1]?.trim();
  return url && token ? { url, token } : null;
}

export function buildExternalMcpJson(data: string | ExternalPromptData): string | null {
  const conn = extractMcpConnection(typeof data === 'string' ? { prompt: data } : data);
  if (!conn) return null;
  return JSON.stringify(
    {
      mcpServers: {
        [MCP_SERVER_NAME]: {
          url: conn.url,
          headers: {
            Authorization: `Bearer ${conn.token}`,
          },
        },
      },
    },
    null,
    2,
  );
}

export async function copyExternalPrompt(
  work: string,
  mode: ExternalPromptMode,
  setPreview: (text: string) => void,
): Promise<void> {
  const data: ExternalPromptData = await api('externalPrompt', { params: { id: work } });
  if (mode === 'json') {
    const json = buildExternalMcpJson(data);
    if (!json) {
      setPreview(data.prompt);
      toast('無法解析 MCP 連線資訊');
      return;
    }
    setPreview(json);
    try {
      await navigator.clipboard.writeText(json);
      toast('已複製 MCP JSON');
    } catch {
      toast('無法使用剪貼簿，請選取 MCP JSON 複製');
    }
    return;
  }
  setPreview(data.prompt);
  try {
    await navigator.clipboard.writeText(data.prompt);
    toast('已複製');
  } catch {
    toast('無法使用剪貼簿，請選取提示詞複製');
  }
}

export function ExternalPrompt({ work }: { work: string }) {
  const [preview, setPreview] = useState('');
  const [pending, setPending] = useState(false);
  async function handleCopy(mode: ExternalPromptMode) {
    if (pending) return;
    setPending(true);
    try {
      await copyExternalPrompt(work, mode, setPreview);
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <strong>接上其他 agent</strong>
      <p>想接上未列在內建清單的其他 AI 工具？把這段提示詞貼給它，它就能用這個作品的畫布。</p>
      <p className="external-prompt-note">每個作品各有獨立 MCP 網址</p>
      <div className="external-prompt-actions">
        <button type="button" disabled={pending} onClick={() => run(() => handleCopy('prompt'))}>
          複製提示詞
        </button>
        <button type="button" className="secondary" disabled={pending} onClick={() => run(() => handleCopy('json'))}>
          複製 MCP JSON
        </button>
      </div>
      {preview && <pre tabIndex={0}>{preview}</pre>}
    </>
  );
}
