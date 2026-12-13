import { z } from 'zod';
import { USER_STATUSES } from '../../constants/enums';
import { enumOf, idSchema, optionalText, requiredText } from '../shared/schemas';

export const userBodySchema = z
  .object({
    user_id: idSchema.optional(),
    first_name: requiredText(100),
    middle_name: optionalText(100),
    last_name: optionalText(100),
    tenant_id: idSchema,
    status: enumOf(USER_STATUSES),
  })
  .strict();

export const userRecordSchema = userBodySchema.extend({ user_id: idSchema });

export const userParamsSchema = z.object({ userId: idSchema });

export type UserBody = z.output<typeof userBodySchema>;
export type UserRecord = z.output<typeof userRecordSchema>;

export interface User extends UserRecord {
  created_at: Date;
  updated_at: Date;
}
