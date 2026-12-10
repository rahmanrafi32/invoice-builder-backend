/** Escapes LIKE/ILIKE wildcards so user input is matched literally. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** Postgres error code for unique_violation. */
export const PG_UNIQUE_VIOLATION = '23505';
