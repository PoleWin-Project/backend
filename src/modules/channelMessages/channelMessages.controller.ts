import { withPublicAvatars } from '@/modules/paddock/publicAvatars.js';
import { NextFunction, Request, Response } from 'express';
import { httpErrors } from '@/lib/errors/http.js';
import { ListChannelMessagesQuery } from '@/modules/channelMessages/channelMessages.dto.js';
import { ChannelMessagesService } from '@/modules/channelMessages/channelMessages.service.js';

function parsePositiveInt(value: string, field: string) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw httpErrors.badRequest(`Invalid ${field}`);
  }
  return n;
}

export class ChannelMessagesController {
  constructor(private readonly service = new ChannelMessagesService()) {}

  getById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const channelMessageId = parsePositiveInt(req.params.id, 'channel_message id');
      const channelMessage = await this.service.getById(channelMessageId);
      return res.json({ status: 'ok', channelMessage: await withPublicAvatars(channelMessage) });
    } catch (e) {
      next(e);
    }
  };

  listByChannel = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const channelId = parsePositiveInt(req.params.channelId, 'channel id');
      const data = await this.service.listByChannel(
        channelId,
        req.query as unknown as ListChannelMessagesQuery
      );
      return res.json({ status: 'ok', ...(await withPublicAvatars(data)) });
    } catch (e) {
      next(e);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const channelId = parsePositiveInt(req.params.channelId, 'channel id');
      const senderId = req.user!.id;
      const channelMessage = await this.service.create(channelId, senderId, req.body);
      return res
        .status(201)
        .json({ status: 'ok', channelMessage: await withPublicAvatars(channelMessage) });
    } catch (e) {
      next(e);
    }
  };

  delete = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const channelMessageId = parsePositiveInt(req.params.id, 'channel_message id');
      await this.service.delete(channelMessageId);
      return res.json({ status: 'ok' });
    } catch (e) {
      next(e);
    }
  };
}
