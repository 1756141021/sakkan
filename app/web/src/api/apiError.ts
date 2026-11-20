export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly conflictId?: string,
  ) {
    super(message);
  }
}
