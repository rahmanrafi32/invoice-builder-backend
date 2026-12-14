import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The payment date is chosen by the user and has no time of day: store it as a
 * DATE (`YYYY-MM-DD`), like `issueDate` and `dueDate`.
 */
export class InvoicePaidAtDate1796875200000 implements MigrationInterface {
  name = 'InvoicePaidAtDate1796875200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "invoice" ALTER COLUMN "paidAt" TYPE date USING ("paidAt" AT TIME ZONE 'UTC')::date`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "invoice" ALTER COLUMN "paidAt" TYPE TIMESTAMP WITH TIME ZONE USING ("paidAt"::timestamp AT TIME ZONE 'UTC')`,
    );
  }
}
