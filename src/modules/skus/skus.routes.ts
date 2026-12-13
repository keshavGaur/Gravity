import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { validate } from '../../middleware/validate';
import { ValidationError } from '../../utils/errors';
import { assertSameId } from '../shared/schemas';
import { skuBodySchema, skuParamsSchema, type SkuBody } from './skus.schema';
import type { SkusService } from './skus.service';

/** PUT /skus/:skuId — create or fully replace a SKU (idempotent). */
export function createSkusRouter(service: SkusService): Router {
  const router = Router();
  router.put(
    '/skus/:skuId',
    validate({ params: skuParamsSchema, body: skuBodySchema }),
    asyncHandler(async (req, res) => {
      const { skuId } = req.params;
      const body = req.body as SkuBody;
      const mismatch = assertSameId(body.sku_id, skuId, 'sku_id');
      if (mismatch) throw new ValidationError(mismatch);
      res.status(200).json(await service.upsert(skuId, body));
    }),
  );
  return router;
}
