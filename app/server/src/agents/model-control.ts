import { AgentFailure } from './adapter.js';

export async function modelRequest<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new AgentFailure('向 agent 詢問或切換模型逾時')), 10_000);
        timer.unref();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// The runner can reopen with the previous settings if the transport cannot undo a partial switch.
export class ModelRollbackFailure extends AgentFailure {}
export async function changeModel(change: () => Promise<void>, restore: () => Promise<unknown>) {
  try {
    await change();
  } catch (error) {
    try {
      await restore();
    } catch {
      throw new ModelRollbackFailure('agent 拒絕切換模型或思考強度，且無法在原程序還原');
    }
    throw error;
  }
}
