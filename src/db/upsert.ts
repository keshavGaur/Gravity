import type { QueryResultRow } from 'pg';
import type { Queryable } from './pool';

export interface UpsertColumn<T> {
  name: Extract<keyof T, string>;
  /** PostgreSQL type used for the UNNEST array cast, e.g. 'varchar', 'date', 'numeric'. */
  type: string;
}

export interface UpsertSpec<T> {
  table: string;
  columns: UpsertColumn<T>[];
  /** Primary-key columns used for ON CONFLICT. */
  conflictKeys: Extract<keyof T, string>[];
  returning: string[];
}

/**
 * Builds `INSERT … SELECT * FROM UNNEST(…) ON CONFLICT … DO UPDATE` so any number of rows is
 * upserted with one statement and a fixed number of parameters (one array per column).
 * Identifiers come from the static spec only — never from user input.
 */
export function buildUpsertSql<T>(spec: UpsertSpec<T>): string {
  const names = spec.columns.map((column) => column.name);
  const arrays = spec.columns.map((column, i) => `$${i + 1}::${column.type}[]`);
  const updates = names
    .filter((name) => !spec.conflictKeys.includes(name))
    .map((name) => `${name} = EXCLUDED.${name}`)
    .concat('updated_at = now()');
  return [
    `INSERT INTO ${spec.table} (${names.join(', ')})`,
    `SELECT * FROM UNNEST(${arrays.join(', ')})`,
    `ON CONFLICT (${spec.conflictKeys.join(', ')}) DO UPDATE SET ${updates.join(', ')}`,
    `RETURNING ${spec.returning.join(', ')}`,
  ].join('\n');
}

/** Keeps the last occurrence of each key (Postgres rejects one statement touching a row twice). */
export function dedupeByKeys<T>(rows: T[], keys: (keyof T)[]): T[] {
  const byKey = new Map<string, T>();
  for (const row of rows) {
    byKey.set(JSON.stringify(keys.map((key) => row[key])), row);
  }
  return [...byKey.values()];
}

export function createUpserter<T, R extends QueryResultRow>(spec: UpsertSpec<T>) {
  const sql = buildUpsertSql(spec);
  return async (db: Queryable, rows: T[]): Promise<R[]> => {
    const unique = dedupeByKeys(rows, spec.conflictKeys);
    if (unique.length === 0) return [];
    const params = spec.columns.map((column) => unique.map((row) => row[column.name]));
    const result = await db.query<R>(sql, params);
    return result.rows;
  };
}
