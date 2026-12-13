import { types } from 'pg';
import { configureTypeParsers, createPool, withTransaction } from '../../../src/db/pool';

function fakePool() {
  const client = { query: jest.fn().mockResolvedValue({}), release: jest.fn() };
  return { client, pool: { connect: jest.fn().mockResolvedValue(client) } };
}

describe('withTransaction', () => {
  it('commits and returns the result', async () => {
    const { pool, client } = fakePool();
    const result = await withTransaction(pool as never, async (c) => {
      await c.query('SELECT 1');
      return 'done';
    });
    expect(result).toBe('done');
    expect(client.query.mock.calls.map((call) => call[0])).toEqual(['BEGIN', 'SELECT 1', 'COMMIT']);
    expect(client.release).toHaveBeenCalled();
  });

  it('rolls back and rethrows on failure', async () => {
    const { pool, client } = fakePool();
    await expect(
      withTransaction(pool as never, async () => {
        throw new Error('fail');
      }),
    ).rejects.toThrow('fail');
    expect(client.query.mock.calls.map((call) => call[0])).toEqual(['BEGIN', 'ROLLBACK']);
    expect(client.release).toHaveBeenCalled();
  });
});

describe('type parsers', () => {
  it('returns DATE as string and NUMERIC as number', () => {
    configureTypeParsers();
    expect(types.getTypeParser(1082, 'text')('2024-01-31')).toBe('2024-01-31');
    expect(types.getTypeParser(1700, 'text')('123.45')).toBe(123.45);
  });

  it('createPool returns a lazily-connecting pool', async () => {
    const pool = createPool({ connectionString: 'postgres://u:p@localhost:1/db', max: 1 });
    expect(pool.totalCount).toBe(0);
    await pool.end();
  });
});
