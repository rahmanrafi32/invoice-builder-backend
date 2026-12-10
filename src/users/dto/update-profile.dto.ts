import { OmitType, PartialType } from '@nestjs/swagger';
import { RegisterDto } from '../../auth/dto/register.dto';

/**
 * Every registration field is updatable except:
 * - `email` (the account identifier), and
 * - `password` (changed through `PATCH /auth/password`, which verifies the current one).
 * Unknown fields are stripped by the global ValidationPipe.
 */
export class UpdateProfileDto extends PartialType(
  OmitType(RegisterDto, ['email', 'password'] as const),
) {}
