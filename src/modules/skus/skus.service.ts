import type { SkusRepository } from './skus.repository';
import type { Sku, SkuBody } from './skus.schema';

export interface SkusService {
  upsert(skuId: string, body: SkuBody): Promise<Sku>;
}

export function createSkusService(repository: SkusRepository): SkusService {
  return {
    async upsert(skuId, body) {
      const [sku] = await repository.upsertMany([{ ...body, sku_id: skuId }]);
      return sku;
    },
  };
}
