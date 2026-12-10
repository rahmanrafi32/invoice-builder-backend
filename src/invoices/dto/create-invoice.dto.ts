import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsISO4217CurrencyCode,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MONTH_PATTERN } from '../invoice.utils';

export class CreateInvoiceDto {
  @ApiProperty({
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @IsUUID()
  clientId: string;

  @ApiProperty({ example: 5000, minimum: 0.01, maximum: 99_999_999.99 })
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @IsPositive()
  @Max(99_999_999.99) // fits NUMERIC(10,2)
  amount: number;

  @ApiProperty({
    description:
      'Billing month: `YYYY-MM` (a full `YYYY-MM-DD` date is also accepted)',
    example: '2025-04',
  })
  @Matches(MONTH_PATTERN, {
    message: 'month must be in YYYY-MM or YYYY-MM-DD format',
  })
  month: string;

  @ApiPropertyOptional({
    description: 'ISO 4217 code. Defaults to the user default currency.',
    example: 'USD',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsISO4217CurrencyCode()
  @IsOptional()
  currency?: string;

  @ApiPropertyOptional({ example: 10, minimum: 0, maximum: 100 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  @IsOptional()
  taxPercentage?: number;

  @ApiPropertyOptional({
    example: 'Professional consulting services for Q1 2025',
  })
  @IsString()
  @MaxLength(2000)
  @IsOptional()
  notes?: string;
}
