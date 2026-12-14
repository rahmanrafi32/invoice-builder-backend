/** Largest payment advice accepted, in bytes. */
export const PAYMENT_ADVICE_MAX_BYTES = 10 * 1024 * 1024;

/** Multipart field that carries the payment advice file. */
export const PAYMENT_ADVICE_FIELD = 'paymentAdvice';

/** Cloudinary folder for payment advice files. */
export const PAYMENT_ADVICE_FOLDER = 'payment-advices';

export type PaymentAdviceFormat = 'pdf' | 'jpg' | 'png' | 'webp';

/** The parts of a Multer upload used here (kept local: no @types/multer). */
export interface UploadedFileData {
  buffer: Buffer;
  size: number;
}

const startsWith = (buffer: Buffer, bytes: number[], offset = 0) =>
  buffer.length >= offset + bytes.length &&
  bytes.every((byte, i) => buffer[offset + i] === byte);

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/**
 * Identifies an accepted payment advice from its content, not its name or the
 * client-supplied MIME type (both can be anything). Returns null otherwise.
 */
export function detectPaymentAdviceFormat(
  buffer: Buffer,
): PaymentAdviceFormat | null {
  if (startsWith(buffer, ascii('%PDF-'))) return 'pdf';
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'jpg';
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'png';
  }
  if (
    startsWith(buffer, ascii('RIFF')) &&
    startsWith(buffer, ascii('WEBP'), 8)
  ) {
    return 'webp';
  }
  return null;
}
