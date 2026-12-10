import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { UploadApiErrorResponse, UploadApiResponse } from 'cloudinary';
import { CLOUDINARY, type CloudinaryClient } from './cloudinary.provider';
import { EnvironmentVariables } from '../config/env.validation';
import { withRetry } from '../common/utils/retry.utils';

const RAW = 'raw' as const;

/**
 * Cloudinary delivery type of a stored file.
 * - `authenticated`: private; only reachable through signed, expiring links.
 * - `upload`: public (legacy files uploaded before PDFs were made private).
 */
export type DeliveryType = 'authenticated' | 'upload';

export interface StoredFile {
  publicId: string;
  deliveryType: DeliveryType;
}

export interface UploadOptions {
  /** public_id within the folder, without extension. */
  fileName: string;
  folder: string;
  /** File extension, e.g. `pdf`; Cloudinary appends it to the public_id. */
  format: string;
}

export interface FileLinks {
  previewUrl: string;
  downloadUrl: string;
  /** null for legacy public files, whose links do not expire. */
  expiresAt: Date | null;
}

const UPLOAD_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 500;

@Injectable()
export class CloudinaryService {
  private readonly logger = new Logger(CloudinaryService.name);
  private readonly linkTtlSeconds: number;
  private readonly uploadTimeoutMs: number;

  constructor(
    @Inject(CLOUDINARY) private readonly cloudinary: CloudinaryClient,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.linkTtlSeconds = config.get('PDF_URL_TTL_SECONDS', { infer: true });
    this.uploadTimeoutMs = config.get('CLOUDINARY_UPLOAD_TIMEOUT_MS', {
      infer: true,
    });
  }

  /**
   * Uploads a PDF as a private file. Transient failures (timeouts, network
   * errors, 5xx, 429) are retried. Retrying is safe: the public_id is fixed and
   * `overwrite: false`, so a retry after a lost response returns the same file.
   */
  uploadPdf(
    buffer: Buffer,
    fileName: string,
    folder = 'invoices',
  ): Promise<StoredFile> {
    return this.uploadFile(buffer, { fileName, folder, format: 'pdf' });
  }

  /**
   * Uploads any file as a private raw file, stored as `<folder>/<fileName>.<format>`,
   * with the same retries as `uploadPdf`.
   */
  uploadFile(
    buffer: Buffer,
    { fileName, folder, format }: UploadOptions,
  ): Promise<StoredFile> {
    return withRetry(
      () => this.uploadOnce(buffer, { fileName, folder, format }),
      {
        attempts: UPLOAD_ATTEMPTS,
        baseDelayMs: RETRY_BASE_DELAY_MS,
        isRetryable: (error) => this.isTransient(error),
        onRetry: (error, attempt) =>
          this.logger.warn(
            `Upload of ${fileName} failed (attempt ${attempt}/${UPLOAD_ATTEMPTS}), retrying: ${String(error)}`,
          ),
      },
    );
  }

  /**
   * Short-lived signed links for preview (inline) and download (attachment).
   * `fileName` is the name browsers save the file under, from either link; it
   * applies to private files only (legacy public links keep their own name).
   */
  getFileLinks(
    { publicId, deliveryType }: StoredFile,
    fileName?: string,
  ): FileLinks {
    const id = this.resolvePublicId(publicId);

    if (deliveryType === 'upload') {
      return {
        previewUrl: this.cloudinary.url(id, {
          resource_type: RAW,
          secure: true,
        }),
        downloadUrl: this.cloudinary.url(id, {
          resource_type: RAW,
          secure: true,
          flags: 'attachment',
        }),
        expiresAt: null,
      };
    }

    const expiresAtSeconds =
      Math.floor(Date.now() / 1000) + this.linkTtlSeconds;

    return {
      previewUrl: this.signedDownloadUrl(id, expiresAtSeconds, {
        attachment: false,
        fileName,
      }),
      downloadUrl: this.signedDownloadUrl(id, expiresAtSeconds, {
        attachment: true,
        fileName,
      }),
      expiresAt: new Date(expiresAtSeconds * 1000),
    };
  }

