import { InternalServerErrorException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { InvoicesService } from './invoices.service';
import { Invoice } from './entities/invoice.entity';
import { InvoicePdfService } from './invoice-pdf.service';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { ClientsService } from '../clients/clients.service';
import { User } from '../users/entities/user.entity';
import { Client } from '../clients/entities/client.entity';

describe('InvoicesService', () => {
  let service: InvoicesService;

  const user = Object.assign(new User(), {
    id: 'user-1',
    defaultPaymentTermsDays: 7,
    defaultCurrency: 'USD',
    invoicePrefix: 'INV',
  });
  const client = Object.assign(new Client(), { id: 'client-1', name: 'Acme' });

  const invoicesRepository = {
    update: jest.fn(),
    delete: jest.fn(),
    findOne: jest.fn(),
  };
  const lockQuery = jest.fn();
  const maxQuery = { max: 41 };
  const txInvoiceRepo = {
    createQueryBuilder: () => ({
      select: () => ({
        where: () => ({ getRawOne: () => Promise.resolve(maxQuery) }),
      }),
    }),
    create: (data: Partial<Invoice>) => Object.assign(new Invoice(), data),
    save: (inv: Invoice) =>
      Promise.resolve(Object.assign(inv, { id: 'inv-1' })),
  };
  const manager = {
    getRepository: (entity: unknown) =>
      entity === User ? { findOne: lockQuery } : txInvoiceRepo,
  };
  const dataSource = {
    transaction: (cb: (m: typeof manager) => Promise<Invoice>) => cb(manager),
  };
  const clientsService = { findOne: jest.fn().mockResolvedValue(client) };
  const expiresAt = new Date('2030-01-01T00:00:00Z');
  const cloudinary = {
    uploadPdf: jest.fn(),
    deleteFile: jest.fn().mockResolvedValue(undefined),
    getFileLinks: jest.fn(({ publicId }: { publicId: string }) => ({
      previewUrl: `https://signed/${publicId}`,
      downloadUrl: `https://signed/${publicId}?attachment=true`,
      expiresAt,
    })),
  };
  const pdf = { render: jest.fn().mockResolvedValue(Buffer.from('%PDF')) };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        InvoicesService,
        { provide: getRepositoryToken(Invoice), useValue: invoicesRepository },
        { provide: getDataSourceToken(), useValue: dataSource },
        { provide: ClientsService, useValue: clientsService },
        { provide: CloudinaryService, useValue: cloudinary },
        { provide: InvoicePdfService, useValue: pdf },
      ],
    }).compile();
    service = moduleRef.get(InvoicesService);
  });

  describe('create', () => {
    const dto = {
      clientId: client.id,
      amount: 1000,
      month: '2025-04-01',
      taxPercentage: 10,
    };

    it('allocates the next number under a row lock and returns URLs and totals', async () => {
      cloudinary.uploadPdf.mockResolvedValue({
        publicId: 'invoices/INV-42.pdf',
        deliveryType: 'authenticated',
      });

      const result = await service.create(user, dto);

      expect(lockQuery).toHaveBeenCalledWith({
        where: { id: user.id },
        lock: { mode: 'pessimistic_write' },
      });
      expect(result).toMatchObject({
        invoiceNumber: 42,
        month: '2025-04',
        issueDate: '2025-04-30',
        dueDate: '2025-05-07',
        currency: 'USD',
        taxAmount: 100,
        totalAmount: 1100,
        clientName: 'Acme',
        pdfPath: 'invoices/INV-42.pdf',
        pdfPreviewUrl: 'https://signed/invoices/INV-42.pdf',
        pdfDownloadUrl: 'https://signed/invoices/INV-42.pdf?attachment=true',
        pdfUrlExpiresAt: expiresAt,
      });
      expect(cloudinary.getFileLinks).toHaveBeenCalledWith(
        { publicId: 'invoices/INV-42.pdf', deliveryType: 'authenticated' },
        'inv_April_2025.pdf',
      );
      expect(result).not.toHaveProperty('pdfDeliveryType');
      expect(result).not.toHaveProperty('user');
      expect(invoicesRepository.update).toHaveBeenCalledWith('inv-1', {
        pdfPath: 'invoices/INV-42.pdf',
        pdfDeliveryType: 'authenticated',
      });
    });

    it('removes the invoice and returns 500 when the PDF upload fails', async () => {
      cloudinary.uploadPdf.mockRejectedValue(new Error('network'));

      await expect(service.create(user, dto)).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
      expect(invoicesRepository.delete).toHaveBeenCalledWith('inv-1');
      expect(cloudinary.deleteFile).not.toHaveBeenCalled();
    });

    it('removes the uploaded PDF too if saving its reference fails', async () => {
      const stored = {
        publicId: 'invoices/INV-42.pdf',
        deliveryType: 'authenticated',
      };
      cloudinary.uploadPdf.mockResolvedValue(stored);
      invoicesRepository.update.mockRejectedValueOnce(new Error('db down'));

      await expect(service.create(user, dto)).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
      expect(invoicesRepository.delete).toHaveBeenCalledWith('inv-1');
      expect(cloudinary.deleteFile).toHaveBeenCalledWith(stored);
    });
  });

  describe('remove', () => {
    it('deletes the invoice even if the PDF cannot be removed from Cloudinary', async () => {
      invoicesRepository.findOne.mockResolvedValue(
        Object.assign(new Invoice(), {
          id: 'inv-1',
          invoiceNumber: 3,
          pdfPath: 'invoices/x.pdf',
          pdfDeliveryType: 'authenticated',
        }),
      );
      cloudinary.deleteFile.mockRejectedValue(new Error('down'));

      await expect(service.remove(user.id, 'inv-1')).resolves.toEqual({
        message: 'Invoice #3 deleted successfully',
      });
      expect(invoicesRepository.delete).toHaveBeenCalledWith('inv-1');
      expect(cloudinary.deleteFile).toHaveBeenCalledWith({
        publicId: 'invoices/x.pdf',
        deliveryType: 'authenticated',
      });
    });
  });
});
