import { randomUUID } from 'node:crypto';
import { trace } from '@opentelemetry/api';
import { RequestHandler } from 'express';
import pinoHttp from 'pino-http';
import { Logger } from 'pino';
import { requestContext } from '../../config/requestContext';

export function requestLogging(logger: Logger): RequestHandler[] {
  return [
    (req, res, next) => {
      const requestId = randomUUID();
      req.id = requestId;
      res.setHeader('X-Request-Id', requestId);
      trace.getActiveSpan()?.setAttribute('polewin.request_id', requestId);
      requestContext.run({ requestId }, next);
    },
    pinoHttp({
      logger,
      serializers: {
        req: (req) => ({ method: req.method, url: req.url?.split('?')[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  ];
}
