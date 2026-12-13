import type { Queryable } from '../../db/pool';
import { createUpserter } from '../../db/upsert';
import type { TenantSku, TenantSkuRecord } from './tenantSkus.schema';

export interface TenantSkusRepository {
  upsertMany(records: TenantSkuRecord[], db?: Queryable): Promise<TenantSku[]>;
}

const upsert = createUpserter<TenantSkuRecord, TenantSku>({
  table: 'tenant_sku',
  columns: [
    { name: 'tenant_id', type: 'varchar' },
    { name: 'sku_id', type: 'varchar' },
    { name: 'status', type: 'varchar' },
  ],
  conflictKeys: ['tenant_id', 'sku_id'],
  returning: ['tenant_id', 'sku_id', 'status', 'created_at', 'updated_at'],
});

export function createTenantSkusRepository(defaultDb: Queryable): TenantSkusRepository {
  return { upsertMany: (records, db = defaultDb) => upsert(db, records) };
}
