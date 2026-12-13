import type { Queryable } from '../../db/pool';
import { createUpserter } from '../../db/upsert';
import type { Tenant, TenantRecord } from './tenants.schema';

export interface TenantsRepository {
  upsertMany(records: TenantRecord[], db?: Queryable): Promise<Tenant[]>;
}

const upsert = createUpserter<TenantRecord, Tenant>({
  table: 'tenants',
  columns: [
    { name: 'tenant_id', type: 'varchar' },
    { name: 'tenant_name', type: 'varchar' },
    { name: 'industry', type: 'varchar' },
    { name: 'region', type: 'varchar' },
    { name: 'enabled_on', type: 'date' },
    { name: 'arr', type: 'numeric' },
    { name: 'status', type: 'varchar' },
    { name: 'csm', type: 'varchar' },
  ],
  conflictKeys: ['tenant_id'],
  returning: [
    'tenant_id',
    'tenant_name',
    'industry',
    'region',
    'enabled_on',
    'arr',
    'status',
    'csm',
    'created_at',
    'updated_at',
  ],
});

export function createTenantsRepository(defaultDb: Queryable): TenantsRepository {
  return { upsertMany: (records, db = defaultDb) => upsert(db, records) };
}
