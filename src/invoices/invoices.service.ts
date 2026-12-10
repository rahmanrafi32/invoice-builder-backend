import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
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

    if (invoice.pdfPath) {
      // Best effort: the invoice is already gone; an orphaned file is only logged.
      await this.cloudinaryService
        .deleteFile({
          publicId: invoice.pdfPath,
          deliveryType: invoice.pdfDeliveryType,
        })
        .catch((error: unknown) =>
          this.logger.warn(
            `Could not delete PDF ${invoice.pdfPath} for invoice ${invoice.id}: ${String(error)}`,
          ),
        );
    }

    return {
      message: `Invoice #${invoice.invoiceNumber} deleted successfully`,
    };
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

  /** Name the PDF is saved under, e.g. `inv_December_2026.pdf`. */
  private pdfSaveName(invoice: Invoice): string | undefined {
    const [year, month] = invoice.month.split('-').map(Number);
    if (!Number.isInteger(year) || !(month >= 1 && month <= 12)) {
      return undefined; // unexpected stored value: keep Cloudinary's default
    }
    const monthName = new Date(Date.UTC(year, month - 1)).toLocaleString(
      'en-US',
      { month: 'long', timeZone: 'UTC' },
    );
    return `inv_${monthName}_${year}.pdf`;
  }

  private toResponse(invoice: Invoice): InvoiceResponseDto {
    const links = invoice.pdfPath
      ? this.cloudinaryService.getFileLinks(
          {
            publicId: invoice.pdfPath,
            deliveryType: invoice.pdfDeliveryType,
          },
          this.pdfSaveName(invoice),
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
      createdAt: invoice.createdAt,
      updatedAt: invoice.updatedAt,
    };
  }
}
