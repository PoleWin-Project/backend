import { Router } from 'express';
import { requireAuth, requireRole } from '@/lib/security/requireAuth.js';
import { validateBody, validateQuery } from '@/lib/middleware/validate.js';
import {
  CreateChannelMessageDto,
  ListChannelMessagesQueryDto,
} from '@/modules/channelMessages/channelMessages.dto.js';
import { ChannelMessagesController } from '@/modules/channelMessages/channelMessages.controller.js';
import { liveMessages } from '@/modules/channelMessages/channelMessages.live.controller.js';
import { chatLimiter } from '@/lib/middleware/rateLimiter.js';

const router = Router();
const controller = new ChannelMessagesController();

router.get(
  '/chat-channels/:channelId/channel-messages',
  validateQuery(ListChannelMessagesQueryDto),
  controller.listByChannel
);
router.get('/channel-messages/:id', controller.getById);

router.post(
  '/chat-channels/:channelId/channel-messages',
  requireAuth,
  chatLimiter,
  validateBody(CreateChannelMessageDto),
  controller.create
);
router.delete('/admin/channel-messages/:id', requireRole('admin'), controller.delete);

// SSE — live message stream for a channel
router.get('/chat-channels/:channelId/messages/live', liveMessages);

export default router;
