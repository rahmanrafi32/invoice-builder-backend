import { Injectable, Logger } from '@nestjs/common';
import dayjs from 'dayjs';
import PdfPrinter from 'pdfmake/src/printer';
import type {
  Content,
  TDocumentDefinitions,
  TFontDictionary,
} from 'pdfmake/interfaces';
import { Invoice } from './entities/invoice.entity';
import { User } from '../users/entities/user.entity';
import { Client } from '../clients/entities/client.entity';
import { calculateInvoiceTotals } from './invoice.utils';

const COLORS = {
  accent: '#5f7f95',
  title: '#8fa3ad',
  highlight: '#fff9cc',
  highlightBorder: '#f0e6a6',
  stripe: '#e6eef5',
  grid: '#c5d0d8',
  text: '#333',
  muted: '#444',
  footer: '#6c8ea0',
  emphasis: '#c0392b',
};

const EMPTY_ROWS = 10;

const highlightLayout = {
  fillColor: () => COLORS.highlight,
  hLineColor: () => COLORS.highlightBorder,
  vLineColor: () => COLORS.highlightBorder,
  hLineWidth: () => 0.5,
  vLineWidth: () => 0.5,
};

/** Renders invoice PDFs with pdfmake (no headless browser required). */
@Injectable()
export class InvoicePdfService {
  private readonly logger = new Logger(InvoicePdfService.name);
  private readonly printer: PdfPrinter;

  constructor() {
    // Fonts are decoded once per process instead of per request.
    this.printer = new PdfPrinter(this.loadFonts());
  }

