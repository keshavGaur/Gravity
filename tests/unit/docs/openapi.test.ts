import SwaggerParser from '@apidevtools/swagger-parser';
import request from 'supertest';
import { MODULES } from '../../../src/config/modules';
import { EVENT_TYPES, SOURCES } from '../../../src/constants/enums';
import {
  buildOpenApiDocument,
  EXAMPLE_EVENTS,
  EXAMPLE_SKU,
  EXAMPLE_TENANT,
  EXAMPLE_TENANT_SKU,
  EXAMPLE_TOKEN_REQUEST,
  EXAMPLE_USER,
} from '../../../src/docs/openapi';
import { tokenRequestSchema } from '../../../src/auth/auth.schema';
import { eventSchema } from '../../../src/modules/events/events.schema';
import { skuBodySchema } from '../../../src/modules/skus/skus.schema';
import { tenantSkuBodySchema } from '../../../src/modules/tenant-skus/tenantSkus.schema';
import { tenantBodySchema } from '../../../src/modules/tenants/tenants.schema';
import { userBodySchema } from '../../../src/modules/users/users.schema';
import { buildTestApp } from '../helpers';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const doc = buildOpenApiDocument({ maxBatchSize: 250, tokenEndpointEnabled: true }) as Json;

describe('OpenAPI document', () => {
  it('is a valid OpenAPI 3 document', async () => {
    await expect(SwaggerParser.validate(structuredClone(doc) as never)).resolves.toBeDefined();
  });

  it('uses the configured batch limit and version', () => {
    const body = doc.paths['/log-events'].post.requestBody.content['application/json'].schema;
    expect(body).toMatchObject({ minItems: 1, maxItems: 250 });
    expect(doc.info.version).toBe('1.0.0');
    expect((buildOpenApiDocument({ maxBatchSize: 1, version: '2.3.4' }) as Json).info.version).toBe(
      '2.3.4',
    );
  });

  it('documents Bearer auth for events and leaves out identity fields', () => {
    expect(doc.paths['/log-events'].post.security).toEqual([{ BearerAuth: [] }]);
    expect(doc.components.securitySchemes.BearerAuth).toMatchObject({
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });
    expect(doc.components.schemas.Event.properties.user_id).toBeUndefined();
    expect(doc.components.schemas.Event.required).not.toContain('tenant_id');
  });

  it('documents /auth/token only when the endpoint is enabled', async () => {
    const without = buildOpenApiDocument({ maxBatchSize: 1 }) as Json;
    expect(without.paths['/auth/token']).toBeUndefined();
    expect(without.components.schemas.TokenRequest).toBeUndefined();
    expect(without.tags.map((t: Json) => t.name)).not.toContain('Auth');
    await expect(SwaggerParser.validate(structuredClone(without) as never)).resolves.toBeDefined();
    expect(doc.paths['/auth/token'].post.security).toEqual([{ AdminApiKey: [] }]);
  });

  it('takes enums from the same constants the validators use', () => {
    const event = doc.components.schemas.Event.properties;
    expect(event.module.enum).toEqual(Object.keys(MODULES));
    expect(event.source.enum).toEqual([...SOURCES]);
    expect(event.event_type.enum).toEqual([...EVENT_TYPES]);
  });

  it('ships examples that pass the real validators', () => {
    for (const event of EXAMPLE_EVENTS) expect(eventSchema.safeParse(event).success).toBe(true);
    expect(tenantBodySchema.safeParse(EXAMPLE_TENANT).success).toBe(true);
    expect(skuBodySchema.safeParse(EXAMPLE_SKU).success).toBe(true);
    expect(userBodySchema.safeParse(EXAMPLE_USER).success).toBe(true);
    expect(tenantSkuBodySchema.safeParse(EXAMPLE_TENANT_SKU).success).toBe(true);
    expect(tokenRequestSchema.safeParse(EXAMPLE_TOKEN_REQUEST).success).toBe(true);
  });

  it('documents only routes that exist in the app', async () => {
    const { app } = buildTestApp();
    for (const [path, operations] of Object.entries(doc.paths as Json)) {
      for (const method of Object.keys(operations)) {
        const url = path.replace(/\{[^}]+\}/g, 'X1');
        const res = await (request(app) as unknown as Json)[method](url);
        expect([200, 401]).toContain(res.status);
      }
    }
  });
});

describe('docs routes', () => {
  it('serve the spec and Swagger UI without an API key', async () => {
    const { app } = buildTestApp({ apiDocs: buildOpenApiDocument({ maxBatchSize: 10 }) });
    const spec = await request(app).get('/openapi.json').expect(200);
    expect(spec.body.info.title).toBe('EventsTracker API');
    await request(app).get('/docs').expect(301);
    const ui = await request(app).get('/docs/').expect(200);
    expect(ui.text).toContain('swagger-ui');
    expect(ui.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
    await request(app).get('/docs/swagger-ui-init.js').expect(200);
  });

  it('are not mounted when docs are disabled', async () => {
    const { app } = buildTestApp();
    await request(app).get('/openapi.json').expect(404);
    await request(app).get('/docs/').expect(404);
  });
});
