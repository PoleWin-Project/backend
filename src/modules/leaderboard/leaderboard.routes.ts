import { Router } from 'express';
import { requireAuth } from '@/lib/security/requireAuth.js';
import { validateQuery } from '@/lib/middleware/validate.js';
import { LeaderboardQueryDto } from '@/modules/leaderboard/leaderboard.dto.js';
import { LeaderboardController } from '@/modules/leaderboard/leaderboard.controller.js';

const router = Router();
const ctrl = new LeaderboardController();

// ── Global ────────────────────────────────────────────────────────────────────
router.get('/leaderboard', validateQuery(LeaderboardQueryDto), ctrl.getGlobal);
router.get('/leaderboard/me', requireAuth, ctrl.getMyRank);

// ── League ────────────────────────────────────────────────────────────────────
router.get(
  '/leaderboard/leagues/:leagueId',
  requireAuth,
  validateQuery(LeaderboardQueryDto),
  ctrl.getByLeague
);

// ── Session ───────────────────────────────────────────────────────────────────
router.get(
  '/leaderboard/sessions/:sessionId',
  validateQuery(LeaderboardQueryDto),
  ctrl.getBySession
);

router.get(
  '/leaderboard/sessions/:sessionId/leagues/:leagueId',
  requireAuth,
  validateQuery(LeaderboardQueryDto),
  ctrl.getBySessionAndLeague
);

export default router;
