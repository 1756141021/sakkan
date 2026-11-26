import type { Item } from '@sakkan/shared';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly conflictId?: string,
    readonly latest?: Item[],
  ) {
    super(message);
  }
}
