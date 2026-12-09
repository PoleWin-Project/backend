import { Router } from 'express';
import { DriverDleController } from '@/modules/driverDle/driverDle.controller.js';
import { requireAuth } from '@/lib/security/requireAuth.js';

const router = Router();
const controller = new DriverDleController();

router.get('/roster', requireAuth, controller.roster);
router.post('/guess', requireAuth, controller.guess);

export default router;
