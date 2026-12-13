import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { apiKeyAuth } from '../../../src/middleware/apiKeyAuth';
import { asyncHandler } from '../../../src/middleware/asyncHandler';
import { errorHandler, notFoundHandler } from '../../../src/middleware/errorHandler';
import { requestLogger } from '../../../src/middleware/requestLogger';
import { validate } from '../../../src/middleware/validate';
import { fakeLogger } from '../helpers';

function appWith(...handlers: express.RequestHandler[]) {
  const logger = fakeLogger();
  const app = express();
  app.use(express.json());
  app.post('/t/:id', ...handlers, (req, res) => {
    res.json({ params: req.params, body: req.body });
  });
  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return { app, logger };
}

describe('apiKeyAuth', () => {
  const { app } = appWith(apiKeyAuth(['k1', 'k2']));

  it('accepts any configured key', async () => {
    await request(app).post('/t/1').set('x-api-key', 'k2').expect(200);
  });

  it.each([[undefined], ['wrong']])('rejects key %s with 401', async (key) => {
    const req = request(app).post('/t/1');
    if (key) req.set('x-api-key', key);
    const res = await req.expect(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });
});

describe('validate', () => {
  const { app } = appWith(
    validate({
      params: z.object({ id: z.string().regex(/^\d+$/) }),
      body: z.object({ n: z.coerce.number() }),
    }),
  );

  it('replaces params and body with parsed values', async () => {
    const res = await request(app).post('/t/7').send({ n: '3' }).expect(200);
    expect(res.body).toEqual({ params: { id: '7' }, body: { n: 3 } });
  });

  it('reports params issues first', async () => {
    const res = await request(app).post('/t/x').send({ n: 'a' }).expect(400);
    expect(res.body.error).toMatchObject({
      message: 'Invalid request params',
      details: [{ field: 'id' }],
    });
  });

  it('reports body issues', async () => {
    const res = await request(app).post('/t/1').send({ n: 'a' }).expect(400);
    expect(res.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Invalid request body',
    });
  });

  it('skips parts without a schema', async () => {
    const { app: bodyOnly } = appWith(validate({ body: z.object({}).passthrough() }));
    await request(bodyOnly).post('/t/x').send({ a: 1 }).expect(200);
  });
});

describe('errorHandler', () => {
  const build = (error: unknown) => {
    const logger = fakeLogger();
    const app = express();
    app.get('/boom', () => {
      throw error;
    });
    app.use(errorHandler(logger));
    return { app, logger };
  };

  it('maps pg foreign-key errors to 422', async () => {
    const { app } = build(
      Object.assign(new Error('fk'), { code: '23503', constraint: 'users_tenant_id_fkey' }),
    );
    const res = await request(app).get('/boom').expect(422);
    expect(res.body.error.code).toBe('REFERENCE_NOT_FOUND');
  });

  it('hides unexpected errors behind a 500 and logs them', async () => {
    const error = new Error('secret');
    const { app, logger } = build(error);
    const res = await request(app).get('/boom').expect(500);
    expect(res.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
    });
    expect(logger.error).toHaveBeenCalledWith('unhandled error', error, expect.any(Object));
  });

  it('treats a null error value as an unexpected error', () => {
    const logger = fakeLogger();
    const json = jest.fn();
    const res = { status: jest.fn(() => ({ json })) };
    errorHandler(logger)(null, { method: 'GET', path: '/x' } as never, res as never, jest.fn());
    expect(res.status).toHaveBeenCalledWith(500);
    expect(logger.error).toHaveBeenCalled();
  });

  it('returns 400 for malformed JSON and 413 for oversized bodies', async () => {
    const logger = fakeLogger();
    const app = express();
    app.use(express.json({ limit: '10b' }));
    app.post('/x', (_req, res) => {
      res.end();
    });
    app.use(errorHandler(logger));
    const bad = await request(app)
      .post('/x')
      .set('content-type', 'application/json')
      .send('{"a":')
      .expect(400);
    expect(bad.body.error.code).toBe('INVALID_JSON');
    const big = await request(app)
      .post('/x')
      .send({ a: 'x'.repeat(50) })
      .expect(413);
    expect(big.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('notFoundHandler', () => {
  it('returns 404 with the route', async () => {
    const { app } = appWith();
    const res = await request(app).get('/missing').expect(404);
    expect(res.body.error).toEqual({ code: 'NOT_FOUND', message: 'Route GET /missing not found' });
  });
});

describe('asyncHandler', () => {
  it('forwards rejections to the error handler', async () => {
    const logger = fakeLogger();
    const app = express();
    app.get(
      '/a',
      asyncHandler(async () => Promise.reject(new Error('async fail'))),
    );
    app.use(errorHandler(logger));
    await request(app).get('/a').expect(500);
    expect(logger.error).toHaveBeenCalled();
  });
});

describe('requestLogger', () => {
  it('logs matched routes at info and 5xx at warn', async () => {
    const logger = fakeLogger();
    const app = express();
    app.use(requestLogger(logger));
    const router = express.Router();
    router.get('/items/:id', (_req, res) => {
      res.sendStatus(204);
    });
    app.use('/api', router);
    app.get('/fail', (_req, res) => {
      res.sendStatus(503);
    });
    await request(app).get('/api/items/9').expect(204);
    await request(app).get('/fail').expect(503);
    await request(app).get('/nowhere?x=1').expect(404);

    expect(logger.info).toHaveBeenCalledWith(
      'request completed',
      expect.objectContaining({
        'http.request.method': 'GET',
        'http.route': '/api/items/:id',
        'http.response.status_code': 204,
        duration_ms: expect.any(Number),
      }),
    );
    expect(logger.warn).toHaveBeenCalledWith(
      'request completed',
      expect.objectContaining({ 'http.response.status_code': 503 }),
    );
    expect(logger.info).toHaveBeenCalledWith(
      'request completed',
      expect.objectContaining({ 'http.route': '/nowhere?x=1' }),
    );
  });
});
