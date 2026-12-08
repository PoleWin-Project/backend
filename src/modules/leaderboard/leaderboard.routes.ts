import { Router } from "express";
import { requireAuth } from "../../lib/security/requireAuth";
import { validateQuery } from "../../lib/middleware/validate";
import { LeaderboardQueryDto } from "./leaderboard.dto";
import { LeaderboardController } from "./leaderboard.controller";

const router = Router();
const ctrl   = new LeaderboardController();

// ── Global ────────────────────────────────────────────────────────────────────
router.get("/leaderboard",     validateQuery(LeaderboardQueryDto), ctrl.getGlobal);
router.get("/leaderboard/me",  requireAuth, ctrl.getMyRank);

// ── League ────────────────────────────────────────────────────────────────────
router.get("/leaderboard/leagues/:leagueId",
    requireAuth,
    validateQuery(LeaderboardQueryDto),
    ctrl.getByLeague,
);

// ── Session ───────────────────────────────────────────────────────────────────
router.get("/leaderboard/sessions/:sessionId",
    validateQuery(LeaderboardQueryDto),
    ctrl.getBySession,
);

router.get("/leaderboard/sessions/:sessionId/leagues/:leagueId",
    requireAuth,
    validateQuery(LeaderboardQueryDto),
    ctrl.getBySessionAndLeague,
);

export default router;
