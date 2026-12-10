import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { instanceToPlain } from 'class-transformer';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { catchError, concatMap, from, Observable, of } from 'rxjs';
import { IdempotencyService } from './idempotency.service';
import type { User } from '../users/entities/user.entity';

export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';
export const IDEMPOTENT_REPLAYED_HEADER = 'Idempotent-Replayed';
const KEY_PATTERN = /^[\x21-\x7E]{1,255}$/; // printable ASCII, e.g. a UUID

/**
 * When a request carries an `Idempotency-Key` header, the first response is
 * stored and replayed for retries with the same key (for 24 hours), so a double
 * click or a network retry cannot create a duplicate. Requests without the
 * header behave exactly as before.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly logger = new Logger(IdempotencyInterceptor.name);

  constructor(private readonly idempotency: IdempotencyService) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const key = request.header(IDEMPOTENCY_KEY_HEADER);
    const user = request.user as User | undefined;

    if (key === undefined || !user) return next.handle();
    if (!KEY_PATTERN.test(key)) {
      throw new BadRequestException(
        `${IDEMPOTENCY_KEY_HEADER} must be 1-255 printable ASCII characters`,
      );
    }

    const requestHash = createHash('sha256')
      .update(
        `${request.method} ${request.originalUrl} ${JSON.stringify(request.body ?? null)}`,
      )
      .digest('hex');

    const claim = await this.idempotency.claim(user.id, key, requestHash);
    if (claim.kind === 'replay') {
      http
        .getResponse<Response>()
        .setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
      return of(claim.body);
    }

    return next.handle().pipe(
      concatMap(async (body: unknown) => {
        try {
          await this.idempotency.complete(claim.id, instanceToPlain(body));
        } catch (error) {
          // The resource exists; do not fail the request. The key goes stale
          // after a few minutes and can then be reused.
          this.logger.warn(
            `Could not store idempotent response: ${String(error)}`,
          );
        }
        return body;
      }),
      catchError((error: unknown) =>
        from(this.releaseAndRethrow(claim.id, error)),
      ),
    );
  }

  /** Frees the key (best effort) and surfaces the handler's original error. */
  private async releaseAndRethrow(id: string, error: unknown): Promise<never> {
    try {
      await this.idempotency.release(id);
    } catch (releaseError) {
      this.logger.warn(
        `Could not release idempotency key: ${String(releaseError)}`,
      );
    }
    throw error;
  }
}
