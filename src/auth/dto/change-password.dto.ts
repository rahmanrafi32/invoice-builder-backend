import { ApiProperty } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsString,
  IsStrongPassword,
  MaxLength,
} from 'class-validator';
import {
  STRONG_PASSWORD_MESSAGE,
  STRONG_PASSWORD_OPTIONS,
} from './register.dto';

export class ChangePasswordDto {
  @ApiProperty({ example: 'SecurePass123!' })
  @IsString()
  @IsNotEmpty()
  currentPassword: string;

  @ApiProperty({
    example: 'EvenMoreSecure456!',
    description: STRONG_PASSWORD_MESSAGE,
  })
  @IsStrongPassword(STRONG_PASSWORD_OPTIONS, {
    message: STRONG_PASSWORD_MESSAGE,
  })
  @MaxLength(72)
  newPassword: string;
}
