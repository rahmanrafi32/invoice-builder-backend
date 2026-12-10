import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { UsersService } from '../users/users.service';
import { User } from '../users/entities/user.entity';
import { EnvironmentVariables } from '../config/env.validation';
import { RegisterDto } from './dto/register.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { AuthResponseDto } from './dto/auth-response.dto';
import {
  AccessTokenPayload,
  RefreshTokenPayload,
} from './interfaces/jwt-payload.interface';
import { MessageResponseDto } from '../common/dto/message-response.dto';

const BCRYPT_ROUNDS = 12;

/**
 * Hash compared against when the email does not exist, so a failed login takes
 * the same time whether or not the account exists (prevents user enumeration).
 */
const DUMMY_PASSWORD_HASH =
  '$2b$12$4x5yBHnKmkTTIjqWg98uvelzFkv/397msZf7scBhOQWoppRSzDfFO';

/**
 * Refresh tokens are high-entropy JWTs, so a fast SHA-256 digest is the right
 * storage hash. (bcrypt is unsuitable: it only reads the first 72 bytes, and
 * every JWT for the same user shares its first 72 bytes, so any old token
 * would have matched.)
 */
const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

const safeEqual = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
};

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResponseDto> {
    if (await this.usersService.existsByEmail(dto.email)) {
      throw new ConflictException('Email already registered');
    }

    const user = await this.usersService.create({
      ...dto,
      password: await bcrypt.hash(dto.password, BCRYPT_ROUNDS),
    });

    return this.issueTokens(user);
  }

  /** Used by LocalStrategy. Returns the user without the password hash. */
  async validateCredentials(
    email: string,
    password: string,
  ): Promise<User | null> {
    const user = await this.usersService.findByEmailWithPassword(email);
    const isValid = await bcrypt.compare(
      password,
      user?.password ?? DUMMY_PASSWORD_HASH,
    );
    if (!user || !isValid) return null;

    const { password: _password, ...safeUser } = user;
    return Object.assign(new User(), safeUser);
  }

  login(user: User): Promise<AuthResponseDto> {
    return this.issueTokens(user);
  }

  async refresh(refreshToken: string): Promise<AuthResponseDto> {
    let payload: RefreshTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<RefreshTokenPayload>(
        refreshToken,
        { secret: this.config.get('JWT_REFRESH_SECRET', { infer: true }) },
      );
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user = await this.usersService.findActiveByIdWithRefreshToken(
      payload.sub,
    );
    if (
      !user?.refreshToken ||
      !safeEqual(hashToken(refreshToken), user.refreshToken) ||
      (user.refreshTokenExpiresAt && user.refreshTokenExpiresAt < new Date())
    ) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const {
      refreshToken: _hash,
      refreshTokenExpiresAt: _exp,
      ...safeUser
    } = user;
    return this.issueTokens(Object.assign(new User(), safeUser));
  }

  async logout(userId: string): Promise<MessageResponseDto> {
    await this.usersService.setRefreshToken(userId, null, null);
    return { message: 'Logged out successfully' };
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
  ): Promise<MessageResponseDto> {
    const user = await this.usersService.findByIdWithPassword(userId);
    if (!user || !(await bcrypt.compare(dto.currentPassword, user.password))) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    // Also revokes the refresh token, so other sessions must log in again.
    await this.usersService.updatePassword(
      userId,
      await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS),
    );
    return { message: 'Password changed successfully' };
  }

  private async issueTokens(user: User): Promise<AuthResponseDto> {
    const accessPayload: AccessTokenPayload = {
      sub: user.id,
      email: user.email,
    };
    const refreshPayload: RefreshTokenPayload = {
      sub: user.id,
      jti: randomUUID(),
    };
    const accessExpiresIn = this.config.get('JWT_ACCESS_EXPIRES_IN', {
      infer: true,
    });

    const [accessToken, refreshToken] = await Promise.all([
      // Secret and default expiry come from JwtModule configuration.
      this.jwtService.signAsync(accessPayload),
      this.jwtService.signAsync(refreshPayload, {
        secret: this.config.get('JWT_REFRESH_SECRET', { infer: true }),
        expiresIn: this.config.get('JWT_REFRESH_EXPIRES_IN', {
          infer: true,
        }),
      }),
    ]);

    const { exp } = this.jwtService.decode<{ exp: number }>(refreshToken);
    await this.usersService.setRefreshToken(
      user.id,
      hashToken(refreshToken),
      new Date(exp * 1000),
    );

    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: accessExpiresIn,
      token_type: 'Bearer',
      user,
    };
  }
}
