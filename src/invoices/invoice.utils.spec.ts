import {
  calculateInvoiceTotals,
  computeInvoiceDates,
  MONTH_PATTERN,
  normalizeMonth,
} from './invoice.utils';

describe('invoice utils', () => {
  describe('MONTH_PATTERN', () => {
    it.each(['2025-04', '2025-04-01', '2025-12-31'])('accepts %s', (v) => {
      expect(MONTH_PATTERN.test(v)).toBe(true);
    });

    it.each(['2025-13', '2025-4', 'April', '2025-04-32', ''])(
      'rejects %s',
      (v) => {
        expect(MONTH_PATTERN.test(v)).toBe(false);
      },
    );
  });

  it('normalizes a month to YYYY-MM', () => {
    expect(normalizeMonth('2025-04-01')).toBe('2025-04');
    expect(normalizeMonth('2025-04')).toBe('2025-04');
  });

  it('uses the last day of the month as issue date and adds payment terms', () => {
    expect(computeInvoiceDates('2024-02', 7)).toEqual({
      issueDate: '2024-02-29',
      dueDate: '2024-03-07',
    });
    expect(computeInvoiceDates('2025-04-15', 0)).toEqual({
      issueDate: '2025-04-30',
      dueDate: '2025-04-30',
    });
  });

  it('calculates tax and totals rounded to cents', () => {
    expect(calculateInvoiceTotals(5000, 10)).toEqual({
      subtotal: 5000,
      taxAmount: 500,
      totalAmount: 5500,
    });
    expect(calculateInvoiceTotals(99.99, 7.5)).toEqual({
      subtotal: 99.99,
      taxAmount: 7.5,
      totalAmount: 107.49,
    });
    expect(calculateInvoiceTotals(100, null)).toEqual({
      subtotal: 100,
      taxAmount: 0,
      totalAmount: 100,
    });
  });
});
