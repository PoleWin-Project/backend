import { Router } from 'express';
import { requireAuth } from '@/lib/security/requireAuth.js';
import { validateBody } from '@/lib/middleware/validate.js';
import { SendFriendRequestDto, RespondFriendRequestDto } from '@/modules/friends/friends.dto.js';
import { FriendsController } from '@/modules/friends/friends.controller.js';

const router = Router();
const ctrl = new FriendsController();

// Friends list & status
router.get('/friends', requireAuth, ctrl.listFriends);
router.get('/friends/requests/incoming', requireAuth, ctrl.listIncoming);
router.get('/friends/requests/outgoing', requireAuth, ctrl.listOutgoing);
router.get('/friends/status/:userId', requireAuth, ctrl.getStatus);

// Send / respond / cancel
router.post('/friends/requests', requireAuth, validateBody(SendFriendRequestDto), ctrl.sendRequest);
router.patch(
  '/friends/requests/:id',
  requireAuth,
  validateBody(RespondFriendRequestDto),
  ctrl.respond
);
router.delete('/friends/requests/:id', requireAuth, ctrl.cancelRequest);
router.delete('/friends/:userId', requireAuth, ctrl.unfriend);

export default router;
