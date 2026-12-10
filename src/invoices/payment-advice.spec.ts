import { detectPaymentAdviceFormat } from './payment-advice';

describe('detectPaymentAdviceFormat', () => {
  const bytes = (...values: number[]) => Buffer.from(values);

  it.each([
    ['pdf', Buffer.from('%PDF-1.7\n...')],
    ['jpg', bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10)],
    ['png', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)],
    [
      'webp',
      Buffer.concat([
        Buffer.from('RIFF'),
        bytes(1, 2, 3, 4),
        Buffer.from('WEBPVP8 '),
      ]),
    ],
  ])('recognises %s by its content', (format, buffer) => {
    expect(detectPaymentAdviceFormat(buffer)).toBe(format);
  });

  it.each([
    ['HTML', Buffer.from('<!doctype html><script>')],
    ['SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">')],
    ['a RIFF file that is not WebP', Buffer.from('RIFF....WAVEfmt ')],
    ['an empty file', Buffer.alloc(0)],
    ['a truncated signature', Buffer.from('%PD')],
  ])('rejects %s', (_label, buffer) => {
    expect(detectPaymentAdviceFormat(buffer)).toBeNull();
  });
});
