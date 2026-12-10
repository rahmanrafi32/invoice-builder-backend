import { setTimeout as sleep } from 'node:timers/promises';

export interface RetryOptions {
  /** Total attempts, including the first one. */
  attempts: number;
  /** Delay before the first retry; doubles on each subsequent retry. */
  baseDelayMs: number;
  /** Return false for errors that will not succeed on retry (e.g. 4xx). */
  isRetryable?: (error: unknown) => boolean;
  onRetry?: (error: unknown, attempt: number) => void;
}

/** Retries an async operation with exponential backoff and jitter. */
export async function withRetry<T>(
  operation: () => Promise<T>,
  { attempts, baseDelayMs, isRetryable = () => true, onRetry }: RetryOptions,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= attempts || !isRetryable(error)) throw error;
      onRetry?.(error, attempt);
      const backoff = baseDelayMs * 2 ** (attempt - 1);
      await sleep(backoff + Math.random() * backoff * 0.2);
    }
  }
}
