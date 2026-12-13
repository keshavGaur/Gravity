import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { createPool } from '../../src/db/pool';
import { runMigrations } from '../../src/db/migrator';

export const TEST_DATABASE_URL = process.env.DATABASE_URL_TEST;

/** `describe` that is skipped (with a visible reason) when no test database is configured. */
export const describeWithDb: jest.Describe = TEST_DATABASE_URL
  ? describe
  : (Object.assign(
      (name: string, fn: () => void) => describe.skip(`${name} (set DATABASE_URL_TEST to run)`, fn),
      describe,
    ) as jest.Describe);

export interface TestDb {
  pool: Pool;
  schema: string;
  cleanup(): Promise<void>;
}

/** Creates an isolated schema, points a pool's search_path at it and runs all migrations. */
export async function createTestDb(): Promise<TestDb> {
  const schema = `test_${randomBytes(6).toString('hex')}`;
  const admin = createPool({ connectionString: TEST_DATABASE_URL, max: 1 });
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.end();

  const pool = createPool({
    connectionString: TEST_DATABASE_URL,
    max: 4,
    options: `-c search_path=${schema}`,
  });
  await runMigrations(pool, { direction: 'up' });

  return {
    pool,
    schema,
    async cleanup() {
      await pool.query(`DROP SCHEMA ${schema} CASCADE`);
      await pool.end();
    },
  };
}
