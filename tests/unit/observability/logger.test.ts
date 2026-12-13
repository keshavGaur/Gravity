import { SeverityNumber, type Logger as OtelLogger } from '@opentelemetry/api-logs';
import { createLogger, logger } from '../../../src/observability/logger';

function setup(minLevel?: 'debug' | 'info' | 'warn' | 'error') {
  const emit = jest.fn();
  const getOtelLogger = jest.fn(() => ({ emit }) as unknown as OtelLogger);
  return { emit, getOtelLogger, log: createLogger({ name: 'test', minLevel, getOtelLogger }) };
}

describe('createLogger', () => {
  it('emits OTel log records with severity, body and compacted attributes', () => {
    const { emit, getOtelLogger, log } = setup('debug');
    log.debug('d');
    log.info('hello', { a: 1, b: undefined, c: null, d: 'x', e: false });
    log.warn('careful');
    expect(getOtelLogger).toHaveBeenCalledWith('test');
    expect(emit).toHaveBeenNthCalledWith(1, {
      severityNumber: SeverityNumber.DEBUG,
      severityText: 'DEBUG',
      body: 'd',
      attributes: {},
    });
    expect(emit).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        severityNumber: SeverityNumber.INFO,
        body: 'hello',
        attributes: { a: 1, d: 'x', e: false },
      }),
    );
    expect(emit).toHaveBeenNthCalledWith(3, expect.objectContaining({ severityText: 'WARN' }));
  });

  it('drops records below the minimum level (default info)', () => {
    const { emit, log } = setup();
    log.debug('hidden');
    expect(emit).not.toHaveBeenCalled();
  });

  it('adds exception attributes for Error instances', () => {
    const { emit, log } = setup('error');
    const err = new TypeError('boom');
    log.error('failed', err, { extra: 'y' });
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        severityNumber: SeverityNumber.ERROR,
        attributes: expect.objectContaining({
          'exception.type': 'TypeError',
          'exception.message': 'boom',
          'exception.stacktrace': err.stack,
          extra: 'y',
        }),
      }),
    );
  });

  it('stringifies non-Error values and tolerates a missing error', () => {
    const { emit, log } = setup();
    log.error('weird', 42);
    log.error('none');
    expect(emit.mock.calls[0][0].attributes).toEqual({ 'exception.message': '42' });
    expect(emit.mock.calls[1][0].attributes).toEqual({});
  });

  it('uses the global OTel logger by default without throwing', () => {
    expect(() => createLogger().info('noop')).not.toThrow();
    expect(() => logger.warn('noop')).not.toThrow();
  });
});

describe('default logger level', () => {
  const original = process.env.LOG_LEVEL;
  afterEach(() => {
    process.env.LOG_LEVEL = original;
    jest.resetModules();
  });

  it.each([['debug'], ['bogus'], [undefined]])('loads with LOG_LEVEL=%s', (level) => {
    if (level === undefined) delete process.env.LOG_LEVEL;
    else process.env.LOG_LEVEL = level;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('../../../src/observability/logger');
      expect(typeof mod.logger.info).toBe('function');
    });
  });
});
