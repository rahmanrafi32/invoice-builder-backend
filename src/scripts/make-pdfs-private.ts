/**
 * One-off migration: converts invoice PDFs uploaded before PDFs became private
 * (Cloudinary type `upload`, publicly reachable) into `authenticated` files that
 * are only reachable through signed, expiring links. Old public URLs stop working
 * (the CDN cache is purged).
 *
 * Safe to re-run: already converted files are detected and only the DB row is fixed.
 *
 *   npm run build && npm run pdf:make-private -- --dry-run
 *   npm run pdf:make-private
 */
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource, IsNull, MoreThan, Not } from 'typeorm';
import { AppModule } from '../app.module';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { Invoice } from '../invoices/entities/invoice.entity';

const BATCH_SIZE = 50;

async function main(): Promise<number> {
  const dryRun = process.argv.includes('--dry-run');
  const logger = new Logger('MakePdfsPrivate');
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['log', 'warn', 'error'],
  });

  try {
    const invoices = app.get(DataSource).getRepository(Invoice);
    const cloudinary = app.get(CloudinaryService);
    let lastId = '00000000-0000-0000-0000-000000000000';
    let converted = 0;
    let failed = 0;

    for (;;) {
      // Keyset pagination: rows that fail are skipped instead of re-read forever.
      const batch = await invoices.find({
        select: { id: true, pdfPath: true },
        where: {
          id: MoreThan(lastId),
          pdfDeliveryType: 'upload',
          pdfPath: Not(IsNull()),
        },
        order: { id: 'ASC' },
        take: BATCH_SIZE,
      });
      if (batch.length === 0) break;
      lastId = batch[batch.length - 1].id;

      for (const invoice of batch) {
        const pdfPath = invoice.pdfPath!;
        if (dryRun) {
          logger.log(
            `[dry-run] would make private: ${invoice.id} (${pdfPath})`,
          );
          converted++;
          continue;
        }
        try {
          let publicId: string;
          if (
            await cloudinary.exists({
              publicId: pdfPath,
              deliveryType: 'upload',
            })
          ) {
            publicId = (await cloudinary.makePrivate(pdfPath)).publicId;
          } else if (
            await cloudinary.exists({
              publicId: pdfPath,
              deliveryType: 'authenticated',
            })
          ) {
            publicId = pdfPath; // converted by an earlier, interrupted run
          } else {
            throw new Error('file not found in Cloudinary');
          }
          await invoices.update(invoice.id, {
            pdfPath: publicId,
            pdfDeliveryType: 'authenticated',
          });
          converted++;
        } catch (error) {
          failed++;
          logger.error(`Invoice ${invoice.id} (${pdfPath}): ${String(error)}`);
        }
      }
      logger.log(`Progress: ${converted} converted, ${failed} failed`);
    }

    logger.log(
      `${dryRun ? '[dry-run] ' : ''}Done: ${converted} converted, ${failed} failed`,
    );
    return failed > 0 ? 1 : 0;
  } finally {
    await app.close();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    new Logger('MakePdfsPrivate').error(error);
    process.exit(1);
  });
