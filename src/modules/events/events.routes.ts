import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { getAuth } from '../../middleware/jwtAuth';
import type { EventsService } from './events.service';

/**
 * POST /log-events — body: array of events. Requires `Authorization: Bearer <jwt>`;
 * user_id and tenant_id are taken from the token.
 * 201 all stored · 207 some stored, some rejected · 400 none stored.
 */
export function createEventsRouter(service: EventsService): Router {
  const router = Router();
  router.post(
    '/log-events',
    asyncHandler(async (req, res) => {
      const result = await service.logEvents(req.body, getAuth(res));
      const status = result.rejected === 0 ? 201 : result.accepted === 0 ? 400 : 207;
      res.status(status).json(result);
    }),
  );
  return router;
}
