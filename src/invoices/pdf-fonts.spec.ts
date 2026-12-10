import { PdfFontRegistry } from './pdf-fonts';

describe('PdfFontRegistry', () => {
  const fonts = new PdfFontRegistry();

  it('keeps plain Latin text as a string (default font)', () => {
    expect(fonts.text('Acme Corp, 123 Main St. € 5,000')).toBe(
      'Acme Corp, 123 Main St. € 5,000',
    );
    expect(fonts.text(null)).toBe('');
  });

  it('switches to a Noto font for Bengali and keeps conjuncts together', () => {
    expect(fonts.text('Acme শ্রীমঙ্গল, Dhaka')).toEqual([
      { text: 'Acme ' },
      { text: 'শ্রীমঙ্গল, ', font: 'NotoSansBengali' },
      { text: 'Dhaka' },
    ]);
  });

  it('handles Devanagari and Thai', () => {
    expect(fonts.text('नमस्ते')).toEqual([
      { text: 'नमस्ते', font: 'NotoSansDevanagari' },
    ]);
    expect(fonts.text('สวัสดี')).toEqual([
      { text: 'สวัสดี', font: 'NotoSansThai' },
    ]);
  });

  it('renders symbols missing from Roboto with a font that has them', () => {
    expect(fonts.text('৳ 500')).toEqual([
      { text: '৳ 500', font: 'NotoSansBengali' },
    ]);
    expect(fonts.canRender('৳')).toBe(true);
    expect(fonts.canRender('₴')).toBe(false); // no embedded font has it
  });
});