  render(invoice: Invoice, user: User, client: Client): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      try {
        const doc = this.printer.createPdfKitDocument(
          this.buildDefinition(invoice, user, client),
        );
        const chunks: Buffer[] = [];
        doc.on('data', (chunk: Buffer) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
        doc.end();
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  buildDefinition(
    invoice: Invoice,
    user: User,
    client: Client,
  ): TDocumentDefinitions {
    const { subtotal, taxAmount, totalAmount } = calculateInvoiceTotals(
      invoice.amount,
      invoice.taxPercentage,
    );
    const symbol = this.currencySymbol(invoice.currency);
    const money = (value: number) => this.formatNumber(value);
    const issueDate = dayjs(invoice.issueDate).format('DD/MM/YYYY');
    const monthName = dayjs(`${invoice.month.slice(0, 7)}-01`).format(
      'MMMM YYYY',
    );
    const hasTax = Number(invoice.taxPercentage ?? 0) > 0;

    const headerCell = (
      text: string,
      alignment: 'left' | 'right' = 'left',
    ) => ({
      text,
      bold: true,
      color: '#fff',
      fillColor: COLORS.accent,
      alignment,
      margin: [6, 6, 6, 6] as [number, number, number, number],
    });

    const emptyRows = Array.from({ length: EMPTY_ROWS }, (_, idx) => {
      const fillColor = idx % 2 === 0 ? COLORS.stripe : '#ffffff';
      return Array.from({ length: 4 }, () => ({
        text: '',
        margin: [0, 5, 0, 5] as [number, number, number, number],
        fillColor,
      }));
    });

    const highlighted = (text: string): Content => ({
      table: {
        body: [
          [{ text, bold: true, margin: [8, 4, 8, 4], color: COLORS.text }],
        ],
      },
      layout: highlightLayout,
    });

    const bankLines = [
      ['Bank Name', user.bankName],
      ['Bank Account No', user.accountNumber],
      ['Bank Branch Name', user.branchName],
      ['Routing Code', user.routingCode],
      ['SWIFT Code', user.swiftCode],
    ]
      .filter(([, value]) => Boolean(value))
      .map(([label, value]) => `${label} - ${value}`)
      .join('\n');

    const clientAddress = [client.address, client.city, client.country]
      .filter(Boolean)
      .join(', ');

    const content: Content[] = [
      // ---------- Header ----------
      {
        stack: [
          {
            columns: [
              { width: '*', text: '' },
              {
                width: 'auto',
                text: 'Invoice',
                fontSize: 34,
                italics: true,
                color: COLORS.title,
                alignment: 'right',
              },
            ],
          },
          {
            columns: [
              {
                width: '*',
                stack: [
                  {
                    text: user.senderName,
                    fontSize: 16,
                    bold: true,
                    margin: [0, 8, 0, 4],
                  },
                  {
                    table: {
                      body: [
                        [
                          {
                            text: user.senderAddress,
                            margin: [8, 5, 8, 5],
                            fontSize: 10,
                            bold: true,
                            color: COLORS.text,
                          },
                        ],
                      ],
                    },
                    layout: highlightLayout,
                  },
                ],
              },
              {
                width: 'auto',
                table: {
                  widths: ['auto', 'auto'],
                  body: [
                    [
                      {
                        text: 'Date:',
                        bold: true,
                        color: COLORS.accent,
                        margin: [0, 2, 6, 2],
                      },
                      highlighted(issueDate),
                    ],
                    [
                      {
                        text: 'Invoice #:',
                        bold: true,
                        color: COLORS.accent,
                        margin: [0, 2, 6, 2],
                      },
                      highlighted(
                        `${user.invoicePrefix}-${invoice.invoiceNumber}`,
                      ),
                    ],
                  ],
                },
                layout: { hLineWidth: () => 0, vLineWidth: () => 0 },
                margin: [0, 6, 0, 0],
              },
            ],
          },
        ],
        margin: [0, 0, 0, 18],
      },

      // ---------- Bill to ----------
      {
        columns: [
          { width: 35, text: 'To:', bold: true, margin: [0, 4, 0, 0] },
          {
            width: '*',
            stack: [
              { text: client.name, bold: true, margin: [0, 0, 0, 4] },
              {
                text: clientAddress,
                fontSize: 10,
                color: COLORS.muted,
                lineHeight: 1.4,
              },
            ],
          },
        ],
        margin: [0, 8, 0, 14],
      },

      // ---------- Line items ----------
      {
        table: {
          headerRows: 1,
          widths: [50, '*', 80, 80],
          body: [
            [
              headerCell('Sr. No.'),
              headerCell('Description'),
              headerCell('Unit Price', 'right'),
              headerCell('Line Total', 'right'),
            ],
            [
              { text: '1', alignment: 'center', margin: [0, 6, 0, 6] },
              {
                text: `Professional Services for the month of ${monthName}`,
                margin: [0, 6, 0, 6],
              },
              {
                text: `${symbol} ${money(subtotal)}`,
                alignment: 'right',
                margin: [0, 6, 0, 6],
              },
              {
                text: `${symbol} ${money(subtotal)}`,
                alignment: 'right',
                margin: [0, 6, 0, 6],
              },
            ],
            ...emptyRows,
          ],
        },
        layout: {
          hLineColor: () => COLORS.grid,
          vLineColor: () => COLORS.grid,
        },
        margin: [0, 0, 0, 6],
      },

      // ---------- Payment details & totals ----------
      {
        columns: [
          {
            width: '55%',
            stack: [
              { text: 'Please make checks payable to', fontSize: 10 },
              {
                text: [
                  { text: 'Wire transfer to credit of - ', fontSize: 10 },
                  {
                    text: user.accountHolderName,
                    color: COLORS.emphasis,
                    bold: true,
                    fontSize: 10,
                  },
                ],
                margin: [0, 2, 0, 6],
              },
              { text: bankLines, fontSize: 10.5, lineHeight: 1.5 },
            ],
          },
          {
            width: '45%',
            table: {
              widths: ['*', 'auto', 80],
              body: [
                [
                  { text: 'Subtotal', alignment: 'right' },
                  { text: symbol, alignment: 'center' },
                  { text: money(subtotal), alignment: 'right' },
                ],
                [
                  {
                    text: hasTax
                      ? `Tax (${Number(invoice.taxPercentage)}%)`
                      : 'Tax',
                    alignment: 'right',
                  },
                  { text: symbol, alignment: 'center' },
                  { text: hasTax ? money(taxAmount) : '-', alignment: 'right' },
                ],
                [
                  {
                    text: 'Total',
                    bold: true,
                    alignment: 'right',
                    margin: [0, 6, 0, 6],
                  },
                  { text: symbol, bold: true, alignment: 'center' },
                  { text: money(totalAmount), bold: true, alignment: 'right' },
                ],
              ],
            },
            layout: {
              hLineWidth: (i: number) => (i === 2 ? 1 : 0),
              hLineColor: () => '#000',
              vLineWidth: () => 0,
            },
          },
        ],
        margin: [0, 4, 0, 10],
      },
    ];

    if (invoice.notes) {
      content.push({
        stack: [
          {
            text: 'Notes',
            bold: true,
            fontSize: 10,
            color: COLORS.accent,
            margin: [0, 0, 0, 2],
          },
          { text: invoice.notes, fontSize: 10, color: COLORS.muted },
        ],
        margin: [0, 4, 0, 6],
      });
    }

    // ---------- Footer ----------
    content.push({
      text: user.senderAddress,
      alignment: 'center',
      fontSize: 9,
      color: COLORS.footer,
      margin: [0, 12, 0, 0],
      decoration: 'underline',
      decorationColor: '#ccc',
    });

    return { pageSize: 'A4', pageMargins: [40, 40, 40, 30], content };
  }

  private formatNumber(value: number): string {
    return new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  }

  private currencySymbol(currency: string): string {
    try {
      return (
        new Intl.NumberFormat('en-US', { style: 'currency', currency })
          .formatToParts(0)
          .find((part) => part.type === 'currency')?.value ?? currency
      );
    } catch {
      return currency; // unknown/legacy code: print it as-is
    }
  }

  private loadFonts(): TFontDictionary {
    // pdfmake ships Roboto as base64 strings in its virtual file system.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const vfs = require('pdfmake/build/vfs_fonts') as Record<string, string>;
    const font = (file: string): Buffer => {
      if (!vfs[file]) {
        this.logger.error(`pdfmake font missing: ${file}`);
        throw new Error(`pdfmake font missing: ${file}`);
      }
      return Buffer.from(vfs[file], 'base64');
    };

    return {
      Roboto: {
        normal: font('Roboto-Regular.ttf'),
        bold: font('Roboto-Medium.ttf'),
        italics: font('Roboto-Italic.ttf'),
        bolditalics: font('Roboto-MediumItalic.ttf'),
      },
    } as unknown as TFontDictionary;
  }
}
