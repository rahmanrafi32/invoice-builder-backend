import { ApiProperty } from '@nestjs/swagger';
import { User } from '../../users/entities/user.entity';

export class AuthResponseDto {
  @ApiProperty({ description: 'Short-lived JWT for the Authorization header' })
  access_token: string;

  @ApiProperty({
    description: 'Long-lived JWT used only with POST /auth/refresh',
  })
  refresh_token: string;

  @ApiProperty({ example: '15m' })
  expires_in: string;

  @ApiProperty({ example: 'Bearer' })
  token_type: 'Bearer';

  @ApiProperty({ type: () => User })
  user: User;
}
