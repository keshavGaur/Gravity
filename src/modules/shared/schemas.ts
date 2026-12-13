import { z } from 'zod';

export const ID_PATTERN = /^[A-Za-z0-9_.:-]+$/;

/** Treats `null` like a missing value so required fields report "is required" for both. */
const nullAsMissing = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => (value === null ? undefined : value), schema);

/** Identifiers coming from the main product (tenant, user, sku ids). */
export const idSchema = nullAsMissing(
  z
    .string({ required_error: 'is required', invalid_type_error: 'must be a string' })
    .trim()
    .min(1, 'must not be empty')
    .max(64, 'must be at most 64 characters')
    .regex(ID_PATTERN, 'may only contain letters, digits, "_", ".", ":" and "-"'),
);

export const requiredText = (max: number) =>
  nullAsMissing(
    z
      .string({ required_error: 'is required', invalid_type_error: 'must be a string' })
      .trim()
      .min(1, 'must not be empty')
      .max(max, `must be at most ${max} characters`),
  );

/** Optional text: omitted or null are both stored as NULL. */
export const optionalText = (max: number) =>
  requiredText(max)
    .nullish()
    .transform((value) => value ?? null);

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidCalendarDate(value: string): boolean {
  const match = DATE_ONLY.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export const dateOnlySchema = z
  .string({ invalid_type_error: 'must be a string' })
  .refine(isValidCalendarDate, 'must be a valid date in YYYY-MM-DD format');

/** Treats numeric strings (e.g. from CSV) as numbers; anything else is left for zod to reject. */
export const numericInput = <T extends z.ZodTypeAny>(inner: T) =>
  z.preprocess(
    (value) =>
      typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))
        ? Number(value)
        : value,
    inner,
  );

export const enumOf = <T extends readonly [string, ...string[]]>(values: T) =>
  z.enum(values, {
    errorMap: () => ({ message: `must be one of: ${values.join(', ')}` }),
  });

/** Rejects a body id that disagrees with the id in the URL path. */
export function assertSameId(
  bodyId: string | undefined,
  pathId: string,
  field: string,
): string | undefined {
  return bodyId !== undefined && bodyId !== pathId
    ? `${field} in body ("${bodyId}") does not match the URL ("${pathId}")`
    : undefined;
}
