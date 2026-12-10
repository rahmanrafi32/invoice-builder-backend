import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsUUID, Matches } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { MONTH_PATTERN } from '../invoice.utils';

const emptyToUndefined = ({ value }: { value: unknown }) =>
  value === '' ? undefined : value;

export class QueryInvoicesDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Filter by billing month (`YYYY-MM`)',
    example: '2025-04',
  })
  @Transform(emptyToUndefined)
  @Matches(MONTH_PATTERN, {
    message: 'month must be in YYYY-MM or YYYY-MM-DD format',
  })
  @IsOptional()
  month?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Filter by client' })
  @Transform(emptyToUndefined)
  @IsUUID()
  @IsOptional()
  clientId?: string;
}
