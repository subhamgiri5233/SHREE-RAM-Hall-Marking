import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import type { ZodTypeAny } from 'zod';
import { USER_ROLES, type Permission, type UserRole } from '@shree-ram/shared';
import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  corsAllowedOrigins,
  env,
} from '../config/env.js';
import { logger } from '../config/logger.js';
import { UserModel } from '../database/models/index.js';
import {
  AppError,
  BadRequestError,
  ForbiddenError,
  TooManyRequestsError,
  UnauthorizedError,
} from '../errors/AppError.js';
import { isMongoDuplicateKeyError } from '../database/connection.js';
import { safeEqual } from '../utils/crypto.js';
import { sanitizeMongoPayload } from '../utils/http.js';

export interface AuthUserContext {
  id: string;
  name: string;
  username: string;
  email: string;
  role: UserRole;
  permissions: Permission[];
  mustChangePassword: boolean;
}

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      user?: AuthUserContext;
    }
  }
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.headers['x-request-id'];
  const id = typeof incoming === 'string' && incoming.length <= 64 ? incoming : crypto.randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}

export function noSqlSanitizeMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeMongoPayload(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeMongoPayload(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeMongoPayload(req.params);
  }
  next();
}

export function originValidationMiddleware(req: Request, _res: Response, next: NextFunction): void {
  const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  if (!mutating || env.NODE_ENV === 'test') return next();
  const origin = req.headers.origin;
  if (!origin) return next(); // Same-origin non-CORS or CLI calls
  const normalized = origin.replace(/\/+$/, '');
  if (!corsAllowedOrigins.includes(normalized)) {
    return next(new ForbiddenError('Origin not allowed by CSRF policy.', 'INVALID_ORIGIN'));
  }
  next();
}

export function csrfProtectionMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (env.NODE_ENV === 'test') return next();
  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.headers[CSRF_HEADER_NAME];

  // Primary defense: double-submit cookie match (works on same-origin & in-memory sessions)
  if (
    typeof cookieToken === 'string' &&
    typeof headerToken === 'string' &&
    cookieToken &&
    safeEqual(cookieToken, headerToken)
  ) {
    return next();
  }

  // Cross-origin SPA reload fallback (e.g., Render frontend & backend on separate *.onrender.com subdomains):
  // `document.cookie` cannot read the API subdomain's cookie after a full page reload.
  // Require BOTH an explicitly allowlisted `Origin` header AND a non-simple `X-Requested-With` header
  // (forces CORS preflight, unforgeable by HTML forms or simple cross-site requests).
  const origin = req.headers.origin;
  const requestedWith = req.headers['x-requested-with'];
  if (
    typeof origin === 'string' &&
    corsAllowedOrigins.includes(origin.replace(/\/+$/, '')) &&
    requestedWith === 'XMLHttpRequest'
  ) {
    return next();
  }

  return next(new ForbiddenError('Invalid or missing CSRF token.', 'CSRF_INVALID'));
}

export const generalRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.NODE_ENV === 'test' ? 10000 : env.RATE_LIMIT_MAX_REQUESTS,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => next(new TooManyRequestsError()),
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 1000 : env.LOGIN_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (_req, _res, next) =>
    next(new TooManyRequestsError('Too many authentication attempts. Please wait 15 minutes.')),
});

export const sensitiveRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => next(new TooManyRequestsError()),
});

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  typ: 'access';
}

// Short-lived auth user cache avoids hammering MongoDB Atlas on parallel dashboard/billing calls.
// Invalidated immediately whenever a user's permissions, status, password, or account changes.
interface CachedAuthUser {
  user: AuthUserContext;
  isActive: boolean;
  expiresAt: number;
}
const AUTH_USER_CACHE_TTL_MS = 15_000;
const authUserCache = new Map<string, CachedAuthUser>();

