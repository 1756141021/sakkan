import { createReadStream, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { importSessionToStore, type SessionStoreEntry } from '@anthropic-ai/claude-agent-sdk';
import { transcriptFile } from '../platform/terminal.js';

function chainId(row: SessionStoreEntry, session: string) {
  // Attachments and tool results after the last assistant text can still be part of the turn.
  if (row.isSidechain || row.sessionId !== session || typeof row.uuid !== 'string' || !('parentUuid' in row)) return;
  if (['user', 'assistant', 'attachment', 'system'].includes(row.type)) return row.uuid;
}

// The SDK locates the transcript using Claude's own project-directory rules. Keep only IDs in memory.
export async function claudeTranscriptPosition(cwd: string, session: string) {
  let position: string | null = null;
  try {
    await importSessionToStore(
      session,
      {
        async append(_key, entries) {
          for (const entry of entries) {
            const id = chainId(entry, session);
            if (id) position = id;
          }
        },
        async load() {
          return null;
        },
        async listSessions() {
          return [];
        },
      },
      { dir: cwd, includeSubagents: false },
    );
    return { position };
  } catch {
    return undefined;
  }
}

export async function transcriptTail(path: string, session: string) {
  // A tool-only assistant message is a new Stop even when it has no text to paste.
  // The fork checkpoint can advance further (e.g. a trailing tool result or attachment).
  let end: { cursor: string; text: string } | undefined;
  let position: string | undefined;
  const file = transcriptFile(path, session);
  const size = statSync(file).size;
  if (!size) return { end, position };
  // A queued Stop must not consume another turn appended while it waits for the previous request.
  const stream = createReadStream(file, { encoding: 'utf8', end: size - 1 });
  try {
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        // Keep the last good checkpoint, but a partial row might begin a different turn.
        end = undefined;
        continue;
      }
      if (!row || row.isSidechain || row.sessionId !== session || typeof row.uuid !== 'string') continue;
      position = chainId(row, session) ?? position;
      const content = row.message?.content;
      if (row.type === 'user' && !(Array.isArray(content) && content.some((b) => b?.type === 'tool_result')))
        end = undefined;
      if (row.type !== 'assistant') continue;
      const text =
        typeof content === 'string'
          ? content
          : Array.isArray(content)
            ? content
                .filter((b) => b?.type === 'text' && typeof b.text === 'string')
                .map((b) => b.text)
                .join('\n')
            : '';
      end = { cursor: row.uuid, text };
    }
  } finally {
    stream.destroy();
  }
  return { end, position };
}
