import { Router } from 'express';
import { requireAuth } from '@/lib/security/requireAuth.js';
import { validateBody } from '@/lib/middleware/validate.js';
import { RegisterPushTokenDto, RemovePushTokenDto } from '@/modules/push/push.dto.js';
import { PushController } from '@/modules/push/push.controller.js';

const router = Router();
const ctrl = new PushController();

router.post('/push/tokens', requireAuth, validateBody(RegisterPushTokenDto), ctrl.register);
router.delete('/push/tokens', requireAuth, validateBody(RemovePushTokenDto), ctrl.remove);

export default router;
