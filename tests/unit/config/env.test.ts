import { loadEnv } from '../../../src/config/env';

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
  ADMIN_API_KEYS: 'a, b ,',
};

describe('loadEnv', () => {
  it('applies defaults and parses lists', () => {
    const env = loadEnv(base);
    expect(env).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      DB_POOL_MAX: 10,
      MAX_BATCH_SIZE: 500,
      BODY_LIMIT: '1mb',
      ADMIN_API_KEYS: ['a', 'b'],
      JWT_EXPIRES_IN_SECONDS: 3600,
      JWT_TOKEN_ENDPOINT_ENABLED: false,
      LOG_LEVEL: 'info',
      OTEL_SERVICE_NAME: 'events-tracker',
      OTEL_SDK_DISABLED: false,
      API_DOCS_ENABLED: true,
    });
    expect(env.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined();
    expect(env.JWT_ISSUER).toBeUndefined();
    expect(env.JWT_AUDIENCE).toBeUndefined();
  });

  it('coerces numbers and booleans and accepts an OTLP endpoint', () => {
    const env = loadEnv({
      ...base,
      PORT: '8080',
      MAX_BATCH_SIZE: '100',
      OTEL_SDK_DISABLED: 'true',
      API_DOCS_ENABLED: 'false',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
      JWT_ISSUER: 'peoplestrong',
      JWT_AUDIENCE: 'events-tracker',
      JWT_EXPIRES_IN_SECONDS: '600',
      JWT_TOKEN_ENDPOINT_ENABLED: 'true',
    });
    expect(env).toMatchObject({
      JWT_ISSUER: 'peoplestrong',
      JWT_AUDIENCE: 'events-tracker',
      JWT_EXPIRES_IN_SECONDS: 600,
      JWT_TOKEN_ENDPOINT_ENABLED: true,
    });
    expect(env.PORT).toBe(8080);
    expect(env.MAX_BATCH_SIZE).toBe(100);
    expect(env.OTEL_SDK_DISABLED).toBe(true);
    expect(env.API_DOCS_ENABLED).toBe(false);
    expect(env.OTEL_EXPORTER_OTLP_ENDPOINT).toBe('http://localhost:4318');
  });

  it('treats empty JWT issuer/audience as unset', () => {
    const env = loadEnv({ ...base, JWT_ISSUER: '', JWT_AUDIENCE: '' });
    expect(env.JWT_ISSUER).toBeUndefined();
    expect(env.JWT_AUDIENCE).toBeUndefined();
  });

  it('treats an empty OTLP endpoint as unset', () => {
    expect(
      loadEnv({ ...base, OTEL_EXPORTER_OTLP_ENDPOINT: '' }).OTEL_EXPORTER_OTLP_ENDPOINT,
    ).toBeUndefined();
  });

  it('lists every problem when invalid', () => {
    expect(() =>
      loadEnv({ DATABASE_URL: 'nope', ADMIN_API_KEYS: ' , ', JWT_SECRET: 'short', PORT: '0' }),
    ).toThrow(/^Invalid environment configuration: /);
    try {
      loadEnv({ DATABASE_URL: 'nope', ADMIN_API_KEYS: ' , ', JWT_SECRET: 'short', PORT: '0' });
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('DATABASE_URL: Invalid url');
      expect(message).toContain('PORT: ');
      expect(message).toContain('ADMIN_API_KEYS: must contain at least one key');
      expect(message).toContain('JWT_SECRET: must be at least 32 characters');
    }
  });

  it('reads process.env by default', () => {
    const original = process.env;
    process.env = { ...base } as NodeJS.ProcessEnv;
    try {
      expect(loadEnv().ADMIN_API_KEYS).toEqual(['a', 'b']);
    } finally {
      process.env = original;
    }
  });
});
