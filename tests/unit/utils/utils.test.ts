import { z } from 'zod';
import {
  AppError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../../src/utils/errors';
import { mapPgError } from '../../../src/utils/pgErrors';
import { formatZodIssues } from '../../../src/utils/zodIssues';

describe('errors', () => {
  it('carry status, code and details', () => {
    expect(new ValidationError('bad', [{ field: 'x', message: 'y' }])).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'bad',
      details: [{ field: 'x', message: 'y' }],
      name: 'ValidationError',
    });
    expect(new UnauthorizedError()).toMatchObject({
      status: 401,
      message: 'Missing or invalid API key',
    });
    expect(new NotFoundError()).toMatchObject({ status: 404, message: 'Resource not found' });
    expect(new AppError(418, 'TEAPOT', 'short and stout')).toBeInstanceOf(Error);
  });
});

describe('formatZodIssues', () => {
  it('joins paths and labels root issues', () => {
    const nested = z.object({ a: z.object({ b: z.string() }) }).safeParse({ a: { b: 1 } });
    const root = z.string().safeParse(1);
    expect(nested.success || formatZodIssues(nested.error)).toEqual([
      { field: 'a.b', message: 'Expected string, received number' },
    ]);
    expect(root.success || formatZodIssues(root.error)[0].field).toBe('(root)');
  });
});

describe('mapPgError', () => {
  const pgError = (code: string) =>
    Object.assign(new Error('pg'), { code, constraint: 'c', detail: 'd' });

  it.each([
    ['23503', 422, 'REFERENCE_NOT_FOUND'],
    ['23505', 409, 'CONFLICT'],
    ['23514', 422, 'CONSTRAINT_VIOLATION'],
    ['22001', 422, 'VALUE_TOO_LONG'],
  ])('maps %s to %i %s', (code, status, appCode) => {
    expect(mapPgError(pgError(code))).toMatchObject({
      status,
      code: appCode,
      details: { constraint: 'c', detail: 'd' },
    });
  });

  it('returns unknown errors unchanged', () => {
    const other = pgError('XX000');
    const plain = new Error('plain');
    expect(mapPgError(other)).toBe(other);
    expect(mapPgError(plain)).toBe(plain);
    expect(mapPgError('text')).toBe('text');
  });
});
