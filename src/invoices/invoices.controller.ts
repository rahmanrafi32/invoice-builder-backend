import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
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
