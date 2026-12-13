import type { RequestHandler } from 'express';
import type { Logger } from '../observability/logger';

/** Logs one record per request once the response has been sent. */
export function requestLogger(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const startedAt = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      const route = req.route?.path ? `${req.baseUrl}${req.route.path}` : req.originalUrl;
      const level = res.statusCode >= 500 ? 'warn' : 'info';
      logger[level]('request completed', {
        'http.request.method': req.method,
        'http.route': route,
        'http.response.status_code': res.statusCode,
        duration_ms: Math.round(durationMs * 100) / 100,
      });
    });
    next();
  };
}
