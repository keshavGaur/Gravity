import express, { type Express } from 'express';
import helmet from 'helmet';
import { createAuthRouter } from './auth/auth.routes';
import type { TokenService } from './auth/tokenService';
import { createDocsRouter } from './docs/docs.routes';
import type { OpenApiDocument } from './docs/openapi';
import { apiKeyAuth } from './middleware/apiKeyAuth';
import { asyncHandler } from './middleware/asyncHandler';
import { jwtAuth } from './middleware/jwtAuth';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';
import type { Logger } from './observability/logger';
import { createEventsRouter } from './modules/events/events.routes';
import type { EventsService } from './modules/events/events.service';
import { createSkusRouter } from './modules/skus/skus.routes';
import type { SkusService } from './modules/skus/skus.service';
import { createTenantSkusRouter } from './modules/tenant-skus/tenantSkus.routes';
import type { TenantSkusService } from './modules/tenant-skus/tenantSkus.service';
import { createTenantsRouter } from './modules/tenants/tenants.routes';
import type { TenantsService } from './modules/tenants/tenants.service';
import { createUsersRouter } from './modules/users/users.routes';
import type { UsersService } from './modules/users/users.service';

export interface AppServices {
  events: EventsService;
  tenants: TenantsService;
  skus: SkusService;
  users: UsersService;
  tenantSkus: TenantSkusService;
}

export interface AppOptions {
  services: AppServices;
  logger: Logger;
  /** Verifies the Bearer JWT on /log-events (and issues test tokens when enabled). */
  tokenService: TokenService;
  /** TESTING ONLY: mount POST /auth/token (admin key required). */
  tokenEndpointEnabled: boolean;
  adminApiKeys: readonly string[];
  bodyLimit: string;
  /** Resolves when the database is reachable. */
  healthCheck: () => Promise<void>;
  /** When given, serves Swagger UI at /docs and the spec at /openapi.json (no API key needed). */
  apiDocs?: OpenApiDocument;
}

export function createApp(options: AppOptions): Express {
  const { services, logger } = options;
  const app = express();

  app.disable('x-powered-by');
  if (options.apiDocs) app.use(createDocsRouter(options.apiDocs));
  app.use(helmet());
  app.use(requestLogger(logger));
  app.use(express.json({ limit: options.bodyLimit }));

  app.get(
    '/health',
    asyncHandler(async (_req, res) => {
      try {
        await options.healthCheck();
        res.status(200).json({ status: 'ok' });
      } catch (error) {
        logger.error('health check failed', error);
        res.status(503).json({ status: 'unavailable' });
      }
    }),
  );

  const adminAuth = apiKeyAuth(options.adminApiKeys);

  app.use('/log-events', jwtAuth(options.tokenService));
  app.use(createEventsRouter(services.events));

  if (options.tokenEndpointEnabled) {
    app.use('/auth/token', adminAuth);
    app.use(createAuthRouter(options.tokenService));
  }

  app.use(['/tenants', '/skus', '/users'], adminAuth);
  app.use(createTenantSkusRouter(services.tenantSkus));
  app.use(createTenantsRouter(services.tenants));
  app.use(createSkusRouter(services.skus));
  app.use(createUsersRouter(services.users));

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return app;
}
