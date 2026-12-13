import type { RequestHandler, Response } from 'express';
import type { AuthContext, TokenService } from '../auth/tokenService';
import { UnauthorizedError } from '../utils/errors';

const BEARER = /^Bearer\s+(\S+)$/i;

/** Requires `Authorization: Bearer <jwt>` and stores the verified identity in `res.locals.auth`. */
export function jwtAuth(tokens: Pick<TokenService, 'verify'>): RequestHandler {
  return (req, res, next) => {
    const match = BEARER.exec(req.header('authorization') ?? '');
    if (!match) {
      next(
        new UnauthorizedError(
          'Missing or malformed Authorization header (expected "Bearer <token>")',
        ),
      );
      return;
    }
    try {
      res.locals.auth = tokens.verify(match[1]);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** The identity set by `jwtAuth`. Only call from routes mounted behind it. */
export function getAuth(res: Response): AuthContext {
  return res.locals.auth as AuthContext;
}
