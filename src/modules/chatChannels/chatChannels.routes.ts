import { Router } from 'express';
import { validateQuery } from '@/lib/middleware/validate.js';
import { ListChatChannelsQueryDto } from '@/modules/chatChannels/chatChannels.dto.js';
import { ChatChannelsController } from '@/modules/chatChannels/chatChannels.controller.js';

const router = Router();
const controller = new ChatChannelsController();

router.get(
  '/race-sessions/:sessionId/chat-channels',
  validateQuery(ListChatChannelsQueryDto),
  controller.listBySession
);
router.get('/chat-channels/:id', controller.getById);

export default router;
