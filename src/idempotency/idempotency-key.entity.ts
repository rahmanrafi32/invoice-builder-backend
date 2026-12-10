import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { User } from '../users/entities/user.entity';

export type IdempotencyStatus = 'processing' | 'completed';

/** Result of a request made with an `Idempotency-Key` header. */
@Entity('idempotency_key')
@Unique('UQ_idempotency_key_userId_key', ['userId', 'key'])
export class IdempotencyKey {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'varchar', length: 255 })
  key: string;

  /** SHA-256 of method + URL + body; a key reused with another payload is rejected. */
  @Column({ type: 'char', length: 64 })
  requestHash: string;

  @Column({ type: 'varchar', length: 20, default: 'processing' })
  status: IdempotencyStatus;

  @Column({ type: 'jsonb', nullable: true })
  responseBody: unknown;

  @Index('IDX_idempotency_key_createdAt')
  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
