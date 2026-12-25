const MAX_STACK_LINES = 6;

/**
 * What went wrong and where in the code, without the error's message: a message can repeat what a
 * person typed, such as a phone number. The code (for example SQLITE_CONSTRAINT_UNIQUE) is safe.
 */
export function describeError(error: unknown) {
  if (!(error instanceof Error)) return { error: typeof error };
  const stack = (error.stack ?? '').replace(error.message, '').split('\n').map((line) => line.trim());
  return {
    error: error.name,
    code: 'code' in error ? String(error.code) : undefined,
    at: stack.filter((line) => line.startsWith('at ')).slice(0, MAX_STACK_LINES),
  };
}

/** One JSON line for a background job that failed. Nobody is waiting for its answer, so the log is the only trace. */
export function logFailure(event: string, details: object) {
  console.error(JSON.stringify({ time: new Date().toISOString(), event, ...details }));
}
