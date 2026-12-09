import { CorsOptions } from 'cors';
import { env } from '@/config/env.js';

export const corsOptions: CorsOptions = {
  origin: env.corsOrigin,
  credentials: true,
};
