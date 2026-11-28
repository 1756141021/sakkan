import type { Agent, AskRequest, CommandCatalog, ModelChoice, ModelCatalog } from '@sakkan/shared';

export type ProgressUpdate =
  | { type: 'thinking'; delta: string }
  | { type: 'text'; delta: string }
  | { type: 'step'; id: string; title: string; detail?: string; status: 'running' | 'done' | 'error' };

type SessionRef = {
  cwd: string;
  nativeSessionId: string | null;
  forkPending?: boolean;
  nativePosition?: string | null;
};
export type TerminalRef = SessionRef &
  Partial<ModelChoice> & {
    directory: string;
    fresh: boolean;
    heartbeat: number;
  };
export type AgentContext = SessionRef & {
  modelChoice?: ModelChoice;
  defaultModel?(): Promise<ModelCatalog['current']>;
  mcp: { url: string; token: string };
  debugLabel?: string;
  onProgress?(update: ProgressUpdate): void;
  onSessionId(id: string): void;
  onNativePosition?(id: string, position: string | null): void;
  ask(request: AskRequest): Promise<string | null>;
  onExit(): void;
};
export type AgentInput = {
  text: string;
  rawText?: string;
  isSlashCommand?: boolean;
  images: { mime: string; base64: string }[];
};
export type AgentResult = { text: string; ok: boolean; error?: string };
export interface AgentProcess {
  readonly nativeSessionId: string | null;
  // A non-fatal warning from applying the initial model choice during open.
  readonly modelWarning?: AgentFailure;
  applyModel(choice: ModelChoice): Promise<AgentFailure | void>;
  // Discovery on an idle process must not report a session override as the agent default.
  listModels?(): Promise<ModelCatalog | undefined>;
  listCommands?(): Promise<CommandCatalog | undefined>;
  run(input: AgentInput): Promise<AgentResult>;
  interrupt(): Promise<void>;
  close(): Promise<void>;
}
export interface AgentAdapter {
  readonly kind: Agent['kind'];
  readonly idleMs: number;
  open(ctx: AgentContext): Promise<AgentProcess>;
  prepareTerminalFork?(ctx: AgentContext): Promise<void>;
  listModels(ref: Pick<SessionRef, 'cwd'>): Promise<ModelCatalog>;
  listCommands?(ref: Pick<SessionRef, 'cwd'>): Promise<CommandCatalog>;
  prepareTerminalCommand?(ref: TerminalRef, os?: NodeJS.Platform): Promise<string>;
  terminalCommand(ref: TerminalRef, os?: NodeJS.Platform): string;
  terminalOccupied(ref: TerminalRef): Promise<boolean>;
}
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
