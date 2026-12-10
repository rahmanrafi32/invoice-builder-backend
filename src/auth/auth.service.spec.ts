import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { createHash } from 'node:crypto';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { User } from '../users/entities/user.entity';
import { RegisterDto } from './dto/register.dto';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

describe('AuthService', () => {
  let service: AuthService;
  let jwt: JwtService;
  const users = {
    existsByEmail: jest.fn(),
    create: jest.fn(),
    findByEmailWithPassword: jest.fn(),
    findByIdWithPassword: jest.fn(),
    findActiveByIdWithRefreshToken: jest.fn(),
    setRefreshToken: jest.fn(),
    updatePassword: jest.fn(),
  };
  const env: Record<string, string> = {
    JWT_REFRESH_SECRET: 'r'.repeat(32),
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_EXPIRES_IN: '7d',
  };

  const user = Object.assign(new User(), {
    id: '0b6f6a4e-3f1d-4c55-9c3a-2f2b1f6f7a10',
    email: 'john@example.com',
    isActive: true,
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: users },
        { provide: ConfigService, useValue: { get: (k: string) => env[k] } },
        {
          provide: JwtService,
          useValue: new JwtService({
            secret: 'a'.repeat(32),
            signOptions: { expiresIn: '15m' },
          }),
        },
      ],
    }).compile();
    service = moduleRef.get(AuthService);
    jwt = moduleRef.get(JwtService);
  });

  describe('register', () => {
    it('rejects an existing email with 409', async () => {
      users.existsByEmail.mockResolvedValue(true);
      await expect(
        service.register({ email: user.email } as RegisterDto),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('hashes the password and issues tokens', async () => {
      users.existsByEmail.mockResolvedValue(false);
      users.create.mockImplementation((data: Partial<User>) =>
        Promise.resolve(Object.assign(new User(), { ...user, ...data })),
      );

      const result = await service.register({
        email: user.email,
        password: 'SecurePass123!',
      } as RegisterDto);

      const created = users.create.mock.calls[0][0] as User;
      expect(created.password).not.toBe('SecurePass123!');
      expect(await bcrypt.compare('SecurePass123!', created.password)).toBe(
        true,
      );
      expect(result.token_type).toBe('Bearer');
      expect(jwt.verify(result.access_token)).toMatchObject({ sub: user.id });
      expect(users.setRefreshToken).toHaveBeenCalledWith(
        user.id,
        sha256(result.refresh_token),
        expect.any(Date),
      );
    });
  });

  describe('validateCredentials', () => {
    it('returns the user without the password hash', async () => {
      const password = await bcrypt.hash('SecurePass123!', 4);
      users.findByEmailWithPassword.mockResolvedValue({ ...user, password });

      const result = await service.validateCredentials(
        user.email,
        'SecurePass123!',
      );

      expect(result?.id).toBe(user.id);
      expect(result?.password).toBeUndefined();
    });

    it('returns null for a wrong password or unknown email', async () => {
      users.findByEmailWithPassword.mockResolvedValue({
        ...user,
        password: await bcrypt.hash('other', 4),
      });
      expect(await service.validateCredentials(user.email, 'nope')).toBeNull();

      users.findByEmailWithPassword.mockResolvedValue(null);
      expect(await service.validateCredentials('x@y.z', 'nope')).toBeNull();
    });
  });

  describe('refresh', () => {
    const issue = async () => {
      const result = await service.login(user);
      const storedHash = users.setRefreshToken.mock.calls.at(-1)[1] as string;
      return { token: result.refresh_token, storedHash };
    };

    it('rotates a valid refresh token', async () => {
      const { token, storedHash } = await issue();
      users.findActiveByIdWithRefreshToken.mockResolvedValue({
        ...user,
        refreshToken: storedHash,
        refreshTokenExpiresAt: new Date(Date.now() + 60_000),
      });

      const result = await service.refresh(token);

      expect(result.refresh_token).not.toBe(token);
      expect(result.user.refreshToken).toBeUndefined();
    });

    it('rejects a previously rotated token (regression: bcrypt 72-byte truncation)', async () => {
      const { token: oldToken } = await issue();
      const { storedHash: currentHash } = await issue();
      users.findActiveByIdWithRefreshToken.mockResolvedValue({
        ...user,
        refreshToken: currentHash,
        refreshTokenExpiresAt: new Date(Date.now() + 60_000),
      });

      await expect(service.refresh(oldToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('rejects an access token used as a refresh token', async () => {
      const { access_token } = await service.login(user);
      await expect(service.refresh(access_token)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('rejects when the user logged out', async () => {
      const { token } = await issue();
      users.findActiveByIdWithRefreshToken.mockResolvedValue({
        ...user,
        refreshToken: null,
      });
      await expect(service.refresh(token)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });
  });

  describe('changePassword', () => {
    it('rejects a wrong current password', async () => {
      users.findByIdWithPassword.mockResolvedValue({
        ...user,
        password: await bcrypt.hash('Correct1!', 4),
      });
      await expect(
        service.changePassword(user.id, {
          currentPassword: 'Wrong1!',
          newPassword: 'NewPass123!',
        }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(users.updatePassword).not.toHaveBeenCalled();
    });

    it('stores a new hash (which also revokes the refresh token)', async () => {
      users.findByIdWithPassword.mockResolvedValue({
        ...user,
        password: await bcrypt.hash('Correct1!', 4),
      });
      await service.changePassword(user.id, {
        currentPassword: 'Correct1!',
        newPassword: 'NewPass123!',
      });
      const newHash = users.updatePassword.mock.calls[0][1] as string;
      expect(await bcrypt.compare('NewPass123!', newHash)).toBe(true);
    });
  });
});
