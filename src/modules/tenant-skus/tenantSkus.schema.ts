import { z } from 'zod';
import { TENANT_SKU_STATUSES } from '../../constants/enums';
import { enumOf, idSchema } from '../shared/schemas';

export const tenantSkuBodySchema = z.object({ status: enumOf(TENANT_SKU_STATUSES) }).strict();

export const tenantSkuRecordSchema = z
  .object({ tenant_id: idSchema, sku_id: idSchema, status: enumOf(TENANT_SKU_STATUSES) })
  .strict();

export const tenantSkuParamsSchema = z.object({ tenantId: idSchema, skuId: idSchema });

export type TenantSkuBody = z.output<typeof tenantSkuBodySchema>;
export type TenantSkuRecord = z.output<typeof tenantSkuRecordSchema>;

export interface TenantSku extends TenantSkuRecord {
  created_at: Date;
  updated_at: Date;
}
