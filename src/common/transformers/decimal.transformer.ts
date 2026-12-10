import { ValueTransformer } from 'typeorm';

/**
 * Postgres returns NUMERIC/DECIMAL columns as strings (to preserve precision).
 * Convert them to numbers so the API exposes consistent numeric values.
 */
export const decimalTransformer: ValueTransformer = {
  to: (value?: number | null) => value,
  from: (value?: string | null) =>
    value === null || value === undefined ? value : Number(value),
};
