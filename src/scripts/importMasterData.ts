import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseCsv } from 'csv-parse/sync';
import type { Pool } from 'pg';
import type { ZodTypeAny } from 'zod';
import { withTransaction, type Queryable } from '../db/pool';
import type { FieldIssue } from '../utils/errors';
import { formatZodIssues } from '../utils/zodIssues';
import { createSkusRepository } from '../modules/skus/skus.repository';
import { skuRecordSchema } from '../modules/skus/skus.schema';
import { createTenantSkusRepository } from '../modules/tenant-skus/tenantSkus.repository';
import { tenantSkuRecordSchema } from '../modules/tenant-skus/tenantSkus.schema';
import { createTenantsRepository } from '../modules/tenants/tenants.repository';
import { tenantRecordSchema } from '../modules/tenants/tenants.schema';
import { createUsersRepository } from '../modules/users/users.repository';
import { userRecordSchema } from '../modules/users/users.schema';

export const IMPORT_CHUNK_SIZE = 1000;

export interface ImportFileSystem {
  readdir(dir: string): Promise<string[]>;
  readFile(file: string, encoding: 'utf8'): Promise<string>;
}

const nodeFs: ImportFileSystem = { readdir, readFile };

interface EntityImport {
  /** File base name: `<name>.csv` or `<name>.json`. */
  name: 'tenants' | 'skus' | 'users' | 'tenant_sku';
  schema: ZodTypeAny;
  upsert: (db: Queryable, rows: never[]) => Promise<unknown[]>;
}

/** Dependency order matters: users and tenant_sku reference tenants and skus. */
export function buildEntityImports(pool: Queryable): EntityImport[] {
  const tenants = createTenantsRepository(pool);
  const skus = createSkusRepository(pool);
  const users = createUsersRepository(pool);
  const tenantSkus = createTenantSkusRepository(pool);
  return [
    {
      name: 'tenants',
      schema: tenantRecordSchema,
      upsert: (db, rows) => tenants.upsertMany(rows, db),
    },
    { name: 'skus', schema: skuRecordSchema, upsert: (db, rows) => skus.upsertMany(rows, db) },
    { name: 'users', schema: userRecordSchema, upsert: (db, rows) => users.upsertMany(rows, db) },
    {
      name: 'tenant_sku',
      schema: tenantSkuRecordSchema,
      upsert: (db, rows) => tenantSkus.upsertMany(rows, db),
    },
  ];
}

export interface RejectedRow {
  /** 1-based data row number (excluding the CSV header). */
  row: number;
  issues: FieldIssue[];
}

export interface EntitySummary {
  file?: string;
  loaded: number;
  rejected: RejectedRow[];
}

export type ImportSummary = Record<EntityImport['name'], EntitySummary>;

/** Empty CSV cells become null so optional columns are stored as NULL. */
function blankToNull(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, value === '' ? null : value]),
  );
}

export function parseRecords(fileName: string, content: string): Record<string, unknown>[] {
  if (fileName.endsWith('.json')) {
    const parsed: unknown = JSON.parse(content);
    if (!Array.isArray(parsed)) throw new Error(`${fileName} must contain a JSON array`);
    return parsed as Record<string, unknown>[];
  }
  const rows = parseCsv(content, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    bom: true,
  }) as Record<string, unknown>[];
  return rows.map(blankToNull);
}

export function validateRecords(
  records: Record<string, unknown>[],
  schema: ZodTypeAny,
): { valid: unknown[]; rejected: RejectedRow[] } {
  const valid: unknown[] = [];
  const rejected: RejectedRow[] = [];
  records.forEach((record, index) => {
    const result = schema.safeParse(record);
    if (result.success) valid.push(result.data);
    else rejected.push({ row: index + 1, issues: formatZodIssues(result.error) });
  });
  return { valid, rejected };
}

export function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/**
 * Loads tenants, skus, users and tenant_sku from `<dir>/<name>.csv|json` in one transaction.
 * Invalid rows are reported and skipped; a database error (e.g. a user whose tenant is
 * missing) rolls the whole import back. Safe to re-run: every write is an upsert.
 */
export async function importMasterData(
  pool: Pool,
  dir: string,
  fs: ImportFileSystem = nodeFs,
  entities: EntityImport[] = buildEntityImports(pool),
): Promise<ImportSummary> {
  const files = await fs.readdir(dir);
  const summary = {} as ImportSummary;

  await withTransaction(pool, async (client) => {
    for (const entity of entities) {
      const file = [`${entity.name}.csv`, `${entity.name}.json`].find((f) => files.includes(f));
      if (!file) {
        summary[entity.name] = { loaded: 0, rejected: [] };
        continue;
      }
      const records = parseRecords(file, await fs.readFile(path.join(dir, file), 'utf8'));
      const { valid, rejected } = validateRecords(records, entity.schema);
      let loaded = 0;
      for (const part of chunk(valid, IMPORT_CHUNK_SIZE)) {
        loaded += (await entity.upsert(client, part as never[])).length;
      }
      summary[entity.name] = { file, loaded, rejected };
    }
  });
  return summary;
}
