import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { UnauthorizedError } from '../utils/errors';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/** Requires an `x-api-key` header matching one of `validKeys` (constant-time comparison). */
export function apiKeyAuth(validKeys: readonly string[]): RequestHandler {
  const validDigests = validKeys.map(digest);
  return (req, _res, next) => {
    const provided = req.header('x-api-key');
    if (!provided) {
      next(new UnauthorizedError());
      return;
    }
    const providedDigest = digest(provided);
    const ok = validDigests.some((valid) => timingSafeEqual(valid, providedDigest));
    next(ok ? undefined : new UnauthorizedError());
  };
}
