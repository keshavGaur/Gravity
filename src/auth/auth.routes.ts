import { Router } from 'express';
import { validate } from '../middleware/validate';
import { tokenRequestSchema, type TokenRequest } from './auth.schema';
import type { TokenService } from './tokenService';

/**
 * POST /auth/token — TESTING ONLY. Signs the JWT payload given in the body.
 * Mounted only when JWT_TOKEN_ENDPOINT_ENABLED=true, and behind the admin API key.
 */
export function createAuthRouter(tokens: Pick<TokenService, 'issue'>): Router {
  const router = Router();
  router.post('/auth/token', validate({ body: tokenRequestSchema }), (req, res) => {
    res.status(201).json(tokens.issue(req.body as TokenRequest));
  });
  return router;
}
