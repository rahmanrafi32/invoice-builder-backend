import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsISO4217CurrencyCode,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsStrongPassword,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export const STRONG_PASSWORD_OPTIONS = {
  minLength: 8,
  minLowercase: 1,
  minUppercase: 1,
  minNumbers: 1,
  minSymbols: 1,
};
export const STRONG_PASSWORD_MESSAGE =
  'Password must be at least 8 characters and contain an uppercase letter, a lowercase letter, a number and a special character';

export class RegisterDto {
  @ApiProperty({ example: 'john@example.com' })
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({
    example: 'SecurePass123!',
    description: STRONG_PASSWORD_MESSAGE,
    minLength: 8,
  })
  @IsStrongPassword(STRONG_PASSWORD_OPTIONS, {
    message: STRONG_PASSWORD_MESSAGE,
  })
  @MaxLength(72) // bcrypt only uses the first 72 bytes
  password: string;

  @ApiProperty({ example: 'John Doe' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  // ---------- Sender details ----------
  @ApiProperty({ description: 'Sender/company name', example: 'John Doe LLC' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  senderName: string;

  @ApiProperty({ example: 'billing@johndoe.com' })
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(255)
  senderEmail: string;

  @ApiPropertyOptional({ example: '+1-555-0123' })
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  @IsOptional()
  senderPhone?: string;

  @ApiProperty({ example: '123 Main Street, Suite 100' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  senderAddress: string;

  @ApiPropertyOptional({ example: 'New York' })
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  @IsOptional()
  senderCity?: string;

  @ApiPropertyOptional({ example: 'USA' })
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  @IsOptional()
  senderCountry?: string;

  @ApiPropertyOptional({ example: '12-3456789' })
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  @IsOptional()
  senderTaxId?: string;

  // ---------- Bank details ----------
  @ApiProperty({ example: 'Chase Bank' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  bankName: string;

  @ApiProperty({ example: '9876543210' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  accountNumber: string;

  @ApiProperty({ example: 'John Doe' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  accountHolderName: string;

  @ApiPropertyOptional({ example: '021000021' })
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  @IsOptional()
  routingCode?: string;

  @ApiPropertyOptional({ example: 'CHASUS33' })
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  @IsOptional()
  swiftCode?: string;

  @ApiPropertyOptional({ example: 'Main Branch' })
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  @IsOptional()
  branchName?: string;

  // ---------- Invoice settings ----------
  @ApiPropertyOptional({ example: 'INV', default: 'INV' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  @IsOptional()
  invoicePrefix?: string;

  @ApiPropertyOptional({
    description: 'ISO 4217 currency code',
    example: 'USD',
    default: 'USD',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsISO4217CurrencyCode()
  @IsOptional()
  defaultCurrency?: string;

  @ApiPropertyOptional({ example: 7, default: 7, minimum: 0, maximum: 365 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  @IsOptional()
  defaultPaymentTermsDays?: number;
}
