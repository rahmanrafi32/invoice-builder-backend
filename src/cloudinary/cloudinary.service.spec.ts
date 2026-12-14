import { ConfigService } from '@nestjs/config';
import { CloudinaryService } from './cloudinary.service';
import type { CloudinaryClient } from './cloudinary.provider';

type UploadCallback = (
  error?: { message: string; http_code?: number },
  result?: { public_id: string },
) => void;

describe('CloudinaryService', () => {
  const destroy = jest.fn();
  const rename = jest.fn();
  const resource = jest.fn();
  const url = jest.fn((id: string) => `https://cdn/${id}`);
  const signRequest = jest.fn((params: Record<string, unknown>) => ({
    ...params,
    api_key: 'key',
    signature: 'sig',
  }));
  const apiUrl = jest.fn(() => 'https://api/raw/download');
  const uploadResults: Parameters<UploadCallback>[] = [];
  const uploadStream = jest.fn(
    (_options: unknown, callback: UploadCallback) => ({
      end: () => callback(...(uploadResults.shift() ?? [])),
    }),
  );

  const client = {
    uploader: { destroy, rename, upload_stream: uploadStream },
    api: { resource },
    utils: { sign_request: signRequest, api_url: apiUrl },
    url,
  } as unknown as CloudinaryClient;
  const config = {
    get: (key: string) =>
      ({ PDF_URL_TTL_SECONDS: 600, CLOUDINARY_UPLOAD_TIMEOUT_MS: 5000 })[key],
  } as unknown as ConfigService;
  const service = new CloudinaryService(client, config as never);

  beforeEach(() => {
    jest.clearAllMocks();
    uploadResults.length = 0;
  });

  describe('uploadPdf', () => {
    it('uploads as a private (authenticated) raw file with a timeout', async () => {
      uploadResults.push([undefined, { public_id: 'invoices/INV-1.pdf' }]);

      await expect(
        service.uploadPdf(Buffer.from('%PDF'), 'INV-1'),
      ).resolves.toEqual({
        publicId: 'invoices/INV-1.pdf',
        deliveryType: 'authenticated',
      });
      expect(uploadStream.mock.calls[0][0]).toMatchObject({
        resource_type: 'raw',
        type: 'authenticated',
        public_id: 'INV-1',
        overwrite: false,
        timeout: 5000,
      });
    });

    it('retries transient failures (timeout, 5xx) and then succeeds', async () => {
      uploadResults.push(
        [{ message: 'Request Timeout', http_code: 499 }],
        [{ message: 'Server error', http_code: 502 }],
        [undefined, { public_id: 'invoices/INV-2.pdf' }],
      );

      await expect(
        service.uploadPdf(Buffer.from('x'), 'INV-2'),
      ).resolves.toMatchObject({
        publicId: 'invoices/INV-2.pdf',
      });
      expect(uploadStream).toHaveBeenCalledTimes(3);
    });

    it('does not retry client errors', async () => {
      uploadResults.push([{ message: 'Invalid signature', http_code: 401 }]);

      await expect(
        service.uploadPdf(Buffer.from('x'), 'INV-3'),
      ).rejects.toThrow(/Invalid signature/);
      expect(uploadStream).toHaveBeenCalledTimes(1);
    });

    it('gives up after 3 attempts', async () => {
      uploadResults.push(
        [{ message: 'down', http_code: 503 }],
        [{ message: 'down', http_code: 503 }],
        [{ message: 'down', http_code: 503 }],
      );
      await expect(
        service.uploadPdf(Buffer.from('x'), 'INV-4'),
      ).rejects.toThrow(/down/);
      expect(uploadStream).toHaveBeenCalledTimes(3);
    });
  });

  describe('uploadFile', () => {
    it('uploads privately with the given folder and format', async () => {
      uploadResults.push([
        undefined,
        { public_id: 'payment-advices/inv-1_1.png' },
      ]);

      await expect(
        service.uploadFile(Buffer.from('png'), {
          fileName: 'inv-1_1',
          folder: 'payment-advices',
          format: 'png',
        }),
      ).resolves.toEqual({
        publicId: 'payment-advices/inv-1_1.png',
        deliveryType: 'authenticated',
      });
      expect(uploadStream.mock.calls[0][0]).toMatchObject({
        resource_type: 'raw',
        type: 'authenticated',
        folder: 'payment-advices',
        public_id: 'inv-1_1',
        format: 'png',
        overwrite: false,
      });
    });
  });

  describe('getFileLinks', () => {
    it('returns signed, expiring links for private files', () => {
      const before = Date.now();
      const links = service.getFileLinks({
        publicId: 'invoices/a.pdf',
        deliveryType: 'authenticated',
      });

      const preview = new URL(links.previewUrl);
      const download = new URL(links.downloadUrl);
      expect(preview.origin + preview.pathname).toBe(
        'https://api/raw/download',
      );
      expect(preview.searchParams.get('public_id')).toBe('invoices/a.pdf');
      expect(preview.searchParams.get('type')).toBe('authenticated');
      expect(preview.searchParams.get('signature')).toBe('sig');
      expect(preview.searchParams.has('attachment')).toBe(false);
      expect(download.searchParams.get('attachment')).toBe('true');
      expect(download.searchParams.has('target_filename')).toBe(false);
      expect(apiUrl).toHaveBeenCalledWith('download', { resource_type: 'raw' });

      const ttlMs = links.expiresAt!.getTime() - before;
      expect(ttlMs).toBeGreaterThan(590_000);
      expect(ttlMs).toBeLessThanOrEqual(600_000);
      expect(preview.searchParams.get('expires_at')).toBe(
        String(links.expiresAt!.getTime() / 1000),
      );
    });

    it('signs the file name into both links', () => {
      const links = service.getFileLinks(
        { publicId: 'invoices/a.pdf', deliveryType: 'authenticated' },
        'inv_December_2026.pdf',
      );

      for (const link of [links.previewUrl, links.downloadUrl]) {
        expect(new URL(link).searchParams.get('target_filename')).toBe(
          'inv_December_2026.pdf',
        );
      }
      expect(new URL(links.previewUrl).searchParams.has('attachment')).toBe(
        false,
      );
    });

    it('keeps public links for legacy files (no expiry)', () => {
      const links = service.getFileLinks({
        publicId:
          'https://res.cloudinary.com/demo/raw/upload/v1712345678/invoices/old.pdf',
        deliveryType: 'upload',
      });
      expect(links.expiresAt).toBeNull();
      expect(url).toHaveBeenCalledWith('invoices/old.pdf', {
        resource_type: 'raw',
        secure: true,
      });
      expect(url).toHaveBeenCalledWith('invoices/old.pdf', {
        resource_type: 'raw',
        secure: true,
        flags: 'attachment',
      });
    });
  });

  describe('deleteFile', () => {
    it('deletes with the stored delivery type and purges the CDN', async () => {
      destroy.mockResolvedValue({ result: 'ok' });
      await service.deleteFile({
        publicId: 'invoices/a.pdf',
        deliveryType: 'authenticated',
      });
      expect(destroy).toHaveBeenCalledWith('invoices/a.pdf', {
        resource_type: 'raw',
        type: 'authenticated',
        invalidate: true,
      });
    });

    it('treats "not found" as success and other results as failure', async () => {
      destroy.mockResolvedValueOnce({ result: 'not found' });
      await expect(
        service.deleteFile({ publicId: 'x', deliveryType: 'upload' }),
      ).resolves.toBeUndefined();
      destroy.mockResolvedValueOnce({ result: 'error' });
      await expect(
        service.deleteFile({ publicId: 'x', deliveryType: 'upload' }),
      ).rejects.toThrow(/delete failed/);
    });
  });

  it('makePrivate converts a public file to authenticated', async () => {
    rename.mockResolvedValue({ public_id: 'invoices/old.pdf' });
    await expect(service.makePrivate('invoices/old.pdf')).resolves.toEqual({
      publicId: 'invoices/old.pdf',
      deliveryType: 'authenticated',
    });
    expect(rename).toHaveBeenCalledWith(
      'invoices/old.pdf',
      'invoices/old.pdf',
      {
        resource_type: 'raw',
        type: 'upload',
        to_type: 'authenticated',
        invalidate: true,
      },
    );
  });

  it('exists() maps a 404 to false', async () => {
    resource.mockResolvedValueOnce({});
    await expect(
      service.exists({ publicId: 'a', deliveryType: 'upload' }),
    ).resolves.toBe(true);
    resource.mockRejectedValueOnce({ error: { http_code: 404 } });
    await expect(
      service.exists({ publicId: 'a', deliveryType: 'upload' }),
    ).resolves.toBe(false);
  });
});
