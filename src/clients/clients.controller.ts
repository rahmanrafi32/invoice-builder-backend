import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Idempotent } from '../idempotency/idempotent.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { PaginatedResponseDto } from '../common/dto/paginated-response.dto';
import { MessageResponseDto } from '../common/dto/message-response.dto';
import { ClientsService } from './clients.service';
import { CreateClientDto } from './dto/create-client.dto';
import { UpdateClientDto } from './dto/update-client.dto';
import { Client } from './entities/client.entity';

@ApiTags('Clients')
@ApiBearerAuth('jwt')
@Controller('clients')
export class ClientsController {
  constructor(private readonly clientsService: ClientsService) {}

  @Post()
  @Idempotent()
  @ApiOperation({ summary: 'Create a client' })
  @ApiCreatedResponse({ type: Client })
  create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateClientDto,
  ): Promise<Client> {
    return this.clientsService.create(userId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List clients (paginated, searchable by name)' })
  findAll(
    @CurrentUser('id') userId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponseDto<Client>> {
    return this.clientsService.findAll(userId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a client' })
  @ApiOkResponse({ type: Client })
  @ApiNotFoundResponse()
  findOne(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Client> {
    return this.clientsService.findOne(userId, id);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update a client' })
  @ApiOkResponse({ type: Client })
  @ApiNotFoundResponse()
  update(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateClientDto,
  ): Promise<Client> {
    return this.clientsService.update(userId, id, dto);
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Archive a client',
    description:
      'Soft delete: the client is hidden but its invoices are preserved.',
  })
  @ApiOkResponse({ type: MessageResponseDto })
  @ApiNotFoundResponse()
  remove(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MessageResponseDto> {
    return this.clientsService.archive(userId, id);
  }
}
