import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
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

  const updateExecute = jest.fn();
  const updateWhere = jest.fn(() => ({ execute: updateExecute }));
  const updateSet = jest.fn(() => ({ where: updateWhere }));
  const invoicesRepository = {
    update: jest.fn(),
    delete: jest.fn(),
    findOne: jest.fn(),
    createQueryBuilder: () => ({ update: () => ({ set: updateSet }) }),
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
    findOne: jest.fn(),
    update: jest.fn(),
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
    uploadFile: jest.fn(),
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

  describe('payment', () => {
    const unpaid = () =>
      Object.assign(new Invoice(), {
        id: 'inv-1',
        userId: user.id,
        invoiceNumber: 3,
        month: '2026-12',
        amount: 100,
        taxPercentage: null,
        pdfPath: 'invoices/x.pdf',
        pdfDeliveryType: 'authenticated',
        paidAt: null,
        paymentAdvicePath: null,
        client,
      });
    const pdfUpload = { buffer: Buffer.from('%PDF-1.7 ...'), size: 12 };
    const advice = {
      publicId: 'payment-advices/inv-1_1.pdf',
      deliveryType: 'authenticated',
    };

    it('marks an invoice as paid today without a payment advice', async () => {
      invoicesRepository.findOne.mockResolvedValue(unpaid());
      updateExecute.mockResolvedValue({ affected: 1 });

      const result = await service.markPaid(user.id, 'inv-1');

      expect(result.paidAt).toBe(new Date().toISOString().slice(0, 10));
      expect(result.paymentAdvice).toBeNull();
      expect(cloudinary.uploadFile).not.toHaveBeenCalled();
      expect(updateSet).toHaveBeenCalledWith({
        paidAt: result.paidAt,
        paymentAdvicePath: null,
      });
      // Only an unpaid invoice of this user is updated.
      expect(updateWhere).toHaveBeenCalledWith(
        expect.stringContaining('"paidAt" IS NULL'),
        { id: 'inv-1', userId: user.id },
      );
    });

    it('records the chosen payment date', async () => {
      invoicesRepository.findOne.mockResolvedValue(unpaid());
      updateExecute.mockResolvedValue({ affected: 1 });

      const result = await service.markPaid(user.id, 'inv-1', '2026-11-30');

      expect(result.paidAt).toBe('2026-11-30');
      expect(updateSet).toHaveBeenCalledWith(
        expect.objectContaining({ paidAt: '2026-11-30' }),
      );
    });

    it.each(['2026-02-30', '2099-01-01'])(
      'rejects the payment date %s before doing anything',
      async (date) => {
        await expect(
          service.markPaid(user.id, 'inv-1', date, pdfUpload),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(invoicesRepository.findOne).not.toHaveBeenCalled();
        expect(cloudinary.uploadFile).not.toHaveBeenCalled();
      },
    );

    it('stores the payment advice privately and returns links named after the month', async () => {
      invoicesRepository.findOne.mockResolvedValue(unpaid());
      cloudinary.uploadFile.mockResolvedValue(advice);
      updateExecute.mockResolvedValue({ affected: 1 });

      const result = await service.markPaid(
        user.id,
        'inv-1',
        undefined,
        pdfUpload,
      );

      expect(cloudinary.uploadFile).toHaveBeenCalledWith(pdfUpload.buffer, {
        fileName: expect.stringMatching(/^inv-1_\d+$/) as string,
        folder: 'payment-advices',
        format: 'pdf',
      });
      expect(updateSet).toHaveBeenCalledWith(
        expect.objectContaining({ paymentAdvicePath: advice.publicId }),
      );
      expect(cloudinary.getFileLinks).toHaveBeenCalledWith(
        advice,
        'payment_advice_December_2026.pdf',
      );
      expect(result.paymentAdvice).toEqual({
        previewUrl: `https://signed/${advice.publicId}`,
        downloadUrl: `https://signed/${advice.publicId}?attachment=true`,
        expiresAt,
      });
    });

    it('rejects files that are not a PDF or image, whatever their name', async () => {
      invoicesRepository.findOne.mockResolvedValue(unpaid());

      await expect(
        service.markPaid(user.id, 'inv-1', undefined, {
          buffer: Buffer.from('<html>'),
          size: 6,
        }),
      ).rejects.toBeInstanceOf(UnsupportedMediaTypeException);
      expect(cloudinary.uploadFile).not.toHaveBeenCalled();
      expect(updateExecute).not.toHaveBeenCalled();
    });

    it('returns 409 for an invoice that is already paid', async () => {
      invoicesRepository.findOne.mockResolvedValue(
        Object.assign(unpaid(), { paidAt: '2026-12-10' }),
      );

      await expect(
        service.markPaid(user.id, 'inv-1', undefined, pdfUpload),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(cloudinary.uploadFile).not.toHaveBeenCalled();
    });

    it('removes the uploaded advice when a concurrent request marked it paid first', async () => {
      invoicesRepository.findOne.mockResolvedValue(unpaid());
      cloudinary.uploadFile.mockResolvedValue(advice);
      updateExecute.mockResolvedValue({ affected: 0 });

      await expect(
        service.markPaid(user.id, 'inv-1', undefined, pdfUpload),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(cloudinary.deleteFile).toHaveBeenCalledWith(advice);
    });

    it('leaves the invoice unpaid when the upload fails', async () => {
      invoicesRepository.findOne.mockResolvedValue(unpaid());
      cloudinary.uploadFile.mockRejectedValue(new Error('network'));

      await expect(
        service.markPaid(user.id, 'inv-1', undefined, pdfUpload),
      ).rejects.toBeInstanceOf(InternalServerErrorException);
      expect(updateExecute).not.toHaveBeenCalled();
    });

    it('marks an invoice as unpaid and deletes its payment advice', async () => {
      invoicesRepository.findOne.mockResolvedValue(unpaid());
      txInvoiceRepo.findOne.mockResolvedValue(
        Object.assign(unpaid(), {
          paidAt: '2026-12-10',
          paymentAdvicePath: advice.publicId,
        }),
      );

      const result = await service.markUnpaid(user.id, 'inv-1');

      expect(txInvoiceRepo.findOne).toHaveBeenCalledWith({
        where: { id: 'inv-1', userId: user.id },
        lock: { mode: 'pessimistic_write' },
      });
      expect(txInvoiceRepo.update).toHaveBeenCalledWith('inv-1', {
        paidAt: null,
        paymentAdvicePath: null,
      });
      expect(cloudinary.deleteFile).toHaveBeenCalledWith(advice);
      expect(result).toMatchObject({ paidAt: null, paymentAdvice: null });
    });

    it('returns 409 when marking an unpaid invoice as unpaid', async () => {
      invoicesRepository.findOne.mockResolvedValue(unpaid());
      txInvoiceRepo.findOne.mockResolvedValue(unpaid());

      await expect(service.markUnpaid(user.id, 'inv-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(txInvoiceRepo.update).not.toHaveBeenCalled();
    });

    it('deletes the payment advice together with the invoice', async () => {
      invoicesRepository.findOne.mockResolvedValue(
        Object.assign(unpaid(), {
          paidAt: '2026-12-10',
          paymentAdvicePath: advice.publicId,
        }),
      );
      cloudinary.deleteFile.mockResolvedValue(undefined);

      await service.remove(user.id, 'inv-1');

      expect(cloudinary.deleteFile).toHaveBeenCalledWith(advice);
      expect(cloudinary.deleteFile).toHaveBeenCalledWith({
        publicId: 'invoices/x.pdf',
        deliveryType: 'authenticated',
      });
    });
  });
});
