import type { TenantsRepository } from './tenants.repository';
import type { Tenant, TenantBody } from './tenants.schema';

export interface TenantsService {
  upsert(tenantId: string, body: TenantBody): Promise<Tenant>;
}

export function createTenantsService(repository: TenantsRepository): TenantsService {
  return {
    async upsert(tenantId, body) {
      const [tenant] = await repository.upsertMany([{ ...body, tenant_id: tenantId }]);
      return tenant;
    },
  };
}
