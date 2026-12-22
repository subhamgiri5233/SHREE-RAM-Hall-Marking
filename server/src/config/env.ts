import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  APP_URL: z.string().url().default('http://localhost:5173'),
  API_PREFIX: z.string().default('/api/v1'),
  CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  MONGO_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/shree_ram_hallmark?replicaSet=rs0'),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev-only-access-secret-change-in-production-32bytes'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev-only-refresh-secret-change-in-production-32bytes'),
  JWT_ISSUER: z.string().default('shree-ram-hallmark'),
  JWT_AUDIENCE: z.string().default('shree-ram-hallmark-api'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_DAYS: z.coerce.number().int().min(1).max(7).default(7),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('lax'),
  COOKIE_DOMAIN: z.string().optional().default(''),
  APP_ENCRYPTION_KEY: z
    .string()
    .default('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  UPLOAD_DIR: z.string().default('uploads'),
  MAX_UPLOAD_SIZE_BYTES: z.coerce.number().int().positive().default(2 * 1024 * 1024),
  PUPPETEER_EXECUTABLE_PATH: z.string().optional().default(''),
  PUPPETEER_HEADLESS: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(300),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

if (env.NODE_ENV === 'production') {
  if (
    env.JWT_ACCESS_SECRET.includes('dev-only') ||
    env.JWT_ACCESS_SECRET.length < 32 ||
    env.JWT_REFRESH_SECRET.includes('dev-only') ||
    env.JWT_REFRESH_SECRET.length < 32 ||
    env.APP_ENCRYPTION_KEY.startsWith('0123456789abcdef')
  ) {
    throw new Error(
      'Production environment requires strong random JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, and APP_ENCRYPTION_KEY.',
    );
  }
}

export const corsAllowedOrigins = env.CORS_ALLOWED_ORIGINS.split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

export const REFRESH_COOKIE_NAME = 'srhm_rt';
export const CSRF_COOKIE_NAME = 'srhm_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';
