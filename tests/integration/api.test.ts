import path from 'node:path';
import request from 'supertest';
import { createApp } from '../../src/app';
import { buildServices, createHealthCheck } from '../../src/container';
import { runMigrations } from '../../src/db/migrator';
import { createEventsRepository } from '../../src/modules/events/events.repository';
import { eventSchema } from '../../src/modules/events/events.schema';
import { createTenantsRepository } from '../../src/modules/tenants/tenants.repository';
import { createUsersRepository } from '../../src/modules/users/users.repository';
import { importMasterData } from '../../src/scripts/importMasterData';
import { mapPgError } from '../../src/utils/pgErrors';
import { ADMIN_KEY, bearer, fakeLogger, testTokenService, validEvent } from '../unit/helpers';
import { createTestDb, describeWithDb, type TestDb } from './db';

describeWithDb('PostgreSQL integration', () => {
  let db: TestDb;

  beforeAll(async () => {
    db = await createTestDb();
  });

  afterAll(async () => {
    await db?.cleanup();
  });

  const tables = async () =>
    (
      await db.pool.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY table_name`,
        [db.schema],
      )
    ).rows.map((row) => row.table_name);

  it('migrations create every table and can be rolled back and re-applied', async () => {
    expect(await tables()).toEqual([
      'events',
      'schema_migrations',
      'skus',
      'tenant_sku',
      'tenants',
      'users',
    ]);
    const rolledBack = await runMigrations(db.pool, { direction: 'down', steps: 5 });
    expect(rolledBack).toHaveLength(5);
    expect(await tables()).toEqual(['schema_migrations']);
    expect(await runMigrations(db.pool, { direction: 'up' })).toHaveLength(5);
    expect(await runMigrations(db.pool, { direction: 'up' })).toEqual([]);
  });

  it('events repository bulk-inserts with UNNEST and preserves JSON and UTC timestamps', async () => {
    const identity = { user_id: 'U1', tenant_id: 'T1' };
    const events = [
      validEvent({ event_details: { nested: { a: [1, 'two'] }, quote: 'it\'s "ok"' } }),
      validEvent({ source: 'agent', agent_name: 'Jinie', subject: 'U9' }),
    ].map((event) => ({ ...eventSchema.parse(event), ...identity }));
    expect(await createEventsRepository(db.pool).insertMany(events)).toBe(2);
    const { rows } = await db.pool.query(
      `SELECT source, agent_name, subject, event_details, created_at FROM events ORDER BY id`,
    );
    expect(rows[0].event_details).toEqual({ nested: { a: [1, 'two'] }, quote: 'it\'s "ok"' });
    expect((rows[0].created_at as Date).toISOString()).toBe('2026-01-01T04:30:00.000Z');
    expect(rows[1]).toMatchObject({ source: 'agent', agent_name: 'Jinie', subject: 'U9' });
  });

  it('tenant upsert is idempotent, returns typed columns and bumps updated_at', async () => {
    const repo = createTenantsRepository(db.pool);
    const record = {
      tenant_id: 'TX',
      tenant_name: 'Acme',
      industry: null,
      region: 'APAC',
      enabled_on: '2024-04-01',
      arr: 1234.56,
      status: 'active' as const,
      csm: null,
    };
    const [first] = await repo.upsertMany([record]);
    const [second] = await repo.upsertMany([{ ...record, tenant_name: 'Acme Ltd' }]);
    expect(first).toMatchObject({ enabled_on: '2024-04-01', arr: 1234.56 });
    expect(second.tenant_name).toBe('Acme Ltd');
    expect(second.created_at).toEqual(first.created_at);
    expect(second.updated_at.getTime()).toBeGreaterThanOrEqual(first.updated_at.getTime());
    const { rows } = await db.pool.query(
      `SELECT count(*)::int AS n FROM tenants WHERE tenant_id = 'TX'`,
    );
    expect(rows[0].n).toBe(1);
  });

  it('a user with an unknown tenant violates the foreign key (→ 422)', async () => {
    const error = await createUsersRepository(db.pool)
      .upsertMany([
        {
          user_id: 'UX',
          first_name: 'A',
          middle_name: null,
          last_name: null,
          tenant_id: 'NOPE',
          status: 'active',
        },
      ])
      .catch((e: unknown) => e);
    expect(mapPgError(error)).toMatchObject({ status: 422, code: 'REFERENCE_NOT_FOUND' });
  });

  it('imports the sample master data and is safe to re-run', async () => {
    const dir = path.resolve(__dirname, '../../data/sample');
    const first = await importMasterData(db.pool, dir);
    const second = await importMasterData(db.pool, dir);
    for (const summary of [first, second]) {
      expect(summary.tenants.loaded).toBe(3);
      expect(summary.skus.loaded).toBe(3);
      expect(summary.users.loaded).toBe(3);
      expect(summary.tenant_sku.loaded).toBe(3);
    }
    const { rows } = await db.pool.query(`SELECT count(*)::int AS n FROM users`);
    expect(rows[0].n).toBe(3);
  });

  describe('HTTP end to end', () => {
    const appFor = () =>
      createApp({
        services: buildServices({ pool: db.pool, logger: fakeLogger(), maxBatchSize: 500 }),
        logger: fakeLogger(),
        tokenService: testTokenService,
        tokenEndpointEnabled: true,
        adminApiKeys: [ADMIN_KEY],
        bodyLimit: '1mb',
        healthCheck: createHealthCheck(db.pool),
      });

    it('stores valid events from a partially invalid batch (207)', async () => {
      await db.pool.query('TRUNCATE events');
      const res = await request(appFor())
        .post('/log-events')
        .set('authorization', bearer('U42', 'T42'))
        .send([
          validEvent({ user_id: 'SPOOFED', tenant_id: 'OTHER' }),
          validEvent({ event_type: 'page_view' }),
          validEvent({ source: 'mobile' }),
          validEvent({ module: 'unknown' }),
        ])
        .expect(207);
      expect(res.body).toEqual({
        accepted: 3,
        rejected: 1,
        errors: [{ index: 3, issues: [{ field: 'module', message: 'unknown module "unknown"' }] }],
      });
      const { rows } = await db.pool.query(`SELECT DISTINCT user_id, tenant_id FROM events`);
      expect(rows).toEqual([{ user_id: 'U42', tenant_id: 'T42' }]);
      const { rows: count } = await db.pool.query(`SELECT count(*)::int AS n FROM events`);
      expect(count[0].n).toBe(3);
    });

    it('issues a test token that /log-events accepts', async () => {
      const app = appFor();
      const issued = await request(app)
        .post('/auth/token')
        .set('x-api-key', ADMIN_KEY)
        .send({ user_id: 'U77', tenant_id: 'T77' })
        .expect(201);
      await request(app)
        .post('/log-events')
        .set('authorization', `Bearer ${issued.body.token}`)
        .send([validEvent()])
        .expect(201);
      const { rows } = await db.pool.query(
        `SELECT count(*)::int AS n FROM events WHERE user_id = 'U77' AND tenant_id = 'T77'`,
      );
      expect(rows[0].n).toBe(1);
    });

    it('syncs master data through the PUT endpoints', async () => {
      const app = appFor();
      const admin = (url: string, body: object) =>
        request(app).put(url).set('x-api-key', ADMIN_KEY).send(body);
      await admin('/tenants/T9', { tenant_name: 'Nine', status: 'active', arr: '99.5' }).expect(
        200,
      );
      await admin('/skus/S9', { sku_name: 'Nine SKU' }).expect(200);
      const user = await admin('/users/U9', {
        first_name: 'Nina',
        tenant_id: 'T9',
        status: 'active',
      }).expect(200);
      expect(user.body).toMatchObject({ user_id: 'U9', tenant_id: 'T9', middle_name: null });
      const mapping = await admin('/tenants/T9/skus/S9', { status: 'enabled' }).expect(200);
      expect(mapping.body).toMatchObject({ tenant_id: 'T9', sku_id: 'S9', status: 'enabled' });
      const missing = await admin('/tenants/T9/skus/NOPE', { status: 'enabled' }).expect(422);
      expect(missing.body.error.code).toBe('REFERENCE_NOT_FOUND');
      await request(app).get('/health').expect(200);
    });
  });
});
