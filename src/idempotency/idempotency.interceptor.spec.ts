import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
} from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { IdempotencyInterceptor } from './idempotency.interceptor';
import { IdempotencyService } from './idempotency.service';

describe('IdempotencyInterceptor', () => {
  const service = {
    claim: jest.fn(),
    complete: jest.fn(),
    release: jest.fn(),
  };
  const interceptor = new IdempotencyInterceptor(
    service as unknown as IdempotencyService,
  );
  const setHeader = jest.fn();

  const context = (
    headers: Record<string, string>,
    user: unknown = { id: 'u1' },
  ) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'POST',
          originalUrl: '/invoices',
          body: { amount: 1 },
          user,
          header: (name: string) => headers[name.toLowerCase()],
        }),
        getResponse: () => ({ setHeader }),
      }),
    }) as unknown as ExecutionContext;

  const handler = (result: unknown = { id: 'inv-1' }) => {
    const handle = jest.fn(() => of(result));
    return { handle, next: { handle } as CallHandler };
  };

  beforeEach(() => jest.clearAllMocks());

  it('passes through when no key is sent', async () => {
    const { handle, next } = handler();
    await lastValueFrom(await interceptor.intercept(context({}), next));
    expect(service.claim).not.toHaveBeenCalled();
    expect(handle).toHaveBeenCalled();
  });

  it('rejects malformed keys', async () => {
    await expect(
      interceptor.intercept(
        context({ 'idempotency-key': 'has space' }),
        handler().next,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('stores the response of the first request', async () => {
    service.claim.mockResolvedValue({ kind: 'claimed', id: 'k1' });
    const result = await lastValueFrom(
      await interceptor.intercept(
        context({ 'idempotency-key': 'abc-123' }),
        handler().next,
      ),
    );
    expect(result).toEqual({ id: 'inv-1' });
    expect(service.claim).toHaveBeenCalledWith(
      'u1',
      'abc-123',
      expect.stringMatching(/^[0-9a-f]{64}$/),
    );
    expect(service.complete).toHaveBeenCalledWith('k1', { id: 'inv-1' });
  });

  it('replays a completed request without calling the handler', async () => {
    service.claim.mockResolvedValue({ kind: 'replay', body: { id: 'inv-1' } });
    const { handle, next } = handler();
    const result = await lastValueFrom(
      await interceptor.intercept(
        context({ 'idempotency-key': 'abc-123' }),
        next,
      ),
    );
    expect(result).toEqual({ id: 'inv-1' });
    expect(handle).not.toHaveBeenCalled();
    expect(setHeader).toHaveBeenCalledWith('Idempotent-Replayed', 'true');
  });

  it('releases the key when the handler fails, so the client can retry', async () => {
    service.claim.mockResolvedValue({ kind: 'claimed', id: 'k1' });
    const failing: CallHandler = {
      handle: () => throwError(() => new Error('boom')),
    };
    await expect(
      lastValueFrom(
        await interceptor.intercept(
          context({ 'idempotency-key': 'abc-123' }),
          failing,
        ),
      ),
    ).rejects.toThrow('boom');
    expect(service.release).toHaveBeenCalledWith('k1');
  });

  it('still returns the created resource if storing the response fails', async () => {
    service.claim.mockResolvedValue({ kind: 'claimed', id: 'k1' });
    service.complete.mockRejectedValueOnce(new Error('db down'));
    const result = await lastValueFrom(
      await interceptor.intercept(
        context({ 'idempotency-key': 'abc-123' }),
        handler().next,
      ),
    );
    expect(result).toEqual({ id: 'inv-1' });
    expect(service.release).not.toHaveBeenCalled();
  });
});
