import { Router } from 'express';
import { requireAuth } from '@/lib/security/requireAuth.js';
import { validateBody, validateQuery } from '@/lib/middleware/validate.js';
import { SendDmDto, ListDmsQueryDto } from '@/modules/dms/dms.dto.js';
import { DmsController } from '@/modules/dms/dms.controller.js';

const router = Router();
const ctrl = new DmsController();

router.get('/dms', requireAuth, ctrl.listConversations);
router.get('/dms/unread', requireAuth, ctrl.unreadCount);
router.get('/dms/:userId', requireAuth, validateQuery(ListDmsQueryDto), ctrl.listConversation);
router.post('/dms/:userId', requireAuth, validateBody(SendDmDto), ctrl.send);

export default router;
