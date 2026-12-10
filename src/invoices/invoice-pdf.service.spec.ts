import { InvoicePdfService } from './invoice-pdf.service';
import { Invoice } from './entities/invoice.entity';
import { User } from '../users/entities/user.entity';
import { Client } from '../clients/entities/client.entity';

describe('InvoicePdfService', () => {
  const service = new InvoicePdfService();

  const user = Object.assign(new User(), {
    senderName: 'John Doe LLC',
    senderAddress: '123 Main St',
    invoicePrefix: 'INV',
    bankName: 'Chase',
    accountNumber: '123',
    accountHolderName: 'John Doe',
    branchName: null,
    routingCode: null,
    swiftCode: 'CHASUS33',
  });
  const client = Object.assign(new Client(), {
    name: 'Acme',
    address: '456 Business Blvd',
    city: 'LA',
    country: null,
  });
  const invoice = Object.assign(new Invoice(), {
    invoiceNumber: 7,
    month: '2025-04',
    issueDate: '2025-04-30',
    amount: 1000,
    currency: 'EUR',
    taxPercentage: 10,
    notes: 'Thanks!',
  });

  it('renders a valid PDF', async () => {
    const pdf = await service.render(invoice, user, client);
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.length).toBeGreaterThan(1000);
  });

  it('prints currency, tax and total, and omits empty bank fields', () => {
    const json = JSON.stringify(service.buildDefinition(invoice, user, client));
    expect(json).toContain('INV-7');
    expect(json).toContain('€');
    expect(json).toContain('Tax (10%)');
    expect(json).toContain('1,100.00');
    expect(json).toContain('SWIFT Code - CHASUS33');
    expect(json).not.toContain('null');
    expect(json).toContain('Thanks!');
  });

  it('renders non-Latin names with a font that supports them', async () => {
    const bengaliClient = Object.assign(new Client(), {
      name: 'রহমান ট্রেডার্স',
      address: 'শ্রীমঙ্গল, সিলেট',
      city: null,
      country: 'Bangladesh',
    });
    const definition = JSON.stringify(
      service.buildDefinition(invoice, user, bengaliClient),
    );
    expect(definition).toContain('"font":"NotoSansBengali"');

    const pdf = await service.render(invoice, user, bengaliClient);
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.toString('latin1')).toContain('NotoSansBengali');
  });

  it('falls back to the currency code when no font has the symbol', () => {
    const uah = Object.assign(new Invoice(), { ...invoice, currency: 'UAH' });
    const json = JSON.stringify(service.buildDefinition(uah, user, client));
    expect(json).not.toContain('₴');
    expect(json).toContain('UAH');
  });
});
