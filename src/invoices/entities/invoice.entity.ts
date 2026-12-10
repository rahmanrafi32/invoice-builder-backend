import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { Exclude } from 'class-transformer';
import { ApiHideProperty } from '@nestjs/swagger';
import { User } from '../../users/entities/user.entity';
import { Client } from '../../clients/entities/client.entity';
import { decimalTransformer } from '../../common/transformers/decimal.transformer';
import type { DeliveryType } from '../../cloudinary/cloudinary.service';

@Entity('invoice')
@Unique('UQ_invoice_userId_invoiceNumber', ['userId', 'invoiceNumber'])
export class Invoice {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Sequential per user (1, 2, 3...). */
  @Column({ type: 'int' })
  invoiceNumber: number;

  @Index('IDX_invoice_userId')
  @Column({ type: 'uuid' })
  userId: string;

  @ApiHideProperty()
  @Exclude()
  @ManyToOne(() => User, (user) => user.invoices, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Index('IDX_invoice_clientId')
  @Column({ type: 'uuid' })
  clientId: string;

  @ManyToOne(() => Client, (client) => client.invoices, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'clientId' })
  client: Client;

  /** Billing month, `YYYY-MM`. */
  @Column()
  month: string;

  /** `YYYY-MM-DD` (Postgres DATE is returned as a string). */
  @Column({ type: 'date' })
  issueDate: string;

  /** `YYYY-MM-DD` (Postgres DATE is returned as a string). */
  @Column({ type: 'date' })
  dueDate: string;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount: number;

  @Column({ default: 'USD' })
  currency: string;

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  taxPercentage: number | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  /** Cloudinary public_id of the generated PDF. */
  @Column({ type: 'varchar', nullable: true })
  pdfPath: string | null;

  /**
   * Cloudinary delivery type of the PDF: `authenticated` (private, signed links)
   * or `upload` (legacy public file, see `npm run pdf:make-private`).
   */
  @ApiHideProperty()
  @Exclude()
  @Column({ type: 'varchar', length: 20, default: 'authenticated' })
  pdfDeliveryType: DeliveryType;

  /** When the invoice was marked as paid; null while unpaid. */
  @Column({ type: 'timestamptz', nullable: true })
  paidAt: Date | null;

  /**
   * Cloudinary public_id of the payment advice uploaded when marking the
   * invoice as paid (optional; always a private `authenticated` file).
   */
  @ApiHideProperty()
  @Exclude()
  @Column({ type: 'varchar', nullable: true })
  paymentAdvicePath: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
