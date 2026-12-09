import { z } from 'zod';
import { httpErrors } from '../errors/http';

export function parseStringParam(value: unknown, field: string): string {
  const parsed = z.string().safeParse(value);
  if (!parsed.success) throw httpErrors.badRequest(`Invalid ${field}`);
  return parsed.data;
}
