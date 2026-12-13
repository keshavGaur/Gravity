import request from 'supertest';
import { buildUpsertSql } from '../../../src/db/upsert';
import { createSkusRepository } from '../../../src/modules/skus/skus.repository';
import { skuBodySchema, skuRecordSchema } from '../../../src/modules/skus/skus.schema';
import { createSkusService } from '../../../src/modules/skus/skus.service';
import { createTenantSkusRepository } from '../../../src/modules/tenant-skus/tenantSkus.repository';
import {
  tenantSkuBodySchema,
  tenantSkuRecordSchema,
} from '../../../src/modules/tenant-skus/tenantSkus.schema';
import { createTenantSkusService } from '../../../src/modules/tenant-skus/tenantSkus.service';
import { createTenantsRepository } from '../../../src/modules/tenants/tenants.repository';
import {
  MAX_ARR,
  tenantBodySchema,
  tenantRecordSchema,
} from '../../../src/modules/tenants/tenants.schema';
import { createTenantsService } from '../../../src/modules/tenants/tenants.service';
import { createUsersRepository } from '../../../src/modules/users/users.repository';
import { userBodySchema, userRecordSchema } from '../../../src/modules/users/users.schema';
import { createUsersService } from '../../../src/modules/users/users.service';
import { ADMIN_KEY, buildTestApp, fakeQueryable } from '../helpers';

