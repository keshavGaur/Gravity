import type { QueryResult } from 'pg';
import { createApp, type AppOptions, type AppServices } from '../../src/app';
import { createJwtTokenService } from '../../src/auth/tokenService';
import type { Logger } from '../../src/observability/logger';

export const TEST_JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
export const testTokenService = createJwtTokenService({
  secret: TEST_JWT_SECRET,
  expiresInSeconds: 3600,
});

/** `Authorization` header value for a token carrying the given identity. */
export function bearer(user_id = 'U1', tenant_id = 'T1'): string {
  return `Bearer ${testTokenService.issue({ user_id, tenant_id }).token}`;
}
export const ADMIN_KEY = 'admin-key';

export function fakeLogger(): jest.Mocked<Logger> {
  return { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
}

export function queryResult<R>(rows: R[], rowCount = rows.length): QueryResult<R & object> {
  return { rows, rowCount, command: '', oid: 0, fields: [] } as unknown as QueryResult<R & object>;
}

export function fakeQueryable(rows: unknown[] = [], rowCount?: number) {
  return { query: jest.fn().mockResolvedValue(queryResult(rows, rowCount)) };
}

export function fakeServices(): { [K in keyof AppServices]: jest.Mocked<AppServices[K]> } {
  return {
    events: { logEvents: jest.fn() },
    tenants: { upsert: jest.fn() },
    skus: { upsert: jest.fn() },
    users: { upsert: jest.fn() },
    tenantSkus: { upsert: jest.fn() },
  };
}

export function buildTestApp(overrides: Partial<AppOptions> = {}) {
  const services = fakeServices();
  const logger = fakeLogger();
  const healthCheck = jest.fn().mockResolvedValue(undefined);
  const app = createApp({
    services,
    logger,
    tokenService: testTokenService,
    tokenEndpointEnabled: true,
    adminApiKeys: [ADMIN_KEY],
    bodyLimit: '1kb',
    healthCheck,
    ...overrides,
  });
  return { app, services, logger, healthCheck };
}

export function validEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    module: 'recruit',
    submodule: 'candidate',
    source: 'web',
    event_type: 'click',
    screen: 'candidate_list',
    event_details: { button: 'shortlist' },
    created_at: '2026-01-01T10:00:00+05:30',
    ...overrides,
  };
}
