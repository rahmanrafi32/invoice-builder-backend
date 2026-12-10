import { ApiProperty } from '@nestjs/swagger';

/**
 * Documents the login body. Credentials are validated by `LocalStrategy`
 * (which runs inside `LocalAuthGuard`, before pipes).
 */
export class LoginDto {
  @ApiProperty({ example: 'john@example.com' })
  email: string;

  @ApiProperty({ example: 'SecurePass123!' })
  password: string;
}
