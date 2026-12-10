import { readFileSync } from 'node:fs';
import { create as createFont, type Font } from 'fontkit';
import type { TFontDictionary } from 'pdfmake/interfaces';

/** A run of text rendered with a single font (pdfmake inline text node). */
export interface TextRun {
  text: string;
  font?: string;
}

interface FontFamilySource {
  family: string;
  regular: string;
  bold: string;
  /** Defaults to the regular/bold files when the family has no italics. */
  italics?: string;
  boldItalics?: string;
}

export const DEFAULT_FONT = 'Roboto';

/**
 * Font families in fallback order. Roboto (pdfmake's default) covers Latin,
 * Greek and Cyrillic; the Noto families add scripts and currency symbols
 * Roboto lacks (e.g. Bengali text and ৳, Devanagari, Thai and ฿).
 * Right-to-left scripts (Arabic, Hebrew) and CJK are not supported.
 */
const FONT_SOURCES: FontFamilySource[] = [
  {
    family: DEFAULT_FONT,
    regular: 'pdfmake/fonts/Roboto/Roboto-Regular.ttf',
    bold: 'pdfmake/fonts/Roboto/Roboto-Medium.ttf',
    italics: 'pdfmake/fonts/Roboto/Roboto-Italic.ttf',
    boldItalics: 'pdfmake/fonts/Roboto/Roboto-MediumItalic.ttf',
  },
  {
    family: 'NotoSansBengali',
    regular:
      '@expo-google-fonts/noto-sans-bengali/400Regular/NotoSansBengali_400Regular.ttf',
    bold: '@expo-google-fonts/noto-sans-bengali/700Bold/NotoSansBengali_700Bold.ttf',
  },
  {
    family: 'NotoSansDevanagari',
    regular:
      '@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf',
    bold: '@expo-google-fonts/noto-sans-devanagari/700Bold/NotoSansDevanagari_700Bold.ttf',
  },
  {
    family: 'NotoSansThai',
    regular:
      '@expo-google-fonts/noto-sans-thai/400Regular/NotoSansThai_400Regular.ttf',
    bold: '@expo-google-fonts/noto-sans-thai/700Bold/NotoSansThai_700Bold.ttf',
  },
];

// Combining marks, joiners and variation selectors must stay with their base character.
const ATTACHES_TO_PREVIOUS = /^(?:\p{M}|\u200C|\u200D|[\uFE00-\uFE0F])$/u;
// Spaces, digits, punctuation: keep them in the surrounding run when possible.
const SCRIPT_NEUTRAL = /[\p{Script=Common}\p{Script=Inherited}]/u;

/**
 * Loads every font file once and picks, per character, the first font that
 * actually contains the glyph (pdfmake has no automatic font fallback).
 */
export class PdfFontRegistry {
  readonly dictionary: TFontDictionary;
  private readonly coverage: { family: string; font: Font }[];

  constructor() {
    this.dictionary = {};
    this.coverage = [];

    for (const source of FONT_SOURCES) {
      const regular = readFileSync(require.resolve(source.regular));
      const bold = readFileSync(require.resolve(source.bold));
      this.dictionary[source.family] = {
        normal: regular,
        bold,
        italics: source.italics
          ? readFileSync(require.resolve(source.italics))
          : regular,
        bolditalics: source.boldItalics
          ? readFileSync(require.resolve(source.boldItalics))
          : bold,
      };
      this.coverage.push({ family: source.family, font: createFont(regular) });
    }
  }

  /**
   * Splits text into runs that each use a font able to render them.
   * Returns the plain string when the default font covers everything.
   */
  text(value: string | null | undefined): string | TextRun[] {
    const text = value ?? '';
    const runs: TextRun[] = [];
    let current: { text: string; family: string } | undefined;

    for (const char of text) {
      const codePoint = char.codePointAt(0)!;
      const keepCurrent =
        current &&
        (ATTACHES_TO_PREVIOUS.test(char) ||
          (SCRIPT_NEUTRAL.test(char) && this.has(current.family, codePoint)));
      const family = keepCurrent
        ? current!.family
        : this.familyFor(codePoint, current?.family);

      if (current && current.family === family) {
        current.text += char;
      } else {
        if (current) runs.push(this.toRun(current));
        current = { text: char, family };
      }
    }
    if (current) runs.push(this.toRun(current));

    return runs.length <= 1 && !runs[0]?.font ? text : runs;
  }

  /** True when every character can be rendered by one of the fonts. */
  canRender(value: string): boolean {
    return [...value].every((char) =>
      this.coverage.some(({ font }) =>
        font.hasGlyphForCodePoint(char.codePointAt(0)!),
      ),
    );
  }

  private familyFor(codePoint: number, fallback?: string): string {
    return (
      this.coverage.find(({ font }) => font.hasGlyphForCodePoint(codePoint))
        ?.family ??
      fallback ??
      DEFAULT_FONT
    );
  }

  private has(family: string, codePoint: number): boolean {
    return (
      this.coverage
        .find((entry) => entry.family === family)
        ?.font.hasGlyphForCodePoint(codePoint) ?? false
    );
  }

  private toRun({ text, family }: { text: string; family: string }): TextRun {
    return family === DEFAULT_FONT ? { text } : { text, font: family };
  }
}
