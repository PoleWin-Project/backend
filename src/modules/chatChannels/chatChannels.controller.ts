import { NextFunction, Request, Response } from 'express';
import { httpErrors } from '../../lib/errors/http';
import { ChatChannelsService } from './chatChannels.service';
import { ListChatChannelsQuery } from './chatChannels.dto';
import { parseStringParam } from '../../lib/utils/params';

function parsePositiveInt(value: string | string[], field: string) {
  const n = Number(parseStringParam(value, field));
  if (!Number.isInteger(n) || n <= 0) {
    throw httpErrors.badRequest(`Invalid ${field}`);
  }
  return n;
}

export class ChatChannelsController {
  constructor(private readonly service = new ChatChannelsService()) {}

  getById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const channelId = parsePositiveInt(req.params.id, 'channel id');
      const channel = await this.service.getById(channelId);
      return res.json({ status: 'ok', channel });
    } catch (e) {
      next(e);
    }
  };

  listBySession = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sessionId = parsePositiveInt(req.params.sessionId, 'session id');
      const data = await this.service.listBySession(
        sessionId,
        req.query as unknown as ListChatChannelsQuery
      );
      return res.json({ status: 'ok', ...data });
    } catch (e) {
      next(e);
    }
  };
}
