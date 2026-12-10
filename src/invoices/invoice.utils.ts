import dayjs from 'dayjs';

/** `YYYY-MM`, optionally followed by `-DD`. */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/;

/** Normalizes `YYYY-MM` / `YYYY-MM-DD` to `YYYY-MM`. */
export const normalizeMonth = (month: string): string => month.slice(0, 7);

/** Issue date is the last day of the billing month; due date adds the payment terms. */
export function computeInvoiceDates(
  month: string,
  paymentTermsDays: number,
): { issueDate: string; dueDate: string } {
  const issue = dayjs(`${normalizeMonth(month)}-01`).endOf('month');
  return {
    issueDate: issue.format('YYYY-MM-DD'),
    dueDate: issue.add(paymentTermsDays, 'day').format('YYYY-MM-DD'),
  };
}

const round2 = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

export function calculateInvoiceTotals(
  amount: number,
  taxPercentage?: number | null,
): { subtotal: number; taxAmount: number; totalAmount: number } {
  const subtotal = round2(Number(amount));
  const taxAmount = round2((subtotal * Number(taxPercentage ?? 0)) / 100);
  return { subtotal, taxAmount, totalAmount: round2(subtotal + taxAmount) };
}
