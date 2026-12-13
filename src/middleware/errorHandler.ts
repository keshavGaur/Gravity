import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from '../observability/logger';
import { AppError, NotFoundError } from '../utils/errors';
import { mapPgError } from '../utils/pgErrors';

interface BodyParserError {
  type?: string;
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`Route ${req.method} ${req.path} not found`));
};

function toAppError(error: unknown): AppError | undefined {
  const bodyParserType = (error as BodyParserError | null | undefined)?.type;
  if (bodyParserType === 'entity.parse.failed') {
    return new AppError(400, 'INVALID_JSON', 'Request body is not valid JSON');
  }
  if (bodyParserType === 'entity.too.large') {
    return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  }
  const mapped = mapPgError(error);
  return mapped instanceof AppError ? mapped : undefined;
}

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error, req, res, _next) => {
    const appError = toAppError(error);
    if (appError) {
      res.status(appError.status).json({
        error: { code: appError.code, message: appError.message, details: appError.details },
      });
      return;
    }
    logger.error('unhandled error', error, {
      'http.request.method': req.method,
      'url.path': req.path,
    });
    res
      .status(500)
      .json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } });
  };
}
