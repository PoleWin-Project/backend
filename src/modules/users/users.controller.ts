import { withPublicAvatars } from '@/modules/paddock/publicAvatars.js';
import { Request, Response, NextFunction } from 'express';
import { UsersService } from '@/modules/users/users.service.js';
import { withLinks, meLinks, publicProfileLinks } from '@/lib/utils/hateoas.js';
import { ListUsersQuery } from '@/modules/users/users.dto.js';
import { withSeasonPoints } from '@/modules/championship/scoreSummary.js';
import { seasonsService } from '@/modules/seasons/seasons.service.js';

import { paddockService } from '@/modules/paddock/paddock.service.js';

export class UsersController {
  constructor(private readonly service = new UsersService()) {}

  me = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.id;
      const user = await this.service.getMe(userId);
      res.json(withLinks({ status: 'ok', user }, meLinks(userId)));
    } catch (e) {
      next(e);
    }
  };

  myStats = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const stats = await this.service.getMyStats(req.user!.id);
      res.json({ status: 'ok', stats });
    } catch (e) {
      next(e);
    }
  };

  updateMe = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.id;
      const user = await this.service.updateMe(userId, req.body);
      res.json(withLinks({ status: 'ok', user }, meLinks(userId)));
    } catch (e) {
      next(e);
    }
  };

  publicProfile = async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Mode championship : points de la saison active + résultat public de la Saison Bêta.
      const user = await withSeasonPoints(await this.service.getPublicProfile(req.params.id));
      const betaSeason = await seasonsService.getBetaResult(Number(req.params.id));
      const cosmetics = await paddockService.appearance(Number(req.params.id));
      res.json(
        withLinks({ status: 'ok', user, betaSeason, cosmetics }, publicProfileLinks(req.params.id))
      );
    } catch (e) {
      next(e);
    }
  };

  search = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = (req.query.q as string) ?? '';
      const users = await withPublicAvatars(
        await withSeasonPoints(await this.service.searchUsers(q))
      );
      res.json({ status: 'ok', users });
    } catch (e) {
      next(e);
    }
  };

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await this.service.listUsers(req.query as unknown as ListUsersQuery);
      res.json({ status: 'ok', ...data });
    } catch (e) {
      next(e);
    }
  };

  adminUpdate = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = await this.service.adminUpdateUser(Number(req.params.id), req.body);
      res.json({ status: 'ok', user });
    } catch (e) {
      next(e);
    }
  };

  publicFriendsCount = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const count = await this.service.getPublicFriendsCount(Number(req.params.id));
      res.json({ status: 'ok', count });
    } catch (e) {
      next(e);
    }
  };

  deleteMe = async (req: Request, res: Response, next: NextFunction) => {
    try {
      await this.service.deleteMe(req.user!.id);
      res.json({ status: 'ok', message: 'User deleted' });
    } catch (e) {
      next(e);
    }
  };
}
