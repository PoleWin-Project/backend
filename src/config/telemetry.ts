import type { IncomingMessage } from 'http';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-proto';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { env } from './env';

const IGNORED_PATHS = new Set(['/health', '/api/v1/health']);
const REDACTED_QUERY_PARAMS = [
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'password',
  'email',
  'code',
  'q',
];

export function isIgnoredRequest(req: IncomingMessage) {
  const path = (req.url ?? '').split('?')[0];
  return IGNORED_PATHS.has(path);
}

export function createTelemetry() {
  return new NodeSDK({
    serviceName: env.otelServiceName,
    traceExporter: new OTLPTraceExporter(),
    metricReaders: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter(),
        exportIntervalMillis: 60_000,
      }),
    ],
    logRecordProcessors: [],
    instrumentations: [
      new HttpInstrumentation({
        ignoreIncomingRequestHook: isIgnoredRequest,
        redactedQueryParams: REDACTED_QUERY_PARAMS,
        redactedQueryParamsServer: REDACTED_QUERY_PARAMS,
      }),
      new ExpressInstrumentation(),
    ],
  });
}

const telemetry = env.otelEnabled ? createTelemetry() : undefined;
telemetry?.start();

export async function shutdownTelemetry() {
  await telemetry?.shutdown();
}
