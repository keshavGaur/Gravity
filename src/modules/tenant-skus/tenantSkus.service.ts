import type { TenantSkusRepository } from './tenantSkus.repository';
import type { TenantSku, TenantSkuBody } from './tenantSkus.schema';

export interface TenantSkusService {
  upsert(tenantId: string, skuId: string, body: TenantSkuBody): Promise<TenantSku>;
}

export function createTenantSkusService(repository: TenantSkusRepository): TenantSkusService {
  return {
    async upsert(tenantId, skuId, body) {
      const [mapping] = await repository.upsertMany([
        { tenant_id: tenantId, sku_id: skuId, status: body.status },
      ]);
      return mapping;
    },
  };
}
