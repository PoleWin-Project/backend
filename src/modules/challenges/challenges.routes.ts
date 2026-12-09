import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '@/lib/security/requireAuth.js';
import { validateBody } from '@/lib/middleware/validate.js';
import { challengesService } from '@/modules/challenges/challenges.service.js';

const router = Router();
router.get('/challenges/weekly', requireAuth, async (req, res, next) => {
  try {
    res.json({ status: 'ok', ...(await challengesService.list(req.user!.id)) });
  } catch (e) {
    next(e);
  }
});
router.post(
  '/challenges/weekly/:id/claim',
  requireAuth,
  validateBody(z.object({ week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })),
  async (req, res, next) => {
    try {
      res.json({
        status: 'ok',
        ...(await challengesService.claim(req.user!.id, String(req.params.id), req.body.week)),
      });
    } catch (e) {
      next(e);
    }
  }
);
export default router;
