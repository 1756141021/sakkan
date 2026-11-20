import type { Agent } from '@parallel/shared';

type TerminalRef = { cwd: string; nativeSessionId: string | null };
export type AgentContext = TerminalRef & {
  mcp: { url: string; token: string };
  instructions: string;
  onSessionId(id: string): void;
};
export type AgentInput = { text: string; images: { mime: string; base64: string }[] };
export type AgentResult = { text: string; ok: boolean; error?: string };
export interface AgentProcess {
  readonly nativeSessionId: string | null;
  run(input: AgentInput): Promise<AgentResult>;
  interrupt(): Promise<void>;
  close(): Promise<void>;
}
export interface AgentAdapter {
  readonly kind: Agent['kind'];
  readonly idleMs: number;
  open(ctx: AgentContext): Promise<AgentProcess>;
  terminalCommand(ref: TerminalRef): string;
  terminalOccupied(ref: TerminalRef): Promise<boolean>;
}
export const noTerminal = {
  terminalCommand(): never {
    throw new Error('尚不支援交給終端');
  },
  async terminalOccupied() {
    return false;
  },
};
// Only controlled diagnostics may be persisted; provider/SDK errors may contain credentials.
export class AgentFailure extends Error {}
export function publicError(error: unknown) {
  if (error instanceof AgentFailure) return error.message;
  const detail = String(error);
  if (/unauthori[sz]ed|authentication|not logged in|invalid api key|login|401/i.test(detail))
    return 'agent 登入失敗，請到終端確認登入狀態';
  if (/rate.limit|quota|429|usage limit/i.test(detail)) return 'agent 的使用額度已達上限';
  return 'agent 處理失敗，請到終端檢查連線和設定';
}
