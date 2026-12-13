import request from 'supertest';
import { buildServices, createHealthCheck } from '../../src/container';
import { bearer, buildTestApp, fakeLogger } from './helpers';

describe('app', () => {
  it('GET /health is open and reports ok', async () => {
    const { app, healthCheck } = buildTestApp();
    const res = await request(app).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(healthCheck).toHaveBeenCalled();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('GET /health returns 503 when the database is down', async () => {
    const { app, logger } = buildTestApp({
      healthCheck: jest.fn().mockRejectedValue(new Error('down')),
    });
    await request(app).get('/health').expect(503, { status: 'unavailable' });
    expect(logger.error).toHaveBeenCalledWith('health check failed', expect.any(Error));
  });

  it('returns 404 JSON for unknown routes', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/nope').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects malformed JSON and bodies over the limit', async () => {
    const { app } = buildTestApp({ bodyLimit: '100b' });
    await request(app)
      .post('/log-events')
      .set('authorization', bearer())
      .set('content-type', 'application/json')
      .send('[{')
      .expect(400);
    await request(app)
      .post('/log-events')
      .set('authorization', bearer())
      .send([{ blob: 'x'.repeat(500) }])
      .expect(413);
  });
});

describe('container', () => {
  it('wires every service', () => {
    const pool = { query: jest.fn() };
    const services = buildServices({ pool: pool as never, logger: fakeLogger(), maxBatchSize: 10 });
    expect(Object.keys(services).sort()).toEqual([
      'events',
      'skus',
      'tenantSkus',
      'tenants',
      'users',
    ]);
  });

  it('health check runs SELECT 1', async () => {
    const pool = { query: jest.fn().mockResolvedValue({}) };
    await createHealthCheck(pool as never)();
    expect(pool.query).toHaveBeenCalledWith('SELECT 1');
  });
});
