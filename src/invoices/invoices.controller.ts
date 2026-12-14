import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { Idempotent } from '../idempotency/idempotent.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { PaginatedResponseDto } from '../common/dto/paginated-response.dto';
import { MessageResponseDto } from '../common/dto/message-response.dto';
import { User } from '../users/entities/user.entity';
import { InvoicesService } from './invoices.service';
import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { QueryInvoicesDto } from './dto/query-invoices.dto';
import { InvoiceResponseDto } from './dto/invoice-response.dto';
import { MarkPaidDto } from './dto/mark-paid.dto';
import {
  PAYMENT_ADVICE_FIELD,
  PAYMENT_ADVICE_MAX_BYTES,
  type UploadedFileData,
} from './payment-advice';

@ApiTags('Invoices')
@ApiBearerAuth('jwt')
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoicesService: InvoicesService) {}

  @Post()
  @Idempotent()
  @ApiOperation({
    summary: 'Create an invoice',
    description:
      'Allocates the next invoice number, renders the PDF and uploads it to Cloudinary.',
  })
  @ApiCreatedResponse({ type: InvoiceResponseDto })
  @ApiNotFoundResponse({ description: 'Client not found' })
  @ApiInternalServerErrorResponse({
    description: 'PDF generation or upload failed',
  })
  create(
    @CurrentUser() user: User,
    @Body() dto: CreateInvoiceDto,
  ): Promise<InvoiceResponseDto> {
    return this.invoicesService.create(user, dto);
  }

  @Get()
  @ApiOperation({
    summary:
      'List invoices (paginated; filter by month, client or client name)',
  })
  findAll(
    @CurrentUser('id') userId: string,
    @Query() query: QueryInvoicesDto,
  ): Promise<PaginatedResponseDto<InvoiceResponseDto>> {
    return this.invoicesService.findAll(userId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get an invoice' })
  @ApiOkResponse({ type: InvoiceResponseDto })
  @ApiNotFoundResponse()
  findOne(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InvoiceResponseDto> {
    return this.invoicesService.findOne(userId, id);
  }

  @Post(':id/payment')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor(PAYMENT_ADVICE_FIELD, {
      limits: { fileSize: PAYMENT_ADVICE_MAX_BYTES, files: 1, fields: 1 },
    }),
  )
  @ApiOperation({
    summary: 'Mark an invoice as paid',
    description:
      'Records the payment date (`paidAt`, `YYYY-MM-DD`; today when omitted, never in the future). Optionally attach the payment advice (PDF, JPEG, PNG or WebP, at most 10 MB) as multipart/form-data; it is stored as a private file.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    required: false,
    schema: {
      type: 'object',
      properties: {
        paidAt: { type: 'string', format: 'date', example: '2026-12-14' },
        [PAYMENT_ADVICE_FIELD]: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOkResponse({ type: InvoiceResponseDto })
  @ApiNotFoundResponse()
  @ApiBadRequestResponse({ description: 'Invalid or future payment date' })
  @ApiConflictResponse({ description: 'Invoice is already marked as paid' })
  @ApiPayloadTooLargeResponse({ description: 'File larger than 10 MB' })
  @ApiUnsupportedMediaTypeResponse({
    description: 'File is not a PDF, JPEG, PNG or WebP',
  })
  @ApiInternalServerErrorResponse({ description: 'Upload failed' })
  markPaid(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkPaidDto,
    @UploadedFile() paymentAdvice?: UploadedFileData,
  ): Promise<InvoiceResponseDto> {
    return this.invoicesService.markPaid(userId, id, dto.paidAt, paymentAdvice);
  }

  @Delete(':id/payment')
  @ApiOperation({
    summary: 'Mark an invoice as unpaid',
    description:
      'Clears the payment date and deletes the uploaded payment advice.',
  })
  @ApiOkResponse({ type: InvoiceResponseDto })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'Invoice is not marked as paid' })
  markUnpaid(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InvoiceResponseDto> {
    return this.invoicesService.markUnpaid(userId, id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete an invoice and its PDF' })
  @ApiOkResponse({ type: MessageResponseDto })
  @ApiNotFoundResponse()
  remove(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MessageResponseDto> {
    return this.invoicesService.remove(userId, id);
  }
}