  async deleteFile({ publicId, deliveryType }: StoredFile): Promise<void> {
    const result = (await this.cloudinary.uploader.destroy(
      this.resolvePublicId(publicId),
      { resource_type: RAW, type: deliveryType, invalidate: true },
    )) as { result?: string };
    // 'not found' is fine: the goal (file gone) is already met.
    if (result.result !== 'ok' && result.result !== 'not found') {
      throw new Error(
        `Cloudinary delete failed: ${result.result ?? 'unknown error'}`,
      );
    }
  }

  /**
   * Converts a legacy public file into a private one (same public_id) and
   * purges the CDN cache, so its old public URL stops working.
   */
  async makePrivate(publicIdOrUrl: string): Promise<StoredFile> {
    const publicId = this.resolvePublicId(publicIdOrUrl);
    const result = (await this.cloudinary.uploader.rename(publicId, publicId, {
      resource_type: RAW,
      type: 'upload',
      to_type: 'authenticated',
      invalidate: true,
    })) as { public_id: string };
    return { publicId: result.public_id, deliveryType: 'authenticated' };
  }

  /** True if the file exists in Cloudinary with the given delivery type. */
  async exists({ publicId, deliveryType }: StoredFile): Promise<boolean> {
    try {
      await this.cloudinary.api.resource(this.resolvePublicId(publicId), {
        resource_type: RAW,
        type: deliveryType,
      });
      return true;
    } catch (error) {
      if (
        (error as { error?: { http_code?: number } }).error?.http_code === 404
      ) {
        return false;
      }
      throw error;
    }
  }

  /**
   * Signed link to Cloudinary's download API for a private file. `attachment`
   * forces a download instead of inline display. `fileName` is sent as
   * `target_filename` (without it Cloudinary names every file "file.pdf"); the
   * SDK's `private_download_url` helper cannot send it, hence the manual signing.
   */
  private signedDownloadUrl(
    publicId: string,
    expiresAt: number,
    { attachment, fileName }: { attachment: boolean; fileName?: string },
  ): string {
    const params = this.cloudinary.utils.sign_request({
      timestamp: Math.floor(Date.now() / 1000),
      public_id: publicId,
      type: 'authenticated',
      expires_at: expiresAt,
      ...(attachment && { attachment: true }),
      ...(fileName && { target_filename: fileName }),
    });
    const query = new URLSearchParams(
      Object.entries(params).map(([key, value]) => [key, String(value)]),
    );
    return `${this.cloudinary.utils.api_url('download', { resource_type: RAW })}?${query.toString()}`;
  }

  private uploadOnce(
    buffer: Buffer,
    { fileName, folder, format }: UploadOptions,
  ): Promise<StoredFile> {
    return new Promise((resolve, reject) => {
      const stream = this.cloudinary.uploader.upload_stream(
        {
          resource_type: RAW,
          type: 'authenticated',
          folder,
          public_id: fileName,
          format,
          overwrite: false,
          timeout: this.uploadTimeoutMs,
        },
        (error?: UploadApiErrorResponse, result?: UploadApiResponse) => {
          if (error) return reject(new CloudinaryUploadError(error));
          if (!result) {
            return reject(
              new Error('Cloudinary upload failed: empty response'),
            );
          }
          resolve({
            publicId: result.public_id,
            deliveryType: 'authenticated',
          });
        },
      );
      stream.end(buffer);
    });
  }

  private isTransient(error: unknown): boolean {
    if (!(error instanceof CloudinaryUploadError)) return true; // network-level
    const status = error.httpCode;
    // No status = connection error; the SDK reports its own timeout as 499.
    return (
      status === undefined || status === 499 || status === 429 || status >= 500
    );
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

export class CloudinaryUploadError extends Error {
  readonly httpCode?: number;

  constructor(error: UploadApiErrorResponse) {
    super(`Cloudinary upload failed: ${error.message}`);
    this.name = 'CloudinaryUploadError';
    this.httpCode = error.http_code;
  }
}
