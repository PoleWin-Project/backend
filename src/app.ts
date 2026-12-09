import path from 'path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { pinoHttp } from 'pino-http';
import { env } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import { swagger } from '@/config/swagger.js';
import usersRoutes from '@/modules/users/users.routes.js';
import authRoutes from '@/modules/auth/auth.routes.js';
import healthRoutes from '@/modules/health/health.routes.js';
import openf1Routes from '@/modules/openf1/openf1.routes.js';
import badgesRoutes from '@/modules/badges/badges.routes.js';
import raceSessionsRoutes from '@/modules/raceSessions/raceSessions.routes.js';
import chatChannelsRoutes from '@/modules/chatChannels/chatChannels.routes.js';
import channelMessagesRoutes from '@/modules/channelMessages/channelMessages.routes.js';
import sessionsRoutes from '@/modules/sessions/sessions.routes.js';
import predictionsRoutes from '@/modules/predictions/predictions.routes.js';
import leaderboardRoutes from '@/modules/leaderboard/leaderboard.routes.js';
import gamesRoutes from '@/modules/games/games.routes.js';
import driverDleRoutes from '@/modules/driverDle/driverDle.routes.js';
import friendsRoutes from '@/modules/friends/friends.routes.js';
import dmsRoutes from '@/modules/dms/dms.routes.js';
import pushRoutes from '@/modules/push/push.routes.js';
import seasonsRoutes from '@/modules/seasons/seasons.routes.js';
import garageRoutes from '@/modules/garage/garage.routes.js';
import configRoutes from '@/modules/config/config.routes.js';
import paddockRoutes from '@/modules/paddock/paddock.routes.js';
import challengesRoutes from '@/modules/challenges/challenges.routes.js';
import leaguesRoutes from '@/modules/leagues/leagues.routes.js';
import { errorHandler } from '@/lib/middleware/errorHandler.js';
import { notFound } from '@/lib/middleware/notFound.js';
import { jwtAuth } from '@/lib/middleware/jwtAuth.js';
import { apiLimiter } from '@/lib/middleware/rateLimiter.js';
import { rootLinks } from '@/lib/utils/hateoas.js';

const API_V1 = '/api/v1';

export function createApp() {
  const app = express();

  app.use(compression());
  // Helmet retire aussi le header X-Powered-By, qui annonce Express.
  app.use(helmet());
  app.use(cors({ origin: env.corsOrigin, credentials: true }));
  app.use('/badges', express.static(path.join(process.cwd(), 'public/badges')));
  app.use(express.json());
  app.use(pinoHttp({ logger }));
  app.use(jwtAuth);

  app.get('/api', (_req, res) => {
    res.json({ _links: { v1: { href: '/api/v1', method: 'GET' } } });
  });

  app.get(API_V1, (_req, res) => {
    res.json({ _links: rootLinks });
  });

  // Fermée en production : elle détaille toutes les routes de l'API.
  if (env.apiDocsEnabled) {
    app.use(`${API_V1}/docs`, swagger.serve, swagger.setup);
  }

  app.use(API_V1, healthRoutes);

  app.use(API_V1, apiLimiter);
  app.use(API_V1, usersRoutes);
  app.use(API_V1, authRoutes);
  app.use(API_V1, openf1Routes);
  app.use(API_V1, badgesRoutes);
  app.use(API_V1, raceSessionsRoutes);
  app.use(API_V1, chatChannelsRoutes);
  app.use(API_V1, channelMessagesRoutes);
  app.use(API_V1, sessionsRoutes);
  app.use(API_V1, predictionsRoutes);
  app.use(API_V1, leaderboardRoutes);
  app.use(`${API_V1}/games`, gamesRoutes);
  app.use(`${API_V1}/driver-dle`, driverDleRoutes);
  app.use(API_V1, friendsRoutes);
  app.use(API_V1, dmsRoutes);
  app.use(API_V1, pushRoutes);
  // Migration « no simulated gambling » : saisons, crédits Garage, config client.
  app.use(API_V1, seasonsRoutes);
  app.use(API_V1, garageRoutes);
  app.use(API_V1, configRoutes);
  app.use(API_V1, challengesRoutes);
  app.use(API_V1, paddockRoutes);
  app.use(API_V1, leaguesRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
