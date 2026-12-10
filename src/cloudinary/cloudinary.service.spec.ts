import { CloudinaryService } from './cloudinary.service';
import type { CloudinaryClient } from './cloudinary.provider';

describe('CloudinaryService', () => {
  const destroy = jest.fn();
  const url = jest.fn((id: string) => `https://cdn/${id}`);
  const client = { uploader: { destroy }, url } as unknown as CloudinaryClient;
  const service = new CloudinaryService(client);

  beforeEach(() => jest.clearAllMocks());

  it('deletes by public_id', async () => {
    destroy.mockResolvedValue({ result: 'ok' });
    await service.deleteFile('invoices/INV-1');
    expect(destroy).toHaveBeenCalledWith('invoices/INV-1', {
      resource_type: 'raw',
    });
  });

  it('extracts the public_id from a legacy delivery URL (keeping the raw extension)', async () => {
    destroy.mockResolvedValue({ result: 'ok' });
    await service.deleteFile(
      'https://res.cloudinary.com/demo/raw/upload/v1712345678/invoices/Invoice_April.pdf',
    );
    expect(destroy).toHaveBeenCalledWith('invoices/Invoice_April.pdf', {
      resource_type: 'raw',
    });
  });

  it('treats "not found" as success and other results as failure', async () => {
    destroy.mockResolvedValueOnce({ result: 'not found' });
    await expect(service.deleteFile('x')).resolves.toBeUndefined();
    destroy.mockResolvedValueOnce({ result: 'error' });
    await expect(service.deleteFile('x')).rejects.toThrow(/delete failed/);
  });

  it('builds preview and download URLs', () => {
    service.getFileUrl('invoices/a');
    service.getFileUrl('invoices/a', { download: true });
    expect(url).toHaveBeenNthCalledWith(1, 'invoices/a', {
      resource_type: 'raw',
      secure: true,
    });
    expect(url).toHaveBeenNthCalledWith(2, 'invoices/a', {
      resource_type: 'raw',
      secure: true,
      flags: 'attachment',
    });
  });
});
