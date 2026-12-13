import {
  Pool,
  types,
  type PoolClient,
  type PoolConfig,
  type QueryResult,
  type QueryResultRow,
} from 'pg';

/** Anything that can run a query: the pool itself or a checked-out client inside a transaction. */
export interface Queryable {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<R>>;
}

const PG_DATE_OID = 1082;
const PG_NUMERIC_OID = 1700;

/**
 * Return DATE columns as 'YYYY-MM-DD' strings (avoids local-timezone shifts) and NUMERIC as
 * JS numbers (ARR fits comfortably in a double at 2 decimal places).
 */
export function configureTypeParsers(): void {
  types.setTypeParser(PG_DATE_OID, (value: string) => value);
  types.setTypeParser(PG_NUMERIC_OID, (value: string) => Number(value));
}

export function createPool(config: PoolConfig): Pool {
  configureTypeParsers();
  return new Pool(config);
}

export async function withTransaction<T>(
  pool: Pick<Pool, 'connect'>,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
