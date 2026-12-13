import type { Queryable } from '../../db/pool';
import { createUpserter } from '../../db/upsert';
import type { Sku, SkuRecord } from './skus.schema';

export interface SkusRepository {
  upsertMany(records: SkuRecord[], db?: Queryable): Promise<Sku[]>;
}

const upsert = createUpserter<SkuRecord, Sku>({
  table: 'skus',
  columns: [
    { name: 'sku_id', type: 'varchar' },
    { name: 'sku_name', type: 'varchar' },
    { name: 'owner', type: 'varchar' },
  ],
  conflictKeys: ['sku_id'],
  returning: ['sku_id', 'sku_name', 'owner', 'created_at', 'updated_at'],
});

export function createSkusRepository(defaultDb: Queryable): SkusRepository {
  return { upsertMany: (records, db = defaultDb) => upsert(db, records) };
}
