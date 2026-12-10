import { MigrationInterface, QueryRunner } from 'typeorm';

/** Stores Idempotency-Key results so retried POSTs do not create duplicates. */
export class CreateIdempotencyKey1796868000000 implements MigrationInterface {
  name = 'CreateIdempotencyKey1796868000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "idempotency_key" (
        "id"           uuid                     NOT NULL DEFAULT uuid_generate_v4(),
        "userId"       uuid                     NOT NULL,
        "key"          character varying(255)   NOT NULL,
        "requestHash"  character(64)            NOT NULL,
        "status"       character varying(20)    NOT NULL DEFAULT 'processing',
        "responseBody" jsonb,
        "createdAt"    TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_idempotency_key_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_idempotency_key_userId_key" UNIQUE ("userId", "key"),
        CONSTRAINT "FK_idempotency_key_userId" FOREIGN KEY ("userId")
          REFERENCES "user" ("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_idempotency_key_createdAt" ON "idempotency_key" ("createdAt")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "idempotency_key"`);
  }
}
