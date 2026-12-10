import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateClientDto {
  @ApiProperty({ example: 'Acme Corporation' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @ApiProperty({ example: 'contact@acme.com' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiPropertyOptional({ example: '+1-555-0123' })
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  @IsOptional()
  phone?: string;

  @ApiProperty({ example: '456 Business Boulevard, Floor 5' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  address: string;

  @ApiPropertyOptional({ example: 'Los Angeles' })
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  @IsOptional()
  city?: string;

  @ApiPropertyOptional({ example: 'USA' })
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  @IsOptional()
  country?: string;

  @ApiPropertyOptional({ example: '12-3456789' })
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  @IsOptional()
  taxId?: string;

  @ApiPropertyOptional({ example: 'https://acme.com' })
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  @IsOptional()
  website?: string;
}
