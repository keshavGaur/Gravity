import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import { withTransaction } from './pool';

/** Repo-root `migrations/` folder; resolves the same from src/db and dist/db. */
export const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

/** Arbitrary constant so concurrent deploys don't run migrations twice. */
const ADVISORY_LOCK_ID = 7_413_001;

export interface MigrationOptions {
  direction: 'up' | 'down';
  /** Only for `down`: how many applied migrations to roll back (default 1). */
  steps?: number;
  dir?: string;
}

export interface FileSystem {
  readdir(dir: string): Promise<string[]>;
  readFile(file: string, encoding: 'utf8'): Promise<string>;
}

const nodeFs: FileSystem = { readdir, readFile };

export async function listMigrationFiles(dir: string, fs: FileSystem = nodeFs): Promise<string[]> {
  const files = await fs.readdir(dir);
  return files.filter((file) => file.endsWith('.sql') && !file.endsWith('.down.sql')).sort();
}

/** Applies pending migrations (up) or rolls back the latest ones (down). Returns affected names. */
export async function runMigrations(
  pool: Pool,
  options: MigrationOptions,
  fs: FileSystem = nodeFs,
): Promise<string[]> {
  const dir = options.dir ?? DEFAULT_MIGRATIONS_DIR;
  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name varchar(255) PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`,
  );
  await pool.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_ID]);
  try {
    const { rows } = await pool.query<{ name: string }>(
      'SELECT name FROM schema_migrations ORDER BY name',
    );
    const applied = rows.map((row) => row.name);

    if (options.direction === 'up') {
      const pending = (await listMigrationFiles(dir, fs)).filter((file) => !applied.includes(file));
      for (const file of pending) {
        const sql = await fs.readFile(path.join(dir, file), 'utf8');
        await withTransaction(pool, async (client) => {
          await client.query(sql);
          await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        });
      }
      return pending;
    }

    const toRollBack = applied.slice(-(options.steps ?? 1)).reverse();
    for (const file of toRollBack) {
      const sql = await fs.readFile(path.join(dir, file.replace(/\.sql$/, '.down.sql')), 'utf8');
      await withTransaction(pool, async (client) => {
        await client.query(sql);
        await client.query('DELETE FROM schema_migrations WHERE name = $1', [file]);
      });
    }
    return toRollBack;
  } finally {
    await pool.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_ID]);
  }
}
