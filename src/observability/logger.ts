import { logs, SeverityNumber, type Logger as OtelLogger } from '@opentelemetry/api-logs';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogAttributes = Record<string, string | number | boolean | undefined | null>;

export interface Logger {
  debug(message: string, attributes?: LogAttributes): void;
  info(message: string, attributes?: LogAttributes): void;
  warn(message: string, attributes?: LogAttributes): void;
  error(message: string, error?: unknown, attributes?: LogAttributes): void;
}

const SEVERITY: Record<LogLevel, { number: SeverityNumber; text: string; rank: number }> = {
  debug: { number: SeverityNumber.DEBUG, text: 'DEBUG', rank: 0 },
  info: { number: SeverityNumber.INFO, text: 'INFO', rank: 1 },
  warn: { number: SeverityNumber.WARN, text: 'WARN', rank: 2 },
  error: { number: SeverityNumber.ERROR, text: 'ERROR', rank: 3 },
};

export interface LoggerOptions {
  name?: string;
  minLevel?: LogLevel;
  /** Injected for tests; defaults to the globally registered OpenTelemetry logger. */
  getOtelLogger?: (name: string) => OtelLogger;
}

function compact(attributes: LogAttributes): Record<string, string | number | boolean> {
  const result: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== undefined && value !== null) result[key] = value;
  }
  return result;
}

function errorAttributes(error: unknown): LogAttributes {
  if (error instanceof Error) {
    return {
      'exception.type': error.name,
      'exception.message': error.message,
      'exception.stacktrace': error.stack,
    };
  }
  if (error === undefined) return {};
  return { 'exception.message': String(error) };
}

/**
 * Thin wrapper over the OpenTelemetry Logs API. Records carry the active trace/span
 * context automatically, so logs correlate with request and SQL spans.
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  const name = options.name ?? 'events-tracker';
  const minRank = SEVERITY[options.minLevel ?? 'info'].rank;
  const getOtelLogger =
    options.getOtelLogger ?? ((loggerName: string) => logs.getLogger(loggerName));

  const emit = (level: LogLevel, message: string, attributes: LogAttributes = {}): void => {
    const severity = SEVERITY[level];
    if (severity.rank < minRank) return;
    getOtelLogger(name).emit({
      severityNumber: severity.number,
      severityText: severity.text,
      body: message,
      attributes: compact(attributes),
    });
  };

  return {
    debug: (message, attributes) => emit('debug', message, attributes),
    info: (message, attributes) => emit('info', message, attributes),
    warn: (message, attributes) => emit('warn', message, attributes),
    error: (message, error, attributes) =>
      emit('error', message, { ...errorAttributes(error), ...attributes }),
  };
}

const envLevel = process.env.LOG_LEVEL as LogLevel | undefined;

/** Application-wide logger. */
export const logger: Logger = createLogger({
  minLevel: envLevel && envLevel in SEVERITY ? envLevel : 'info',
});
