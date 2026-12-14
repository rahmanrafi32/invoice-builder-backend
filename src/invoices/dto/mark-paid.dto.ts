import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, Matches } from 'class-validator';

/** `YYYY-MM-DD` */
export const DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Text fields of the multipart `POST /invoices/:id/payment` request. */
export class MarkPaidDto {
  @ApiPropertyOptional({
    description:
      'Payment date (`YYYY-MM-DD`); defaults to today. Cannot be in the future.',
    example: '2026-12-14',
  })
  @Transform(({ value }: { value: unknown }) =>
    value === '' ? undefined : value,
  )
  @Matches(DATE_PATTERN, {
    message: 'paidAt must be a date in YYYY-MM-DD format',
  })
  @IsOptional()
  paidAt?: string;
}
