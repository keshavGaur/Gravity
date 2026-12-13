import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { validate } from '../../middleware/validate';
import { ValidationError } from '../../utils/errors';
import { assertSameId } from '../shared/schemas';
import { userBodySchema, userParamsSchema, type UserBody } from './users.schema';
import type { UsersService } from './users.service';

/** PUT /users/:userId — create or fully replace a user (idempotent). Unknown tenant → 422. */
export function createUsersRouter(service: UsersService): Router {
  const router = Router();
  router.put(
    '/users/:userId',
    validate({ params: userParamsSchema, body: userBodySchema }),
    asyncHandler(async (req, res) => {
      const { userId } = req.params;
      const body = req.body as UserBody;
      const mismatch = assertSameId(body.user_id, userId, 'user_id');
      if (mismatch) throw new ValidationError(mismatch);
      res.status(200).json(await service.upsert(userId, body));
    }),
  );
  return router;
}
