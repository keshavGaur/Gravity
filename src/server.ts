// Must be first: patches http/express/pg before they are loaded.
import { otelSdk } from './instrumentation';
import { createApp } from './app';
import { createJwtTokenService } from './auth/tokenService';
import { loadEnv } from './config/env';
import { buildServices, createHealthCheck } from './container';
import { createPool } from './db/pool';
import { buildOpenApiDocument } from './docs/openapi';
import { logger } from './observability/logger';

const env = loadEnv();
const pool = createPool({ connectionString: env.DATABASE_URL, max: env.DB_POOL_MAX });
pool.on('error', (error) => logger.error('idle database client error', error));

const app = createApp({
  services: buildServices({ pool, logger, maxBatchSize: env.MAX_BATCH_SIZE }),
  logger,
  tokenService: createJwtTokenService({
    secret: env.JWT_SECRET,
    expiresInSeconds: env.JWT_EXPIRES_IN_SECONDS,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
  }),
  tokenEndpointEnabled: env.JWT_TOKEN_ENDPOINT_ENABLED,
  adminApiKeys: env.ADMIN_API_KEYS,
  bodyLimit: env.BODY_LIMIT,
  healthCheck: createHealthCheck(pool),
  apiDocs: env.API_DOCS_ENABLED
    ? buildOpenApiDocument({
        maxBatchSize: env.MAX_BATCH_SIZE,
        tokenEndpointEnabled: env.JWT_TOKEN_ENDPOINT_ENABLED,
        version: process.env.npm_package_version,
      })
    : undefined,
});

const server = app.listen(env.PORT, () => {
  if (env.JWT_TOKEN_ENDPOINT_ENABLED) {
    logger.warn(
      'POST /auth/token is enabled: anyone with an admin key can mint JWTs (testing only)',
    );
  }
  logger.info('events-tracker listening', {
    port: env.PORT,
    env: env.NODE_ENV,
    docs: env.API_DOCS_ENABLED ? `http://localhost:${env.PORT}/docs` : 'disabled',
  });
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('shutting down', { signal });
  server.close();
  await pool.end();
  await otelSdk?.shutdown();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
