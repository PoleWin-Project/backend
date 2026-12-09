jest.mock('../../modules/push/push.service', () => ({
  broadcastToAll: jest.fn(),
  notifyUser: jest.fn(),
  PushService: jest.fn(),
}));

import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { createApp } from '../../app';
import { loggerOptions } from '../../config/logger';
import { AuthService } from '../../modules/auth/auth.service';
import authRoutes from '../../modules/auth/auth.routes';
import { signAccessToken } from '../utils/jwt';
import { jwtAuth } from './jwtAuth';
import { requestLogging } from './requestLogging';

function captureLogger() {
  const lines: string[] = [];
  const logger = pino(
    { ...loggerOptions, level: 'debug', transport: undefined },
    { write: (line: string) => lines.push(line) }
  );
  return { logger, lines };
}

describe('request logging', () => {
  it('returns a request id visible to browser clients', async () => {
    const app = createApp();
    const response = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:3000');
    const nextResponse = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(nextResponse.headers['x-request-id']).not.toBe(response.headers['x-request-id']);
    expect(response.headers['access-control-expose-headers']).toContain('X-Request-Id');
  });

  it('correlates authenticated request logs and keeps only the user id', async () => {
    const { logger, lines } = captureLogger();
    const app = express();
    app.use(requestLogging(logger));
    app.use(jwtAuth);
    app.get('/test', (req, res) => {
      logger.info({ user: { id: req.user!.id, email: 'person@example.test', username: 'person' } });
      res.sendStatus(204);
    });

    const token = signAccessToken({ id: 42, roles: ['user'] });
    const response = await request(app).get('/test').set('Authorization', `Bearer ${token}`);
    const records = lines.map((line) => JSON.parse(line));

    expect(response.status).toBe(204);
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(records).toHaveLength(2);
    expect(records.every((record) => record.requestId === response.headers['x-request-id'])).toBe(
      true
    );
    expect(records.every((record) => record.userId === 42)).toBe(true);
    expect(records[0].user).toEqual({ id: 42 });
    expect(lines.join('')).not.toContain('person@example.test');
    expect(lines.join('')).not.toContain(token);
  });

  it('does not log login credentials, cookies, tokens or email addresses', async () => {
    const { logger, lines } = captureLogger();
    const email = 'login@example.test';
    const password = 'test-password-123';
    const token = 'test-authorization-token';
    const cookie = 'session=test-cookie-value';
    const login = jest.spyOn(AuthService.prototype, 'login').mockImplementation(async (input) => {
      logger.warn(
        {
          email: input.identifier,
          password: input.password,
          token,
          headers: { authorization: `Bearer ${token}`, cookie },
          user: { id: 7, email, username: 'person' },
        },
        `Login refused for ${email} password=${password}`
      );
      return { ok: false, error: 'Invalid credentials' };
    });
    const app = express();
    app.use(requestLogging(logger));
    app.use(express.json());
    app.use('/api/v1', authRoutes);

    try {
      const response = await request(app)
        .post('/api/v1/auth/login?access_token=query-token-value')
        .set('Authorization', `Bearer ${token}`)
        .set('Cookie', cookie)
        .send({ identifier: email, password });
      const records = lines.map((line) => JSON.parse(line));
      const output = lines.join('');

      expect(response.status).toBe(401);
      expect(records).toHaveLength(2);
      expect(records.every((record) => record.requestId === response.headers['x-request-id'])).toBe(
        true
      );
      expect(records[0].user).toEqual({ id: 7 });
      for (const secret of [email, password, token, cookie, 'query-token-value', 'person']) {
        expect(output).not.toContain(secret);
      }
      expect(output).toContain('[REDACTED]');
    } finally {
      login.mockRestore();
    }
  });
});
