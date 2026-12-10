import { Inject, Injectable } from '@nestjs/common';
import type { UploadApiErrorResponse, UploadApiResponse } from 'cloudinary';
import { CLOUDINARY, type CloudinaryClient } from './cloudinary.provider';

const RAW = 'raw' as const;

@Injectable()
export class CloudinaryService {
  constructor(
    @Inject(CLOUDINARY) private readonly cloudinary: CloudinaryClient,
  ) {}

  /** Uploads a PDF and resolves with its Cloudinary public_id. */
  uploadPdf(
    buffer: Buffer,
    fileName: string,
    folder = 'invoices',
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const stream = this.cloudinary.uploader.upload_stream(
        {
          resource_type: RAW,
          folder,
          public_id: fileName,
          format: 'pdf',
          type: 'upload',
          access_mode: 'public',
          overwrite: false,
        },
        (error?: UploadApiErrorResponse, result?: UploadApiResponse) => {
          if (error)
            return reject(
              new Error(`Cloudinary upload failed: ${error.message}`),
            );
          if (!result)
            return reject(
              new Error('Cloudinary upload failed: empty response'),
            );
          resolve(result.public_id);
        },
      );
      stream.end(buffer);
    });
  }

  async deleteFile(publicIdOrUrl: string): Promise<void> {
    const publicId = this.resolvePublicId(publicIdOrUrl);
    const result = (await this.cloudinary.uploader.destroy(publicId, {
      resource_type: RAW,
    })) as { result?: string };
    // 'not found' is fine: the goal (file gone) is already met.
    if (result.result !== 'ok' && result.result !== 'not found') {
      throw new Error(
        `Cloudinary delete failed: ${result.result ?? 'unknown error'}`,
      );
    }
  }

  getFileUrl(
    publicIdOrUrl: string,
    options: { download?: boolean } = {},
  ): string {
    return this.cloudinary.url(this.resolvePublicId(publicIdOrUrl), {
      resource_type: RAW,
      secure: true,
      ...(options.download ? { flags: 'attachment' } : {}),
    });
  }

  /**
   * Accepts a public_id or (for legacy rows) a full delivery URL such as
   * https://res.cloudinary.com/<cloud>/raw/upload/v123/invoices/file.pdf
   * Raw public_ids keep their file extension, so it is not stripped.
   */
  private resolvePublicId(value: string): string {
    if (!/^https?:\/\//i.test(value)) return value;
    const match = new URL(value).pathname.match(/\/upload\/(?:v\d+\/)?(.+)$/);
    return match ? decodeURIComponent(match[1]) : value;
  }
}
