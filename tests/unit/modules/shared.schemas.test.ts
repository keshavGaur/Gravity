import { z } from 'zod';
import {
  assertSameId,
  dateOnlySchema,
  enumOf,
  idSchema,
  isValidCalendarDate,
  numericInput,
  optionalText,
  requiredText,
} from '../../../src/modules/shared/schemas';

const issue = (schema: z.ZodTypeAny, value: unknown) => {
  const result = schema.safeParse(value);
  return result.success ? undefined : result.error.issues[0].message;
};

describe('idSchema', () => {
  it('accepts and trims valid ids', () => {
    expect(idSchema.parse(' T-1_a.b:c ')).toBe('T-1_a.b:c');
  });

  it.each([
    [undefined, 'is required'],
    [5, 'must be a string'],
    ['  ', 'must not be empty'],
    ['x'.repeat(65), 'must be at most 64 characters'],
    ['a b', 'may only contain letters, digits, "_", ".", ":" and "-"'],
    ["1'; DROP TABLE", 'may only contain letters, digits, "_", ".", ":" and "-"'],
  ])('rejects %p', (value, message) => {
    expect(issue(idSchema, value)).toBe(message);
  });
});

describe('text helpers', () => {
  it('requiredText enforces length', () => {
    expect(requiredText(3).parse(' abc ')).toBe('abc');
    expect(issue(requiredText(3), 'abcd')).toBe('must be at most 3 characters');
  });

  it('optionalText maps missing/null to null', () => {
    const schema = z.object({ a: optionalText(5) });
    expect(schema.parse({})).toEqual({ a: null });
    expect(schema.parse({ a: null })).toEqual({ a: null });
    expect(schema.parse({ a: 'x' })).toEqual({ a: 'x' });
    expect(issue(schema, { a: '' })).toBe('must not be empty');
  });
});

describe('dates', () => {
  it.each([
    ['2024-02-29', true],
    ['2023-02-29', false],
    ['2024-13-01', false],
    ['2024-1-01', false],
    ['not a date', false],
  ])('isValidCalendarDate(%s) = %s', (value, expected) => {
    expect(isValidCalendarDate(value)).toBe(expected);
  });

  it('dateOnlySchema rejects non-strings and invalid dates', () => {
    expect(issue(dateOnlySchema, 20240101)).toBe('must be a string');
    expect(issue(dateOnlySchema, '2024-04-31')).toBe('must be a valid date in YYYY-MM-DD format');
  });
});

describe('numericInput', () => {
  const schema = numericInput(z.number());
  it('converts numeric strings only', () => {
    expect(schema.parse('12.5')).toBe(12.5);
    expect(schema.parse(3)).toBe(3);
    expect(schema.safeParse('').success).toBe(false);
    expect(schema.safeParse('abc').success).toBe(false);
    expect(schema.safeParse('Infinity').success).toBe(false);
  });
});

describe('enumOf', () => {
  it('lists allowed values in the error', () => {
    expect(issue(enumOf(['a', 'b'] as const), 'c')).toBe('must be one of: a, b');
  });
});

describe('assertSameId', () => {
  it('only complains when a different body id is present', () => {
    expect(assertSameId(undefined, 'A', 'id')).toBeUndefined();
    expect(assertSameId('A', 'A', 'id')).toBeUndefined();
    expect(assertSameId('B', 'A', 'id')).toBe('id in body ("B") does not match the URL ("A")');
  });
});

describe('null handling on required fields', () => {
  it('reports null as "is required"', () => {
    expect(issue(idSchema, null)).toBe('is required');
    expect(issue(requiredText(5), null)).toBe('is required');
  });
});
