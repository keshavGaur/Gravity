import { AppError } from './errors';

interface PgLikeError {
  code?: unknown;
  detail?: unknown;
  constraint?: unknown;
}

function isPgError(error: unknown): error is PgLikeError & Error {
  return error instanceof Error && typeof (error as PgLikeError).code === 'string';
}

/**
 * Translates well-known PostgreSQL errors into client-facing AppErrors.
 * Anything unrecognised is returned unchanged (and ends up as a 500).
 */
export function mapPgError(error: unknown): unknown {
  if (!isPgError(error)) return error;
  const details = { constraint: error.constraint, detail: error.detail };
  switch (error.code) {
    case '23503':
      return new AppError(422, 'REFERENCE_NOT_FOUND', 'Referenced record does not exist', details);
    case '23505':
      return new AppError(409, 'CONFLICT', 'Record already exists', details);
    case '23514':
      return new AppError(
        422,
        'CONSTRAINT_VIOLATION',
        'Value violates a database constraint',
        details,
      );
    case '22001':
      return new AppError(422, 'VALUE_TOO_LONG', 'Value too long for column', details);
    default:
      return error;
  }
}
