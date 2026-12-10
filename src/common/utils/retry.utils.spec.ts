import { withRetry } from './retry.utils';

describe('withRetry', () => {
  it('returns the first successful result', async () => {
    const op = jest
      .fn()
      .mockRejectedValueOnce(new Error('flaky'))
      .mockResolvedValueOnce('ok');
    const onRetry = jest.fn();

    await expect(
      withRetry(op, { attempts: 3, baseDelayMs: 1, onRetry }),
    ).resolves.toBe('ok');
    expect(op).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledWith(expect.any(Error), 1);
  });

  it('stops immediately on non-retryable errors', async () => {
    const op = jest.fn().mockRejectedValue(new Error('bad request'));
    await expect(
      withRetry(op, { attempts: 5, baseDelayMs: 1, isRetryable: () => false }),
    ).rejects.toThrow('bad request');
    expect(op).toHaveBeenCalledTimes(1);
  });

  it('rethrows the last error after the final attempt', async () => {
    const op = jest.fn().mockRejectedValue(new Error('down'));
    await expect(
      withRetry(op, { attempts: 3, baseDelayMs: 1 }),
    ).rejects.toThrow('down');
    expect(op).toHaveBeenCalledTimes(3);
  });
});
