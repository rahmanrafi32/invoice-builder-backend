import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Client } from './entities/client.entity';
import { CreateClientDto } from './dto/create-client.dto';
import { UpdateClientDto } from './dto/update-client.dto';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { PaginatedResponseDto } from '../common/dto/paginated-response.dto';
import { MessageResponseDto } from '../common/dto/message-response.dto';
import { escapeLike } from '../common/utils/sql.utils';

/** All queries are scoped to the owning user; archived clients are invisible. */
@Injectable()
export class ClientsService {
  constructor(
    @InjectRepository(Client)
    private readonly clientsRepository: Repository<Client>,
  ) {}

  create(userId: string, dto: CreateClientDto): Promise<Client> {
    return this.clientsRepository.save(
      this.clientsRepository.create({ ...dto, userId }),
    );
  }

  async findAll(
    userId: string,
    query: PaginationQueryDto,
  ): Promise<PaginatedResponseDto<Client>> {
    const qb = this.clientsRepository
      .createQueryBuilder('client')
      .where('client.userId = :userId', { userId })
      .andWhere('client.isActive = true');

    if (query.search) {
      qb.andWhere('client.name ILIKE :search', {
        search: `%${escapeLike(query.search)}%`,
      });
    }

    const [data, total] = await qb
      .orderBy('client.createdAt', 'DESC')
      .skip(query.skip)
      .take(query.limit)
      .getManyAndCount();

    return PaginatedResponseDto.of(data, total, query);
  }

  async findOne(userId: string, id: string): Promise<Client> {
    const client = await this.clientsRepository.findOne({
      where: { id, userId, isActive: true },
    });
    if (!client) {
      throw new NotFoundException(`Client with ID ${id} not found`);
    }
    return client;
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateClientDto,
  ): Promise<Client> {
    const client = await this.findOne(userId, id);
    this.clientsRepository.merge(client, dto);
    return this.clientsRepository.save(client);
  }

  /** Soft delete: keeps the client so existing invoices remain intact. */
  async archive(userId: string, id: string): Promise<MessageResponseDto> {
    const client = await this.findOne(userId, id);
    await this.clientsRepository.update(client.id, { isActive: false });
    return { message: `Client ${client.name} archived successfully` };
  }
}
