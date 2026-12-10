import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * PDFs are now uploaded as private (`authenticated`) Cloudinary files and served
 * through signed, expiring links. Existing rows point at public (`upload`) files,
 * so they are backfilled as such until `npm run pdf:make-private` converts them.
 */
export class AddPdfDeliveryType1796864400000 implements MigrationInterface {
  name = 'AddPdfDeliveryType1796864400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "invoice" ADD COLUMN "pdfDeliveryType" character varying(20) NOT NULL DEFAULT 'upload'`,
    );
    await queryRunner.query(
      `ALTER TABLE "invoice" ALTER COLUMN "pdfDeliveryType" SET DEFAULT 'authenticated'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "invoice" DROP COLUMN "pdfDeliveryType"`,
    );
  }
}
