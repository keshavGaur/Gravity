import path from 'node:path';
import {
  buildEntityImports,
  chunk,
  IMPORT_CHUNK_SIZE,
  importMasterData,
  parseRecords,
  validateRecords,
  type ImportFileSystem,
} from '../../../src/scripts/importMasterData';
import { skuRecordSchema } from '../../../src/modules/skus/skus.schema';
import { queryResult } from '../helpers';

describe('parseRecords', () => {
  it('parses CSV with headers, trimming and blank-to-null', () => {
    const csv = '﻿sku_id,sku_name,owner\n S1 , Recruit ,\n\nS2,Payroll,Team\n';
    expect(parseRecords('skus.csv', csv)).toEqual([
      { sku_id: 'S1', sku_name: 'Recruit', owner: null },
      { sku_id: 'S2', sku_name: 'Payroll', owner: 'Team' },
    ]);
  });

  it('parses JSON arrays and rejects other JSON', () => {
    expect(parseRecords('skus.json', '[{"sku_id":"S1"}]')).toEqual([{ sku_id: 'S1' }]);
    expect(() => parseRecords('skus.json', '{}')).toThrow('skus.json must contain a JSON array');
  });
});

describe('validateRecords', () => {
  it('splits valid and rejected rows with 1-based row numbers', () => {
    const { valid, rejected } = validateRecords(
      [
        { sku_id: 'S1', sku_name: 'A', owner: null },
        { sku_id: 'bad id', sku_name: '' },
      ],
      skuRecordSchema,
    );
    expect(valid).toEqual([{ sku_id: 'S1', sku_name: 'A', owner: null }]);
    expect(rejected).toEqual([
      {
        row: 2,
        issues: [
          { field: 'sku_id', message: 'may only contain letters, digits, "_", ".", ":" and "-"' },
          { field: 'sku_name', message: 'must not be empty' },
        ],
      },
    ]);
  });
});

describe('chunk', () => {
  it('splits into fixed-size parts', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 2)).toEqual([]);
  });
});

describe('importMasterData', () => {
  function setup(files: Record<string, string>) {
    const client = {
      query: jest.fn(async (sql: string, params?: unknown[][]) =>
        sql.startsWith('INSERT') ? queryResult(params![0].map((id) => ({ id }))) : queryResult([]),
      ),
      release: jest.fn(),
    };
    const pool = { connect: jest.fn().mockResolvedValue(client), query: jest.fn() };
    const fs: ImportFileSystem = {
      readdir: jest.fn(async () => Object.keys(files)),
      readFile: jest.fn(async (file: string) => files[path.basename(file)]),
    };
    return { client, pool, fs };
  }

  it('loads entities in dependency order inside one transaction and reports rejects', async () => {
    const { client, pool, fs } = setup({
      'tenants.csv': 'tenant_id,tenant_name,status,arr\nT1,Acme,active,10.5\nT2,,active,\n',
      'skus.json': JSON.stringify([{ sku_id: 'S1', sku_name: 'Recruit' }]),
      'users.csv': 'user_id,first_name,tenant_id,status\nU1,Asha,T1,active\n',
      'tenant_sku.csv': 'tenant_id,sku_id,status\nT1,S1,enabled\n',
    });
    const summary = await importMasterData(pool as never, '/data', fs);

    expect(summary).toEqual({
      tenants: {
        file: 'tenants.csv',
        loaded: 1,
        rejected: [{ row: 2, issues: [{ field: 'tenant_name', message: 'is required' }] }],
      },
      skus: { file: 'skus.json', loaded: 1, rejected: [] },
      users: { file: 'users.csv', loaded: 1, rejected: [] },
      tenant_sku: { file: 'tenant_sku.csv', loaded: 1, rejected: [] },
    });
    const statements = client.query.mock.calls.map((call) => String(call[0]).split('\n')[0]);
    expect(statements).toEqual([
      'BEGIN',
      'INSERT INTO tenants (tenant_id, tenant_name, industry, region, enabled_on, arr, status, csm)',
      'INSERT INTO skus (sku_id, sku_name, owner)',
      'INSERT INTO users (user_id, first_name, middle_name, last_name, tenant_id, status)',
      'INSERT INTO tenant_sku (tenant_id, sku_id, status)',
      'COMMIT',
    ]);
  });

  it('skips missing files and rolls back on database errors', async () => {
    const { client, pool, fs } = setup({
      'users.csv': 'user_id,first_name,tenant_id,status\nU1,A,NOPE,active\n',
    });
    client.query.mockImplementation(async (sql: string) => {
      if (sql.startsWith('INSERT')) throw Object.assign(new Error('fk'), { code: '23503' });
      return queryResult([]);
    });
    await expect(importMasterData(pool as never, '/data', fs)).rejects.toThrow('fk');
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  });

  it('reports entities without a file as skipped', async () => {
    const { pool, fs } = setup({});
    expect(await importMasterData(pool as never, '/data', fs)).toEqual({
      tenants: { loaded: 0, rejected: [] },
      skus: { loaded: 0, rejected: [] },
      users: { loaded: 0, rejected: [] },
      tenant_sku: { loaded: 0, rejected: [] },
    });
  });

  it('upserts in chunks', async () => {
    const rows = Array.from({ length: IMPORT_CHUNK_SIZE + 1 }, (_, i) => `S${i},Sku ${i},`).join(
      '\n',
    );
    const { client, pool, fs } = setup({ 'skus.csv': `sku_id,sku_name,owner\n${rows}\n` });
    const summary = await importMasterData(pool as never, '/data', fs);
    expect(summary.skus.loaded).toBe(IMPORT_CHUNK_SIZE + 1);
    expect(
      client.query.mock.calls.filter((call) => String(call[0]).startsWith('INSERT')),
    ).toHaveLength(2);
  });

  it('reads real sample files from disk with the default file system', async () => {
    const { pool } = setup({});
    const client = await pool.connect();
    const summary = await importMasterData(
      pool as never,
      path.resolve(__dirname, '../../../data/sample'),
    );
    expect(summary.tenants).toMatchObject({ file: 'tenants.csv', loaded: 3, rejected: [] });
    expect(summary.tenant_sku.loaded).toBe(3);
    expect(client.release).toHaveBeenCalled();
  });

  it('buildEntityImports lists entities in dependency order', () => {
    expect(buildEntityImports({ query: jest.fn() }).map((e) => e.name)).toEqual([
      'tenants',
      'skus',
      'users',
      'tenant_sku',
    ]);
  });
});