export function invalidateUserCache(userId: string): void {
  authUserCache.delete(String(userId));
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing access token.');
    }
    const token = authHeader.slice(7).trim();
    if (!token) throw new UnauthorizedError('Missing access token.');

    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    }) as AccessTokenPayload;

    if (decoded.typ !== 'access' || !decoded.sub) {
      throw new UnauthorizedError('Invalid token type.');
    }

    const cacheKey = String(decoded.sub);
    const cached = authUserCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      if (!cached.isActive) {
        throw new UnauthorizedError('Account is inactive or no longer exists.');
      }
      req.user = cached.user;
      next();
      return;
    }

    const user = await UserModel.findById(decoded.sub)
      .select('name username email role permissions isActive mustChangePassword')
      .lean();

    if (!user || !user.isActive) {
      authUserCache.delete(cacheKey);
      throw new UnauthorizedError('Account is inactive or no longer exists.');
    }

    const context: AuthUserContext = {
      id: String(user._id),
      name: user.name,
      username: user.username,
      email: user.email,
      role: user.role,
      permissions: user.permissions as Permission[],
      mustChangePassword: user.mustChangePassword,
    };
    authUserCache.set(cacheKey, {
      user: context,
      isActive: true,
      expiresAt: Date.now() + AUTH_USER_CACHE_TTL_MS,
    });
    req.user = context;
    next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    return next(new UnauthorizedError('Invalid or expired access token.', 'TOKEN_EXPIRED'));
  }
}

export function hasPermission(user: AuthUserContext, permission: Permission): boolean {
  if (user.role === USER_ROLES.OWNER) return true;
  return user.permissions.includes(permission);
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) return next(new UnauthorizedError());
    if (!roles.includes(req.user.role)) {
      return next(new ForbiddenError('Insufficient role privileges.'));
    }
    next();
  };
}

export function requirePermission(...permissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) return next(new UnauthorizedError());
    if (req.user.role === USER_ROLES.OWNER) return next();
    const ok = permissions.every((perm) => req.user!.permissions.includes(perm));
    if (!ok) {
      return next(new ForbiddenError('You are not authorized for this action.'));
    }
    next();
  };
}

export function requireAnyPermission(...permissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) return next(new UnauthorizedError());
    if (req.user.role === USER_ROLES.OWNER) return next();
    const ok = permissions.some((perm) => req.user!.permissions.includes(perm));
    if (!ok) {
      return next(new ForbiddenError('You are not authorized for this action.'));
    }
    next();
  };
}

export function validateBody<T extends ZodTypeAny>(schema: T) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return next(
        new BadRequestError(
          parsed.error.issues[0]?.message ?? 'Validation failed.',
          parsed.error.flatten().fieldErrors,
          'VALIDATION_ERROR',
        ),
      );
    }
    req.body = parsed.data;
    next();
  };
}

export function validateQuery<T extends ZodTypeAny>(schema: T) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return next(
        new BadRequestError(
          parsed.error.issues[0]?.message ?? 'Invalid query parameters.',
          parsed.error.flatten().fieldErrors,
          'VALIDATION_ERROR',
        ),
      );
    }
    req.query = parsed.data as unknown as Request['query'];
    next();
  };
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new AppError('API endpoint not found.', 404, 'ROUTE_NOT_FOUND'));
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (isMongoDuplicateKeyError(err)) {
    res.status(409).json({
      success: false,
      code: 'DUPLICATE_KEY',
      message: 'A record with this unique value already exists.',
      requestId: req.requestId,
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      code: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
      requestId: req.requestId,
    });
    return;
  }

  const isSyntaxErr =
    err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400;
  if (isSyntaxErr) {
    res.status(400).json({
      success: false,
      code: 'INVALID_JSON',
      message: 'Malformed JSON request body.',
      requestId: req.requestId,
    });
    return;
  }

  logger.error({ err, requestId: req.requestId, path: req.originalUrl }, 'Unhandled server error');

  res.status(500).json({
    success: false,
    code: 'INTERNAL_ERROR',
    message:
      env.NODE_ENV === 'production'
        ? 'An unexpected error occurred. Please contact support with the request ID.'
        : err instanceof Error
          ? err.message
          : 'Internal server error',
    requestId: req.requestId,
  });
}
