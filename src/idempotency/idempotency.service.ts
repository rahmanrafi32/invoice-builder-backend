import {
  ConflictException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

export type ClaimResult =
  | { kind: 'claimed'; id: string }
  | { kind: 'replay'; body: unknown };

/** Keys (and their stored responses) are kept for 24 hours, like Stripe. */
const KEY_TTL = `interval '24 hours'`;
/** A "processing" key older than this belongs to a crashed request and may be reclaimed. */
const STALE_PROCESSING = `interval '5 minutes'`;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Implements the Idempotency-Key pattern. All statements run on the primary
 * database (transactions and raw writes never go to a read replica), so a
 * concurrent duplicate always sees the first request's row.
 */
@Injectable()
export class IdempotencyService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IdempotencyService.name);
  private cleanupTimer?: NodeJS.Timeout;

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  onModuleInit(): void {
    this.cleanupTimer = setInterval(() => {
      this.purgeExpired().catch((error: unknown) =>
        this.logger.warn(`Idempotency key cleanup failed: ${String(error)}`),
      );
    }, CLEANUP_INTERVAL_MS);
    this.cleanupTimer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.cleanupTimer);
  }

  /**
   * Atomically reserves `key` for this request, or returns the stored response
   * of the request that already completed with it.
   * @throws ConflictException while the first request is still in progress.
   * @throws UnprocessableEntityException if the key was used with a different payload.
   */
  claim(
    userId: string,
    key: string,
    requestHash: string,
  ): Promise<ClaimResult> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query(
        `DELETE FROM "idempotency_key"
         WHERE "userId" = $1 AND "key" = $2
           AND ("createdAt" < now() - ${KEY_TTL}
                OR ("status" = 'processing' AND "createdAt" < now() - ${STALE_PROCESSING}))`,
        [userId, key],
      );

      // ON CONFLICT waits for a concurrent insert of the same key to finish.
      const inserted = await manager.query(
        `INSERT INTO "idempotency_key" ("userId", "key", "requestHash")
         VALUES ($1, $2, $3)
         ON CONFLICT ("userId", "key") DO NOTHING
         RETURNING "id"`,
        [userId, key, requestHash],
      );
      if (inserted.length > 0) return { kind: 'claimed', id: inserted[0].id };

      const [existing] = await manager.query(
        `SELECT "requestHash", "status", "responseBody"
         FROM "idempotency_key" WHERE "userId" = $1 AND "key" = $2`,
        [userId, key],
      );

      if (!existing || existing.status !== 'completed') {
        throw new ConflictException(
          'A request with this Idempotency-Key is still being processed',
        );
      }
      if (existing.requestHash !== requestHash) {
        throw new UnprocessableEntityException(
          'This Idempotency-Key was already used with a different request',
        );
      }
      return { kind: 'replay', body: existing.responseBody };
    });
  }

  async complete(id: string, responseBody: unknown): Promise<void> {
    await this.dataSource.query(
      `UPDATE "idempotency_key" SET "status" = 'completed', "responseBody" = $2 WHERE "id" = $1`,
      [id, JSON.stringify(responseBody ?? null)],
    );
  }

  /** Frees the key after a failed request, so the client can retry with it. */
  async release(id: string): Promise<void> {
    await this.dataSource.query(
      `DELETE FROM "idempotency_key" WHERE "id" = $1`,
      [id],
    );
  }

  async purgeExpired(): Promise<void> {
    await this.dataSource.query(
      `DELETE FROM "idempotency_key" WHERE "createdAt" < now() - ${KEY_TTL}`,
    );
  }
}
