import type { Pool } from 'pg';
import type { AppServices } from './app';
import type { Logger } from './observability/logger';
import { createEventsRepository } from './modules/events/events.repository';
import { createEventsService } from './modules/events/events.service';
import { createSkusRepository } from './modules/skus/skus.repository';
import { createSkusService } from './modules/skus/skus.service';
import { createTenantSkusRepository } from './modules/tenant-skus/tenantSkus.repository';
import { createTenantSkusService } from './modules/tenant-skus/tenantSkus.service';
import { createTenantsRepository } from './modules/tenants/tenants.repository';
import { createTenantsService } from './modules/tenants/tenants.service';
import { createUsersRepository } from './modules/users/users.repository';
import { createUsersService } from './modules/users/users.service';

export interface ContainerOptions {
  pool: Pool;
  logger: Logger;
  maxBatchSize: number;
}

/** Wires repositories and services. Services are transport-agnostic (HTTP today, RabbitMQ later). */
export function buildServices({ pool, logger, maxBatchSize }: ContainerOptions): AppServices {
  return {
    events: createEventsService({
      repository: createEventsRepository(pool),
      logger,
      maxBatchSize,
    }),
    tenants: createTenantsService(createTenantsRepository(pool)),
    skus: createSkusService(createSkusRepository(pool)),
    users: createUsersService(createUsersRepository(pool)),
    tenantSkus: createTenantSkusService(createTenantSkusRepository(pool)),
  };
}

export function createHealthCheck(pool: Pick<Pool, 'query'>): () => Promise<void> {
  return async () => {
    await pool.query('SELECT 1');
  };
}
