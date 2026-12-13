import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { validate } from '../../middleware/validate';
import { ValidationError } from '../../utils/errors';
import { assertSameId } from '../shared/schemas';
import { tenantBodySchema, tenantParamsSchema, type TenantBody } from './tenants.schema';
import type { TenantsService } from './tenants.service';

/** PUT /tenants/:tenantId — create or fully replace a tenant (idempotent). */
export function createTenantsRouter(service: TenantsService): Router {
  const router = Router();
  router.put(
    '/tenants/:tenantId',
    validate({ params: tenantParamsSchema, body: tenantBodySchema }),
    asyncHandler(async (req, res) => {
      const { tenantId } = req.params;
      const body = req.body as TenantBody;
      const mismatch = assertSameId(body.tenant_id, tenantId, 'tenant_id');
      if (mismatch) throw new ValidationError(mismatch);
      res.status(200).json(await service.upsert(tenantId, body));
    }),
  );
  return router;
}
