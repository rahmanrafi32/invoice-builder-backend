import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { UpdateProfileDto } from './dto/update-profile.dto';

/** Owns all persistence of the User aggregate. */
@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  findActiveById(id: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { id, isActive: true } });
  }

  async getById(id: string): Promise<User> {
    const user = await this.usersRepository.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  /** Emails are compared case-insensitively. */
  existsByEmail(email: string): Promise<boolean> {
    return this.usersRepository
      .createQueryBuilder('user')
      .where('LOWER(user.email) = LOWER(:email)', { email })
      .getExists();
  }

  /** Includes the password hash; for credential checks only. */
  findByEmailWithPassword(email: string): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('LOWER(user.email) = LOWER(:email)', { email: email.trim() })
      .getOne();
  }

  /** Includes the password hash; for credential checks only. */
  findByIdWithPassword(id: string): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.id = :id', { id })
      .getOne();
  }

  /** Includes refresh-token columns; for token rotation only. */
  findActiveByIdWithRefreshToken(id: string): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect(['user.refreshToken', 'user.refreshTokenExpiresAt'])
      .where('user.id = :id AND user.isActive = true', { id })
      .getOne();
  }

  create(data: Partial<User>): Promise<User> {
    return this.usersRepository.save(this.usersRepository.create(data));
  }

  async updateProfile(id: string, dto: UpdateProfileDto): Promise<User> {
    const user = await this.getById(id);
    this.usersRepository.merge(user, dto);
    return this.usersRepository.save(user);
  }

  async updatePassword(id: string, passwordHash: string): Promise<void> {
    await this.usersRepository.update(id, {
      password: passwordHash,
      refreshToken: null,
      refreshTokenExpiresAt: null,
    });
  }

  async setRefreshToken(
    id: string,
    tokenHash: string | null,
    expiresAt: Date | null,
  ): Promise<void> {
    await this.usersRepository.update(id, {
      refreshToken: tokenHash,
      refreshTokenExpiresAt: expiresAt,
    });
  }
}
