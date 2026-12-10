// pdfmake's server-side printer has no published typings.
declare module 'pdfmake/src/printer' {
  import type {
    TDocumentDefinitions,
    TFontDictionary,
  } from 'pdfmake/interfaces';

  interface PdfKitDocument {
    on(event: 'data', listener: (chunk: Buffer) => void): this;
    on(event: 'end', listener: () => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
    end(): void;
  }

  export default class PdfPrinter {
    constructor(fonts: TFontDictionary);
    createPdfKitDocument(definition: TDocumentDefinitions): PdfKitDocument;
  }
}
