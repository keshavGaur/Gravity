/**
 * OpenTelemetry bootstrap. Must be imported before anything else (see server.ts) so
 * http, express and pg are patched before they are first required.
 */
import 'dotenv/config';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';
import {
  BatchLogRecordProcessor,
  ConsoleLogRecordExporter,
  SimpleLogRecordProcessor,
  type LogRecordProcessor,
} from '@opentelemetry/sdk-logs';
import {
  BatchSpanProcessor,
  SimpleSpanProcessor,
  type SpanExporter,
  type SpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';

/** Keeps spans recording (so logs get trace ids) without shipping them anywhere. */
const discardSpanExporter: SpanExporter = {
  export: (_spans, done) => done({ code: 0 }),
  shutdown: () => Promise.resolve(),
};

function buildSdk(): NodeSDK {
  const otlpEnabled = Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT);

  const spanProcessors: SpanProcessor[] = otlpEnabled
    ? [new BatchSpanProcessor(new OTLPTraceExporter())]
    : [new SimpleSpanProcessor(discardSpanExporter)];

  const logRecordProcessors: LogRecordProcessor[] = otlpEnabled
    ? [new BatchLogRecordProcessor({ exporter: new OTLPLogExporter() })]
    : [new SimpleLogRecordProcessor({ exporter: new ConsoleLogRecordExporter() })];

  return new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: process.env.OTEL_SERVICE_NAME || 'events-tracker',
    }),
    spanProcessors,
    logRecordProcessors,
    instrumentations: [
      new HttpInstrumentation({ ignoreIncomingRequestHook: (req) => req.url === '/health' }),
      new ExpressInstrumentation(),
      new PgInstrumentation(),
    ],
  });
}

const disabled = process.env.OTEL_SDK_DISABLED === 'true' || process.env.NODE_ENV === 'test';

export const otelSdk: NodeSDK | undefined = disabled ? undefined : buildSdk();
otelSdk?.start();
