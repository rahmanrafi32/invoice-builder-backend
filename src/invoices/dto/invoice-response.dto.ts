import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Client } from '../../clients/entities/client.entity';

export class FileLinksDto {
  @ApiProperty({ description: 'Signed link that opens the file inline' })
  previewUrl: string;

  @ApiProperty({ description: 'Signed link that downloads the file' })
  downloadUrl: string;

  @ApiPropertyOptional({
    nullable: true,
    type: Date,
    description:
      'When the links expire. Fetch the invoice again for fresh links.',
  })
  expiresAt: Date | null;
}

export class InvoiceResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 1 })
  invoiceNumber: number;

  @ApiProperty({ example: '2025-04' })
  month: string;

  @ApiProperty({ example: '2025-04-30' })
  issueDate: string;

  @ApiProperty({ example: '2025-05-07' })
  dueDate: string;

  @ApiProperty({ example: 5000 })
  amount: number;

  @ApiProperty({ example: 'USD' })
  currency: string;

  @ApiPropertyOptional({ example: 10, nullable: true, type: Number })
  taxPercentage: number | null;

  @ApiProperty({ example: 500, description: 'amount x taxPercentage' })
  taxAmount: number;

  @ApiProperty({ example: 5500, description: 'amount + taxAmount' })
  totalAmount: number;

  @ApiPropertyOptional({ nullable: true, type: String })
  notes: string | null;

  @ApiProperty({ format: 'uuid' })
  clientId: string;

  @ApiProperty({ example: 'Acme Corporation' })
  clientName: string;

  @ApiProperty({ type: () => Client })
  client: Client;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Cloudinary public_id',
  })
  pdfPath: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description:
      'Signed link that opens the PDF inline; expires at pdfUrlExpiresAt',
  })
  pdfPreviewUrl: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description:
      'Signed link that downloads the PDF; expires at pdfUrlExpiresAt',
  })
  pdfDownloadUrl: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Date,
    description:
      'When the PDF links expire. Fetch the invoice again for fresh links.',
  })
  pdfUrlExpiresAt: Date | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '2026-12-14',
    description: 'Date the invoice was paid (`YYYY-MM-DD`); null while unpaid',
  })
  paidAt: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: () => FileLinksDto,
    description:
      'Signed links to the payment advice uploaded when marking the invoice as paid',
  })
  paymentAdvice: FileLinksDto | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