const messages = (
  schema: {
    safeParse: (v: unknown) => {
      success: boolean;
      error?: { issues: { path: (string | number)[]; message: string }[] };
    };
  },
  value: unknown,
) => {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error!.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

const tenantBody = {
  tenant_name: 'Acme',
  industry: 'Manufacturing',
  region: 'APAC',
  enabled_on: '2024-04-01',
  arr: 1000.5,
  status: 'active',
  csm: 'Priya',
};

describe('tenant schemas', () => {
  it('parses a full body and nulls missing optionals', () => {
    expect(tenantBodySchema.parse(tenantBody)).toEqual(tenantBody);
    expect(tenantBodySchema.parse({ tenant_name: 'A', status: 'inactive' })).toEqual({
      tenant_name: 'A',
      industry: null,
      region: null,
      enabled_on: null,
      arr: null,
      status: 'inactive',
      csm: null,
    });
  });

  it('accepts numeric strings for arr', () => {
    expect(tenantBodySchema.parse({ ...tenantBody, arr: '250.75' }).arr).toBe(250.75);
  });

  it.each([
    [{ tenant_name: undefined }, 'tenant_name: is required'],
    [{ status: 'paused' }, 'status: must be one of: active, inactive'],
    [{ enabled_on: '2024-02-30' }, 'enabled_on: must be a valid date in YYYY-MM-DD format'],
    [{ arr: -1 }, 'arr: must be zero or positive'],
    [{ arr: 10.123 }, 'arr: must have at most 2 decimal places'],
    [{ arr: MAX_ARR + 1 }, `arr: must be at most ${MAX_ARR}`],
    [{ arr: 'lots' }, 'arr: must be a number'],
    [{ industry: 'x'.repeat(101) }, 'industry: must be at most 100 characters'],
    [{ csm: 'x'.repeat(256) }, 'csm: must be at most 255 characters'],
    [{ extra: 1 }, ": Unrecognized key(s) in object: 'extra'"],
  ])('rejects %p', (override, message) => {
    expect(messages(tenantBodySchema, { ...tenantBody, ...override })).toContain(message);
  });

  it('record schema requires tenant_id', () => {
    expect(messages(tenantRecordSchema, tenantBody)).toEqual(['tenant_id: is required']);
  });
});

describe('sku, user and tenant-sku schemas', () => {
  it('validates skus', () => {
    expect(skuBodySchema.parse({ sku_name: 'Recruit' })).toEqual({
      sku_name: 'Recruit',
      owner: null,
    });
    expect(messages(skuBodySchema, { sku_name: '' })).toEqual(['sku_name: must not be empty']);
    expect(messages(skuRecordSchema, { sku_name: 'x' })).toEqual(['sku_id: is required']);
  });

  it('validates users', () => {
    const user = { first_name: 'Asha', tenant_id: 'T1', status: 'active' };
    expect(userBodySchema.parse(user)).toEqual({ ...user, middle_name: null, last_name: null });
    expect(messages(userBodySchema, { ...user, tenant_id: undefined, status: 'gone' })).toEqual([
      'tenant_id: is required',
      'status: must be one of: active, inactive',
    ]);
    expect(messages(userBodySchema, { ...user, first_name: 'x'.repeat(101) })).toEqual([
      'first_name: must be at most 100 characters',
    ]);
    expect(messages(userRecordSchema, user)).toEqual(['user_id: is required']);
  });

  it('validates tenant-sku status', () => {
    expect(tenantSkuBodySchema.parse({ status: 'enabled' })).toEqual({ status: 'enabled' });
    expect(messages(tenantSkuBodySchema, { status: 'disable' })).toEqual([
      'status: must be one of: enabled, disabled',
    ]);
    expect(messages(tenantSkuRecordSchema, { tenant_id: 'T1', status: 'enabled' })).toEqual([
      'sku_id: is required',
    ]);
  });
});

describe('repositories and services', () => {
  it.each([
    ['tenants', createTenantsRepository, 'INSERT INTO tenants'],
    ['skus', createSkusRepository, 'INSERT INTO skus'],
    ['users', createUsersRepository, 'INSERT INTO users'],
    ['tenant_sku', createTenantSkusRepository, 'INSERT INTO tenant_sku'],
  ] as const)(
    '%s repository upserts via the default or a given connection',
    async (_name, factory, sqlStart) => {
      const defaultDb = fakeQueryable([{ ok: 1 }]);
      const txDb = fakeQueryable([{ ok: 2 }]);
      const repo = factory(defaultDb) as {
        upsertMany: (rows: object[], db?: unknown) => Promise<unknown[]>;
      };
      const row = { tenant_id: 'T1', sku_id: 'S1', user_id: 'U1' };
      expect(await repo.upsertMany([row])).toEqual([{ ok: 1 }]);
      expect(await repo.upsertMany([row], txDb)).toEqual([{ ok: 2 }]);
      expect(String(defaultDb.query.mock.calls[0][0])).toMatch(new RegExp(`^${sqlStart}`));
    },
  );

  it('tenant upsert targets tenant_id and casts date/numeric columns', () => {
    const db = fakeQueryable([{}]);
    void createTenantsRepository(db).upsertMany([{ tenant_id: 'T1' } as never]);
    const sql = String(db.query.mock.calls[0][0]);
    expect(sql).toContain('$5::date[], $6::numeric[]');
    expect(sql).toContain(
      'ON CONFLICT (tenant_id) DO UPDATE SET tenant_name = EXCLUDED.tenant_name',
    );
    expect(sql).not.toContain('tenant_id = EXCLUDED.tenant_id');
  });

  it('tenant_sku upsert conflicts on the composite key', () => {
    expect(
      buildUpsertSql({
        table: 'tenant_sku',
        columns: [
          { name: 'tenant_id', type: 'varchar' },
          { name: 'sku_id', type: 'varchar' },
          { name: 'status', type: 'varchar' },
        ],
        conflictKeys: ['tenant_id', 'sku_id'],
        returning: ['*'],
      }),
    ).toContain('ON CONFLICT (tenant_id, sku_id) DO UPDATE SET status = EXCLUDED.status');
  });

  it('services pass the path id into the record', async () => {
    const repo = { upsertMany: jest.fn(async (rows: object[]) => rows) };
    await expect(
      createTenantsService(repo as never).upsert('T1', { tenant_id: 'T1' } as never),
    ).resolves.toEqual({ tenant_id: 'T1' });
    await expect(createSkusService(repo as never).upsert('S1', {} as never)).resolves.toEqual({
      sku_id: 'S1',
    });
    await expect(
      createUsersService(repo as never).upsert('U1', { tenant_id: 'T1' } as never),
    ).resolves.toEqual({ user_id: 'U1', tenant_id: 'T1' });
    await expect(
      createTenantSkusService(repo as never).upsert('T1', 'S1', { status: 'enabled' }),
    ).resolves.toEqual({
      tenant_id: 'T1',
      sku_id: 'S1',
      status: 'enabled',
    });
  });
});

describe('sync routes', () => {
  const put = (app: Parameters<typeof request>[0], url: string, body: object, key = ADMIN_KEY) =>
    request(app).put(url).set('x-api-key', key).send(body);

  it('PUT /tenants/:tenantId upserts and returns the row', async () => {
    const { app, services } = buildTestApp({ bodyLimit: '10kb' });
    services.tenants.upsert.mockResolvedValue({ tenant_id: 'T1' } as never);
    const res = await put(app, '/tenants/T1', { ...tenantBody, tenant_id: 'T1' }).expect(200);
    expect(res.body).toEqual({ tenant_id: 'T1' });
    expect(services.tenants.upsert).toHaveBeenCalledWith('T1', { ...tenantBody, tenant_id: 'T1' });
  });

  it('PUT /skus/:skuId', async () => {
    const { app, services } = buildTestApp();
    services.skus.upsert.mockResolvedValue({ sku_id: 'S1' } as never);
    await put(app, '/skus/S1', { sku_name: 'Recruit' }).expect(200);
    expect(services.skus.upsert).toHaveBeenCalledWith('S1', { sku_name: 'Recruit', owner: null });
  });

  it('PUT /users/:userId', async () => {
    const { app, services } = buildTestApp();
    services.users.upsert.mockResolvedValue({ user_id: 'U1' } as never);
    await put(app, '/users/U1', { first_name: 'A', tenant_id: 'T1', status: 'active' }).expect(200);
    expect(services.users.upsert).toHaveBeenCalledWith(
      'U1',
      expect.objectContaining({ tenant_id: 'T1' }),
    );
  });

  it('PUT /tenants/:tenantId/skus/:skuId', async () => {
    const { app, services } = buildTestApp();
    services.tenantSkus.upsert.mockResolvedValue({ status: 'disabled' } as never);
    await put(app, '/tenants/T1/skus/S1', { status: 'disabled' }).expect(200);
    expect(services.tenantSkus.upsert).toHaveBeenCalledWith('T1', 'S1', { status: 'disabled' });
  });

  it.each([
    [
      '/tenants/T1',
      { ...tenantBody, tenant_id: 'T2' },
      'tenant_id in body ("T2") does not match the URL ("T1")',
    ],
    [
      '/skus/S1',
      { sku_id: 'S2', sku_name: 'x' },
      'sku_id in body ("S2") does not match the URL ("S1")',
    ],
    [
      '/users/U1',
      { user_id: 'U2', first_name: 'A', tenant_id: 'T1', status: 'active' },
      'user_id in body ("U2") does not match the URL ("U1")',
    ],
  ])('PUT %s rejects a mismatched body id', async (url, body, message) => {
    const { app } = buildTestApp();
    const res = await put(app, url, body).expect(400);
    expect(res.body.error.message).toBe(message);
  });

  it('rejects invalid path ids and bodies with 400', async () => {
    const { app } = buildTestApp();
    const badPath = await put(app, '/users/bad%20id', {
      first_name: 'A',
      tenant_id: 'T1',
      status: 'active',
    }).expect(400);
    expect(badPath.body.error.message).toBe('Invalid request params');
    const badBody = await put(app, '/tenants/T1/skus/S1', { status: 'on' }).expect(400);
    expect(badBody.body.error.details).toEqual([
      { field: 'status', message: 'must be one of: enabled, disabled' },
    ]);
  });

  it('maps a foreign-key violation from the service to 422', async () => {
    const { app, services } = buildTestApp();
    services.users.upsert.mockRejectedValue(Object.assign(new Error('fk'), { code: '23503' }));
    const res = await put(app, '/users/U1', {
      first_name: 'A',
      tenant_id: 'NOPE',
      status: 'active',
    }).expect(422);
    expect(res.body.error.code).toBe('REFERENCE_NOT_FOUND');
  });

  it('requires the admin API key', async () => {
    const { app } = buildTestApp();
    await put(app, '/tenants/T1', tenantBody, 'not-an-admin-key').expect(401);
    await put(app, '/tenants/T1/skus/S1', { status: 'enabled' }, 'nope').expect(401);
    await request(app).put('/skus/S1').send({}).expect(401);
    await request(app).put('/users/U1').send({}).expect(401);
  });
});
