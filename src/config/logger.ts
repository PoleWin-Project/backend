import pino, { LoggerOptions } from 'pino';
import { env } from './env';
import { requestContext } from './requestContext';

const REDACTED = '[REDACTED]';
const SENSITIVE_KEY =
  /password|token|secret|authorization|cookie|email|identifier|username|displayname/i;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const BEARER = /\bBearer\s+[^\s,;]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
const QUERY_SECRET =
  /([?&\s](?:password|(?:access|refresh|id)[_-]?token|token|secret|authorization|cookie|email)=)[^\s&]+/gi;

function sanitize(value: unknown): unknown {
  if (typeof value === 'string') {
    return value
      .replace(EMAIL, REDACTED)
      .replace(BEARER, `Bearer ${REDACTED}`)
      .replace(JWT, REDACTED)
      .replace(QUERY_SECRET, `$1${REDACTED}`);
  }
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = Object.create(null);
    for (const [key, item] of Object.entries(value)) {
      if (key.toLowerCase().endsWith('user')) {
        const id = item && typeof item === 'object' && 'id' in item ? item.id : undefined;
        result[key] = typeof id === 'number' ? { id } : REDACTED;
      } else {
        result[key] = SENSITIVE_KEY.test(key) ? REDACTED : sanitize(item);
      }
    }
    return result;
  }
  return value;
}

export const loggerOptions: LoggerOptions = {
  level: env.nodeEnv === 'production' ? 'info' : 'debug',
  mixin() {
    const context = requestContext.getStore();
    return context
      ? {
          requestId: context.requestId,
          ...(context.userId === undefined ? {} : { userId: context.userId }),
        }
      : {};
  },
  hooks: {
    streamWrite: (line) => `${JSON.stringify(sanitize(JSON.parse(line)))}\n`,
  },
  ...(env.nodeEnv !== 'production' && {
    transport: {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:HH:MM:ss',
        ignore: 'pid,hostname',
      },
    },
  }),
};

export const logger = pino(loggerOptions);
