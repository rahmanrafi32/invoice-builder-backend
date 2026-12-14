import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Invoice } from './entities/invoice.entity';
import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { QueryInvoicesDto } from './dto/query-invoices.dto';
import { InvoiceResponseDto } from './dto/invoice-response.dto';
import { InvoicePdfService } from './invoice-pdf.service';
import {
  calculateInvoiceTotals,
  computeInvoiceDates,
  normalizeMonth,
} from './invoice.utils';
import {
  CloudinaryService,
  StoredFile,
} from '../cloudinary/cloudinary.service';
import { ClientsService } from '../clients/clients.service';
import { User } from '../users/entities/user.entity';
import { PaginatedResponseDto } from '../common/dto/paginated-response.dto';
import { MessageResponseDto } from '../common/dto/message-response.dto';
import { escapeLike } from '../common/utils/sql.utils';
import {
  detectPaymentAdviceFormat,
  PAYMENT_ADVICE_FOLDER,
  type UploadedFileData,
} from './payment-advice';

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(
    @InjectRepository(Invoice)
    private readonly invoicesRepository: Repository<Invoice>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly clientsService: ClientsService,
    private readonly cloudinaryService: CloudinaryService,
    private readonly invoicePdfService: InvoicePdfService,
  ) {}

  async create(user: User, dto: CreateInvoiceDto): Promise<InvoiceResponseDto> {
    const client = await this.clientsService.findOne(user.id, dto.clientId);
    const month = normalizeMonth(dto.month);
    const { issueDate, dueDate } = computeInvoiceDates(
      month,
      user.defaultPaymentTermsDays,
    );

    const invoice = await this.dataSource.transaction(async (manager) => {
      // Lock the user row so concurrent requests cannot allocate the same number.
      await manager.getRepository(User).findOne({
        where: { id: user.id },
        lock: { mode: 'pessimistic_write' },
      });

      const result = await manager
        .getRepository(Invoice)
        .createQueryBuilder('invoice')
        .select('COALESCE(MAX(invoice.invoiceNumber), 0)', 'max')
        .where('invoice.userId = :userId', { userId: user.id })
        .getRawOne<{ max: string | number }>();

      return manager.getRepository(Invoice).save(
        manager.getRepository(Invoice).create({
          invoiceNumber: Number(result?.max ?? 0) + 1,
          userId: user.id,
          clientId: client.id,
          month,
          issueDate,
          dueDate,
          amount: dto.amount,
          currency: dto.currency ?? user.defaultCurrency,
          taxPercentage: dto.taxPercentage ?? null,
          notes: dto.notes ?? null,
        }),
      );
    });

    let stored: StoredFile | undefined;
    try {
      const pdf = await this.invoicePdfService.render(invoice, user, client);
      stored = await this.cloudinaryService.uploadPdf(
        pdf,
        this.pdfFileName(user, invoice),
      );
      invoice.pdfPath = stored.publicId;
      invoice.pdfDeliveryType = stored.deliveryType;
      await this.invoicesRepository.update(invoice.id, {
        pdfPath: stored.publicId,
        pdfDeliveryType: stored.deliveryType,
      });
    } catch (error) {
      this.logger.error(
        `PDF generation/upload failed for invoice ${invoice.id}`,
        error instanceof Error ? error.stack : String(error),
      );
      // Compensate: an invoice without its PDF is not useful to the user.
      await this.invoicesRepository.delete(invoice.id);
      if (stored) {
        await this.cloudinaryService
          .deleteFile(stored)
          .catch((cleanupError: unknown) =>
            this.logger.warn(
              `Could not remove orphaned PDF ${stored?.publicId}: ${String(cleanupError)}`,
            ),
          );
      }
      throw new InternalServerErrorException(
        'Failed to generate the invoice PDF',
      );
    }

    // Built from in-memory state: re-reading could hit a lagging read replica.
    invoice.client = client;
    return this.toResponse(invoice);
  }

  async findAll(
    userId: string,
    query: QueryInvoicesDto,
  ): Promise<PaginatedResponseDto<InvoiceResponseDto>> {
    const qb = this.invoicesRepository
      .createQueryBuilder('invoice')
      .innerJoinAndSelect('invoice.client', 'client')
      .where('invoice.userId = :userId', { userId });

    if (query.search) {
      qb.andWhere('client.name ILIKE :search', {
        search: `%${escapeLike(query.search)}%`,
      });
    }
    if (query.clientId) {
      qb.andWhere('invoice.clientId = :clientId', { clientId: query.clientId });
    }
    if (query.month) {
      // LEFT(..., 7) also matches legacy rows stored as YYYY-MM-DD.
      qb.andWhere('LEFT(invoice.month, 7) = :month', {
        month: normalizeMonth(query.month),
      });
    }

    const [invoices, total] = await qb
      .orderBy('invoice.invoiceNumber', 'DESC')
      .skip(query.skip)
      .take(query.limit)
      .getManyAndCount();

    return PaginatedResponseDto.of(
      invoices.map((invoice) => this.toResponse(invoice)),
      total,
      query,
    );
  }

  async findOne(userId: string, id: string): Promise<InvoiceResponseDto> {
    return this.toResponse(await this.findEntity(userId, id));
  }

  async remove(userId: string, id: string): Promise<MessageResponseDto> {
    const invoice = await this.findEntity(userId, id);
    await this.invoicesRepository.delete(invoice.id);

    // Best effort: the invoice is already gone; an orphaned file is only logged.
    if (invoice.pdfPath) {
      await this.deleteFileQuietly(
        { publicId: invoice.pdfPath, deliveryType: invoice.pdfDeliveryType },
        `PDF of invoice ${invoice.id}`,
      );
    }
    if (invoice.paymentAdvicePath) {
      await this.deleteFileQuietly(
        { publicId: invoice.paymentAdvicePath, deliveryType: 'authenticated' },
        `payment advice of invoice ${invoice.id}`,
      );
    }

    return {
      message: `Invoice #${invoice.invoiceNumber} deleted successfully`,
    };
  }

  /**
   * Marks the invoice as paid on `paidDate` (`YYYY-MM-DD`, default today),
   * storing the optional payment advice (PDF, JPEG, PNG or WebP) as a private
   * file. 400 for an invalid or future date, 409 if it is already paid.
   */
  async markPaid(
    userId: string,
    id: string,
    paidDate?: string,
    paymentAdvice?: UploadedFileData,
  ): Promise<InvoiceResponseDto> {
    const paidAt = this.resolvePaidDate(paidDate);
    const invoice = await this.findEntity(userId, id);
    if (invoice.paidAt) {
      throw new ConflictException('Invoice is already marked as paid');
    }

    let stored: StoredFile | undefined;
    if (paymentAdvice) {
      const format = detectPaymentAdviceFormat(paymentAdvice.buffer);
      if (!format) {
        throw new UnsupportedMediaTypeException(
          'Payment advice must be a PDF, JPEG, PNG or WebP file',
        );
      }
      try {
        stored = await this.cloudinaryService.uploadFile(paymentAdvice.buffer, {
          fileName: `${invoice.id}_${Date.now()}`,
          folder: PAYMENT_ADVICE_FOLDER,
          format,
        });
      } catch (error) {
        this.logger.error(
          `Payment advice upload failed for invoice ${invoice.id}`,
          error instanceof Error ? error.stack : String(error),
        );
        throw new InternalServerErrorException(
          'Failed to upload the payment advice',
        );
      }
    }

    // Conditional on the primary: a concurrent request may have won the race
    // (the check above read the replica).
    const { affected } = await this.invoicesRepository
      .createQueryBuilder()
      .update(Invoice)
      .set({ paidAt, paymentAdvicePath: stored?.publicId ?? null })
      .where('id = :id AND "userId" = :userId AND "paidAt" IS NULL', {
        id: invoice.id,
        userId,
      })
      .execute();
    if (!affected) {
      if (stored) {
        await this.deleteFileQuietly(
          stored,
          `payment advice ${stored.publicId}`,
        );
      }
      throw new ConflictException('Invoice is already marked as paid');
    }

    // Built from in-memory state: re-reading could hit a lagging read replica.
    invoice.paidAt = paidAt;
    invoice.paymentAdvicePath = stored?.publicId ?? null;
    return this.toResponse(invoice);
  }

  /** Undoes `markPaid`: clears the payment date and deletes the payment advice. */
  async markUnpaid(userId: string, id: string): Promise<InvoiceResponseDto> {
    const invoice = await this.findEntity(userId, id);

    // Locked on the primary, so the advice path read is the one being cleared.
    const advicePath = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(Invoice);
      const current = await repository.findOne({
        where: { id: invoice.id, userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!current) {
        throw new NotFoundException(`Invoice with ID ${id} not found`);
      }
      if (!current.paidAt) {
        throw new ConflictException('Invoice is not marked as paid');
      }
      await repository.update(current.id, {
        paidAt: null,
        paymentAdvicePath: null,
      });
      return current.paymentAdvicePath;
    });

    if (advicePath) {
      await this.deleteFileQuietly(
        { publicId: advicePath, deliveryType: 'authenticated' },
        `payment advice of invoice ${invoice.id}`,
      );
    }

    invoice.paidAt = null;
    invoice.paymentAdvicePath = null;
    return this.toResponse(invoice);
  }

  /**
   * Validates a `YYYY-MM-DD` payment date, defaulting to today (UTC). Dates up
   * to one day past today's UTC date are accepted: it may already be tomorrow
   * in the user's time zone.
   */
  private resolvePaidDate(paidDate?: string): string {
    const utcDate = (time: number) => new Date(time).toISOString().slice(0, 10);
    if (!paidDate) return utcDate(Date.now());

    const [year, month, day] = paidDate.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      throw new BadRequestException(`${paidDate} is not a valid date`);
    }
    // Both are `YYYY-MM-DD`, so they compare as strings.
    if (paidDate > utcDate(Date.now() + 24 * 60 * 60 * 1000)) {
      throw new BadRequestException('The payment date cannot be in the future');
    }
    return paidDate;
  }

  /** Deletes a Cloudinary file; a failure leaves an orphaned file and is only logged. */
  private async deleteFileQuietly(
    file: StoredFile,
    description: string,
  ): Promise<void> {
    await this.cloudinaryService
      .deleteFile(file)
      .catch((error: unknown) =>
        this.logger.warn(
          `Could not delete ${description} (${file.publicId}): ${String(error)}`,
        ),
      );
  }

  private async findEntity(userId: string, id: string): Promise<Invoice> {
    const invoice = await this.invoicesRepository.findOne({
      where: { id, userId },
      relations: { client: true },
    });
    if (!invoice) {
      throw new NotFoundException(`Invoice with ID ${id} not found`);
    }
    return invoice;
  }

  private pdfFileName(user: User, invoice: Invoice): string {
    const prefix = user.invoicePrefix.replace(/[^A-Za-z0-9_-]/g, '_');
    return `${prefix}-${invoice.invoiceNumber}_${invoice.month}_${invoice.id}`;
  }

  /** `2026-12` -> `December_2026`; undefined for an unexpected stored value. */
  private monthLabel(invoice: Invoice): string | undefined {
    const [year, month] = invoice.month.split('-').map(Number);
    if (!Number.isInteger(year) || !(month >= 1 && month <= 12)) {
      return undefined;
    }
    const monthName = new Date(Date.UTC(year, month - 1)).toLocaleString(
      'en-US',
      { month: 'long', timeZone: 'UTC' },
    );
    return `${monthName}_${year}`;
  }

  /**
   * Name a file is saved under, e.g. `inv_December_2026.pdf`; undefined keeps
   * Cloudinary's default name. `publicId` supplies the extension.
   */
  private saveName(
    prefix: string,
    invoice: Invoice,
    publicId: string,
  ): string | undefined {
    const label = this.monthLabel(invoice);
    const extension = /\.([a-z0-9]+)$/i.exec(publicId)?.[1] ?? 'pdf';
    return label && `${prefix}_${label}.${extension}`;
  }

  private toResponse(invoice: Invoice): InvoiceResponseDto {
    const links = invoice.pdfPath
      ? this.cloudinaryService.getFileLinks(
          {
            publicId: invoice.pdfPath,
            deliveryType: invoice.pdfDeliveryType,
          },
          this.saveName('inv', invoice, invoice.pdfPath),
        )
      : null;
    const adviceLinks = invoice.paymentAdvicePath
      ? this.cloudinaryService.getFileLinks(
          {
            publicId: invoice.paymentAdvicePath,
            deliveryType: 'authenticated',
          },
          this.saveName('payment_advice', invoice, invoice.paymentAdvicePath),
        )
      : null;
    const { taxAmount, totalAmount } = calculateInvoiceTotals(
      invoice.amount,
      invoice.taxPercentage,
    );
    return {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      month: invoice.month,
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      amount: invoice.amount,
      currency: invoice.currency,
      taxPercentage: invoice.taxPercentage,
      taxAmount,
      totalAmount,
      notes: invoice.notes,
      clientId: invoice.clientId,
      clientName: invoice.client?.name,
      client: invoice.client,
      pdfPath: invoice.pdfPath,
      pdfPreviewUrl: links?.previewUrl ?? null,
      pdfDownloadUrl: links?.downloadUrl ?? null,
      pdfUrlExpiresAt: links?.expiresAt ?? null,
      paidAt: invoice.paidAt,
      paymentAdvice: adviceLinks,
      createdAt: invoice.createdAt,
      updatedAt: invoice.updatedAt,
    };
  }
}
