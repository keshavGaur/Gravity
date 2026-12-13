import path from 'node:path';
import {
  DEFAULT_MIGRATIONS_DIR,
  listMigrationFiles,
  runMigrations,
  type FileSystem,
} from '../../../src/db/migrator';
import { queryResult } from '../helpers';

function setup(applied: string[]) {
  const client = { query: jest.fn().mockResolvedValue({}), release: jest.fn() };
  const pool = {
    query: jest.fn(async (sql: string) =>
      sql.startsWith('SELECT name')
        ? queryResult(applied.map((name) => ({ name })))
        : queryResult([]),
    ),
    connect: jest.fn().mockResolvedValue(client),
  };
  const fs: jest.Mocked<FileSystem> = {
    readdir: jest
      .fn()
      .mockResolvedValue([
        '002_b.sql',
        '001_a.sql',
        '001_a.down.sql',
        '002_b.down.sql',
        'README.md',
      ]),
    readFile: jest.fn(async (file: string, _encoding: 'utf8') => `-- ${path.basename(file)}`),
  };
  return { pool, client, fs };
}

describe('listMigrationFiles', () => {
  it('returns sorted up migrations only', async () => {
    const { fs } = setup([]);
    expect(await listMigrationFiles('/m', fs)).toEqual(['001_a.sql', '002_b.sql']);
  });

  it('reads the real migrations folder by default', async () => {
    const files = await listMigrationFiles(DEFAULT_MIGRATIONS_DIR);
    expect(files[0]).toBe('001_create_tenants.sql');
    expect(files).toContain('005_create_events.sql');
  });
});

describe('runMigrations', () => {
  it('applies pending migrations in order inside transactions, under an advisory lock', async () => {
    const { pool, client, fs } = setup(['001_a.sql']);
    const applied = await runMigrations(pool as never, { direction: 'up', dir: '/m' }, fs);
    expect(applied).toEqual(['002_b.sql']);
    expect(fs.readFile).toHaveBeenCalledWith(path.join('/m', '002_b.sql'), 'utf8');
    expect(client.query.mock.calls).toEqual([
      ['BEGIN'],
      ['-- 002_b.sql'],
      ['INSERT INTO schema_migrations (name) VALUES ($1)', ['002_b.sql']],
      ['COMMIT'],
    ]);
    const poolSql = pool.query.mock.calls.map((call) => call[0] as string);
    expect(poolSql[0]).toMatch(/CREATE TABLE IF NOT EXISTS schema_migrations/);
    expect(poolSql[1]).toBe('SELECT pg_advisory_lock($1)');
    expect(poolSql.at(-1)).toBe('SELECT pg_advisory_unlock($1)');
  });

  it('rolls back the latest N migrations using .down.sql files', async () => {
    const { pool, client, fs } = setup(['001_a.sql', '002_b.sql']);
    const rolledBack = await runMigrations(
      pool as never,
      { direction: 'down', steps: 2, dir: '/m' },
      fs,
    );
    expect(rolledBack).toEqual(['002_b.sql', '001_a.sql']);
    expect(client.query).toHaveBeenCalledWith('-- 002_b.down.sql');
    expect(client.query).toHaveBeenCalledWith('DELETE FROM schema_migrations WHERE name = $1', [
      '001_a.sql',
    ]);
  });

  it('rolls back one migration by default', async () => {
    const { pool, fs } = setup(['001_a.sql', '002_b.sql']);
    expect(await runMigrations(pool as never, { direction: 'down', dir: '/m' }, fs)).toEqual([
      '002_b.sql',
    ]);
  });

  it('releases the advisory lock when a migration fails', async () => {
    const { pool, client, fs } = setup([]);
    client.query.mockImplementation(async (sql: string) => {
      if (sql.startsWith('--')) throw new Error('syntax error');
      return {};
    });
    await expect(runMigrations(pool as never, { direction: 'up', dir: '/m' }, fs)).rejects.toThrow(
      'syntax error',
    );
    expect(pool.query).toHaveBeenLastCalledWith('SELECT pg_advisory_unlock($1)', [
      expect.any(Number),
    ]);
  });

  it('uses the default folder and file system', async () => {
    const { pool } = setup([
      '001_create_tenants.sql',
      '002_create_skus.sql',
      '003_create_users.sql',
      '004_create_tenant_sku.sql',
      '005_create_events.sql',
    ]);
    expect(await runMigrations(pool as never, { direction: 'up' })).toEqual([]);
  });
});
