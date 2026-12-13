import { z } from 'zod';
import { idSchema, optionalText, requiredText } from '../shared/schemas';

export const skuBodySchema = z
  .object({
    sku_id: idSchema.optional(),
    sku_name: requiredText(255),
    owner: optionalText(255),
  })
  .strict();

export const skuRecordSchema = skuBodySchema.extend({ sku_id: idSchema });

export const skuParamsSchema = z.object({ skuId: idSchema });

export type SkuBody = z.output<typeof skuBodySchema>;
export type SkuRecord = z.output<typeof skuRecordSchema>;

export interface Sku extends SkuRecord {
  created_at: Date;
  updated_at: Date;
}
