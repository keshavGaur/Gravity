import jwt from 'jsonwebtoken';
import request from 'supertest';
import express from 'express';
import { tokenRequestSchema } from '../../../src/auth/auth.schema';
import { createJwtTokenService } from '../../../src/auth/tokenService';
import { errorHandler } from '../../../src/middleware/errorHandler';
import { getAuth, jwtAuth } from '../../../src/middleware/jwtAuth';
import { ADMIN_KEY, buildTestApp, fakeLogger, TEST_JWT_SECRET, testTokenService } from '../helpers';

const sign = (payload: string | object, options: jwt.SignOptions = {}, secret = TEST_JWT_SECRET) =>
  jwt.sign(payload, secret, { algorithm: 'HS256', ...options });

describe('JWT token service', () => {
  it('issues tokens that it can verify, keeping extra claims', () => {
    const issued = testTokenService.issue({ user_id: 'U1', tenant_id: 'T1', role: 'admin' });
    expect(issued).toMatchObject({ token_type: 'Bearer', expires_in: 3600 });
    const auth = testTokenService.verify(issued.token);
    expect(auth).toMatchObject({ user_id: 'U1', tenant_id: 'T1' });
    expect(auth.claims).toMatchObject({ role: 'admin', exp: expect.any(Number) });
    expect(auth.claims.exp! - auth.claims.iat!).toBe(3600);
  });

  it.each([
    [
      'a token signed with another secret',
      () => sign({ user_id: 'U1', tenant_id: 'T1' }, {}, 'x'.repeat(40)),
      'Invalid token',
    ],
    [
      'an expired token',
      () => sign({ user_id: 'U1', tenant_id: 'T1', exp: Math.floor(Date.now() / 1000) - 10 }),
      'Token has expired',
    ],
    ['garbage', () => 'not-a-jwt', 'Invalid token'],
    [
      'an unsigned (alg=none) token',
      () => jwt.sign({ user_id: 'U1', tenant_id: 'T1' }, '', { algorithm: 'none' }),
      'Invalid token',
    ],
    ['a string payload', () => sign('just-a-string'), 'Invalid token payload'],
    [
      'a token without tenant_id',
      () => sign({ user_id: 'U1' }),
      'Token must contain valid user_id and tenant_id claims',
    ],
    [
      'a token with a malformed user_id',
      () => sign({ user_id: 'bad id', tenant_id: 'T1' }),
      'Token must contain valid user_id and tenant_id claims',
    ],
  ])('rejects %s with 401', (_label, makeToken, message) => {
    expect(() => testTokenService.verify(makeToken())).toThrow(
      expect.objectContaining({ status: 401, message }),
    );
  });

  it('enforces issuer and audience when configured', () => {
    const strict = createJwtTokenService({
      secret: TEST_JWT_SECRET,
      expiresInSeconds: 60,
      issuer: 'peoplestrong',
      audience: 'events-tracker',
    });
    const own = strict.issue({ user_id: 'U1', tenant_id: 'T1' });
    expect(strict.verify(own.token).claims).toMatchObject({
      iss: 'peoplestrong',
      aud: 'events-tracker',
    });
    const foreign = sign(
      { user_id: 'U1', tenant_id: 'T1' },
      { issuer: 'someone-else', audience: 'events-tracker' },
    );
    expect(() => strict.verify(foreign)).toThrow('Invalid token');
    expect(() =>
      strict.verify(testTokenService.issue({ user_id: 'U1', tenant_id: 'T1' }).token),
    ).toThrow('Invalid token');
  });
});

describe('tokenRequestSchema', () => {
  it('requires user_id and tenant_id and keeps extra claims', () => {
    expect(tokenRequestSchema.parse({ user_id: 'U1', tenant_id: 'T1', role: 'x' })).toEqual({
      user_id: 'U1',
      tenant_id: 'T1',
      role: 'x',
    });
    const missing = tokenRequestSchema.safeParse({ user_id: 'U1' });
    expect(missing.success || missing.error.issues[0]).toMatchObject({
      path: ['tenant_id'],
      message: 'is required',
    });
  });

  it('rejects reserved claims', () => {
    const result = tokenRequestSchema.safeParse({
      user_id: 'U1',
      tenant_id: 'T1',
      exp: 1,
      aud: 'x',
    });
    expect(result.success || result.error.issues.map((i) => i.path[0])).toEqual(['exp', 'aud']);
  });
});

describe('jwtAuth middleware', () => {
  const app = express();
  app.get('/me', jwtAuth(testTokenService), (_req, res) => {
    res.json(getAuth(res));
  });
  app.use(errorHandler(fakeLogger()));

  it('accepts a Bearer token (case-insensitive scheme) and exposes the identity', async () => {
    const token = testTokenService.issue({ user_id: 'U3', tenant_id: 'T3' }).token;
    const res = await request(app).get('/me').set('authorization', `bearer ${token}`).expect(200);
    expect(res.body).toMatchObject({ user_id: 'U3', tenant_id: 'T3' });
  });

  it.each([[undefined], ['Basic abc'], ['Bearer'], ['Bearer a b']])(
    'rejects header %p',
    async (header) => {
      const req = request(app).get('/me');
      if (header) req.set('authorization', header);
      const res = await req.expect(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    },
  );
});

describe('POST /auth/token', () => {
  it('issues a token from the body payload with the admin key', async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .post('/auth/token')
      .set('x-api-key', ADMIN_KEY)
      .send({ user_id: 'U1', tenant_id: 'T1', role: 'employee' })
      .expect(201);
    expect(testTokenService.verify(res.body.token).claims.role).toBe('employee');
  });

  it('validates the payload', async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .post('/auth/token')
      .set('x-api-key', ADMIN_KEY)
      .send({ user_id: 'U1', tenant_id: 'T1', exp: 99 })
      .expect(400);
    expect(res.body.error.details).toEqual([
      { field: 'exp', message: 'is set by the server and may not be provided' },
    ]);
  });

  it('requires the admin key', async () => {
    const { app } = buildTestApp();
    await request(app).post('/auth/token').send({ user_id: 'U1', tenant_id: 'T1' }).expect(401);
  });

  it('does not exist when disabled', async () => {
    const { app } = buildTestApp({ tokenEndpointEnabled: false });
    await request(app)
      .post('/auth/token')
      .set('x-api-key', ADMIN_KEY)
      .send({ user_id: 'U1', tenant_id: 'T1' })
      .expect(404);
  });
});
