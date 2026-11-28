import { useState } from 'react';
import { api } from '../api/client';
import { run, toast } from '../api/workspace';

export function ExternalPrompt({ work }: { work: string }) {
  const [prompt, setPrompt] = useState('');
  const [pending, setPending] = useState(false);
  async function copy() {
    if (pending) return;
    setPending(true);
    try {
      const { prompt } = await api('externalPrompt', { params: { id: work } });
      setPrompt(prompt);
      try {
        await navigator.clipboard.writeText(prompt);
        toast('已複製');
      } catch {
        toast('無法使用剪貼簿，請選取提示詞複製');
      }
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <strong>接上其他 agent</strong>
      <p>Sakkan 沒有內建的 agent，把這段提示詞貼給它，它就能用這個作品的畫布。</p>
      <button type="button" disabled={pending} onClick={() => run(copy)}>
        複製提示詞
      </button>
      {prompt && <pre tabIndex={0}>{prompt}</pre>}
    </>
  );
}
