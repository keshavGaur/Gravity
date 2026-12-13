import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { validate } from '../../middleware/validate';
import {
  tenantSkuBodySchema,
  tenantSkuParamsSchema,
  type TenantSkuBody,
} from './tenantSkus.schema';
import type { TenantSkusService } from './tenantSkus.service';

/** PUT /tenants/:tenantId/skus/:skuId — enable/disable a SKU for a tenant. Unknown ids → 422. */
export function createTenantSkusRouter(service: TenantSkusService): Router {
  const router = Router();
  router.put(
    '/tenants/:tenantId/skus/:skuId',
    validate({ params: tenantSkuParamsSchema, body: tenantSkuBodySchema }),
    asyncHandler(async (req, res) => {
      const { tenantId, skuId } = req.params;
      res.status(200).json(await service.upsert(tenantId, skuId, req.body as TenantSkuBody));
    }),
  );
  return router;
}
