import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '@/lib/utils/jwt.js';
import type { AuthUser } from '@/lib/security/auth.types.js';

export function jwtAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next();

  const token = header.slice(7);
  const payload = verifyAccessToken<AuthUser>(token);
  if (payload) {
    req.user = payload;
  }
  next();
}
