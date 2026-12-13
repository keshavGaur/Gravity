import { z } from 'zod';
import { TENANT_STATUSES } from '../../constants/enums';
import {
  dateOnlySchema,
  enumOf,
  idSchema,
  numericInput,
  optionalText,
  requiredText,
} from '../shared/schemas';

export const MAX_ARR = 999_999_999_999.99;

const arrSchema = numericInput(
  z
    .number({ invalid_type_error: 'must be a number' })
    .finite('must be a finite number')
    .nonnegative('must be zero or positive')
    .max(MAX_ARR, `must be at most ${MAX_ARR}`)
    .refine((value) => Number(value.toFixed(2)) === value, 'must have at most 2 decimal places'),
);

export const tenantBodySchema = z
  .object({
    tenant_id: idSchema.optional(),
    tenant_name: requiredText(255),
    industry: optionalText(100),
    region: optionalText(100),
    enabled_on: dateOnlySchema.nullish().transform((value) => value ?? null),
    arr: arrSchema.nullish().transform((value) => (value ?? null) as number | null),
    status: enumOf(TENANT_STATUSES),
    csm: optionalText(255),
  })
  .strict();

/** A complete tenant record (used by the import script and future message consumers). */
export const tenantRecordSchema = tenantBodySchema.extend({ tenant_id: idSchema });

export const tenantParamsSchema = z.object({ tenantId: idSchema });

export type TenantBody = z.output<typeof tenantBodySchema>;
export type TenantRecord = z.output<typeof tenantRecordSchema>;

export interface Tenant extends TenantRecord {
  created_at: Date;
  updated_at: Date;
}
