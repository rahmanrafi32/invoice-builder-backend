import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Invoices can be marked as paid: `paidAt` records when, and
 * `paymentAdvicePath` the Cloudinary public_id of the optional payment advice
 * (always a private, `authenticated` file).
 */
export class AddInvoicePayment1796871600000 implements MigrationInterface {
  name = 'AddInvoicePayment1796871600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "invoice" ADD COLUMN "paidAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "invoice" ADD COLUMN "paymentAdvicePath" character varying`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "invoice" DROP COLUMN "paymentAdvicePath"`,
    );
    await queryRunner.query(`ALTER TABLE "invoice" DROP COLUMN "paidAt"`);
  }
}
