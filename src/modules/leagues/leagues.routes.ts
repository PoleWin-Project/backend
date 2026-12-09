import { Router } from 'express';
import { validateBody } from '@/lib/middleware/validate.js';
import { requireAuth } from '@/lib/security/requireAuth.js';
import { LeaguesController } from '@/modules/leagues/leagues.controller.js';
import { CreateLeagueDto, JoinLeagueDto, UpdateLeagueDto } from '@/modules/leagues/leagues.dto.js';

const router = Router();
const ctrl = new LeaguesController();

router.get('/leagues', requireAuth, ctrl.list);
router.post('/leagues', requireAuth, validateBody(CreateLeagueDto), ctrl.create);
router.post('/leagues/join', requireAuth, validateBody(JoinLeagueDto), ctrl.join);
router.get('/leagues/:id', requireAuth, ctrl.get);
router.patch('/leagues/:id', requireAuth, validateBody(UpdateLeagueDto), ctrl.update);
router.post('/leagues/:id/invite-code', requireAuth, ctrl.regenerateInvite);
router.delete('/leagues/:id/members/me', requireAuth, ctrl.leave);
router.delete('/leagues/:id/members/:userId', requireAuth, ctrl.removeMember);
router.delete('/leagues/:id', requireAuth, ctrl.delete);

export default router;
