import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Exclude } from 'class-transformer';
import { ApiHideProperty } from '@nestjs/swagger';
import { Invoice } from '../../invoices/entities/invoice.entity';
import { Client } from '../../clients/entities/client.entity';

@Entity('user')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  email: string;

  /** bcrypt hash. Never serialized. */
  @ApiHideProperty()
  @Exclude()
  @Column({ select: false })
  password: string;

  @Column()
  name: string;

  // Sender / company details
  @Column()
  senderName: string;

  @Column()
  senderEmail: string;

  @Column({ type: 'varchar', nullable: true })
  senderPhone: string | null;

  @Column('text')
  senderAddress: string;

  @Column({ type: 'varchar', nullable: true })
  senderCity: string | null;

  @Column({ type: 'varchar', nullable: true })
  senderCountry: string | null;

  @Column({ type: 'varchar', nullable: true })
  senderTaxId: string | null;

  // Bank details
  @Column()
  bankName: string;

  @Column()
  accountNumber: string;

  @Column()
  accountHolderName: string;

  @Column({ type: 'varchar', nullable: true })
  routingCode: string | null;

  @Column({ type: 'varchar', nullable: true })
  swiftCode: string | null;

  @Column({ type: 'varchar', nullable: true })
  branchName: string | null;

  // Invoice settings
  @Column({ default: 'INV' })
  invoicePrefix: string;

  @Column({ default: 'USD' })
  defaultCurrency: string;

  @Column({ default: 7 })
  defaultPaymentTermsDays: number;

  @Column({ default: true })
  isActive: boolean;

  /** SHA-256 hash of the current refresh token. Never serialized. */
  @ApiHideProperty()
  @Exclude()
  @Column({ type: 'varchar', nullable: true, select: false })
  refreshToken: string | null;

  @ApiHideProperty()
  @Exclude()
  @Column({ type: 'timestamp', nullable: true, select: false })
  refreshTokenExpiresAt: Date | null;

  @ApiHideProperty()
  @OneToMany(() => Invoice, (invoice) => invoice.user)
  invoices: Invoice[];

  @ApiHideProperty()
  @OneToMany(() => Client, (client) => client.user)
  clients: Client[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
