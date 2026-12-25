import { Router, type Response } from 'express';
import crypto from 'node:crypto';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  USER_ROLES,
} from '@shree-ram/shared';
import {
  CSRF_COOKIE_NAME,
  env,
  REFRESH_COOKIE_NAME,
} from '../../config/env.js';
import { UserModel } from '../../database/models/index.js';
import {
  asyncHandler,
  authenticate,
  authRateLimiter,
  csrfProtectionMiddleware,
  validateBody,
} from '../../middleware/index.js';
import { z } from 'zod';
import * as authService from './auth.service.js';

const router = Router();

function setAuthCookies(res: Response, refreshToken: string, expiresAt: Date): string {
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const common = {
    secure: env.COOKIE_SECURE || env.NODE_ENV === 'production',
    sameSite: env.COOKIE_SAME_SITE,
    expires: expiresAt,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...common,
    httpOnly: true,
    path: `${env.API_PREFIX}/auth`,
  });
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    ...common,
    httpOnly: false,
    path: '/',
  });
  return csrfToken;
}

function clearAuthCookies(res: Response): void {
  const opts = {
    secure: env.COOKIE_SECURE || env.NODE_ENV === 'production',
    sameSite: env.COOKIE_SAME_SITE,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
  res.clearCookie(REFRESH_COOKIE_NAME, { ...opts, httpOnly: true, path: `${env.API_PREFIX}/auth` });
  res.clearCookie(CSRF_COOKIE_NAME, { ...opts, httpOnly: false, path: '/' });
}

router.post(
  '/login',
  authRateLimiter,
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const result = await authService.login(req.body, {
      ipAddress: req.ip ?? '',
      userAgent: req.headers['user-agent'] ?? '',
      requestId: req.requestId,
    });
    const csrfToken = setAuthCookies(res, result.refreshToken, result.refreshExpiresAt);
    res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        csrfToken,
        user: result.user,
      },
      requestId: req.requestId,
    });
  }),
);

router.post(
  '/refresh',
  csrfProtectionMiddleware,
  asyncHandler(async (req, res) => {
    const raw = req.cookies?.[REFRESH_COOKIE_NAME];
    const result = await authService.rotateRefreshToken(raw, {
      ipAddress: req.ip ?? '',
      userAgent: req.headers['user-agent'] ?? '',
      requestId: req.requestId,
    });
    const csrfToken = setAuthCookies(res, result.refreshToken, result.refreshExpiresAt);
    res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        csrfToken,
        user: result.user,
      },
      requestId: req.requestId,
    });
  }),
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const raw = req.cookies?.[REFRESH_COOKIE_NAME];
    await authService.logoutCurrentSession(raw);
    clearAuthCookies(res);
    res.json({ success: true, data: { loggedOut: true }, requestId: req.requestId });
  }),
);

router.post(
  '/logout-all',
  authenticate,
  asyncHandler(async (req, res) => {
    await authService.revokeAllUserSessions(req.user!.id, 'LOGOUT_ALL');
    clearAuthCookies(res);
    res.json({ success: true, data: { loggedOutAll: true }, requestId: req.requestId });
  }),
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await UserModel.findById(req.user!.id);
    if (!user) {
      res.status(401).json({ success: false, message: 'User not found' });
      return;
    }
    res.json({ success: true, data: authService.toUserDTO(user), requestId: req.requestId });
  }),
);

router.post(
  '/change-password',
  authenticate,
  validateBody(changePasswordSchema),
  asyncHandler(async (req, res) => {
    await authService.changePassword(req.user!.id, req.body.currentPassword, req.body.newPassword, {
      ipAddress: req.ip ?? '',
      userAgent: req.headers['user-agent'] ?? '',
      requestId: req.requestId,
    });
    clearAuthCookies(res);
    res.json({
      success: true,
      data: { changed: true },
      message: 'Password changed. Please sign in again.',
      requestId: req.requestId,
    });
  }),
);

router.post(
  '/forgot-password',
  authRateLimiter,
  validateBody(forgotPasswordSchema),
  asyncHandler(async (req, res) => {
    const result = await authService.requestPasswordReset(req.body.email);
    res.json({ success: true, data: result, requestId: req.requestId });
  }),
);

router.post(
  '/reset-password',
  authRateLimiter,
  validateBody(resetPasswordSchema),
  asyncHandler(async (req, res) => {
    await authService.resetPasswordWithToken(req.body.token, req.body.newPassword);
    res.json({
      success: true,
      data: { reset: true },
      message: 'Password reset successfully.',
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/sessions',
  authenticate,
  asyncHandler(async (req, res) => {
    const sessions = await authService.listActiveSessions(
      req.user!.id,
      req.cookies?.[REFRESH_COOKIE_NAME],
      req.user!.role === USER_ROLES.OWNER,
    );
    res.json({ success: true, data: sessions, requestId: req.requestId });
  }),
);

router.delete(
  '/sessions/:sessionId',
  authenticate,
  asyncHandler(async (req, res) => {
    await authService.revokeSpecificSession(
      req.user!.id,
      String(req.params.sessionId),
      req.user!.role === USER_ROLES.OWNER,
    );
    res.json({ success: true, data: { revoked: true }, requestId: req.requestId });
  }),
);

router.post(
  '/2fa/setup',
  authenticate,
  asyncHandler(async (req, res) => {
    const data = await authService.initiateTotpSetup(req.user!.id);
    res.json({ success: true, data, requestId: req.requestId });
  }),
);

router.post(
  '/2fa/enable',
  authenticate,
  validateBody(z.object({ code: z.string().trim().length(6) })),
  asyncHandler(async (req, res) => {
    const data = await authService.enableTotp(req.user!.id, req.body.code);
    res.json({ success: true, data, requestId: req.requestId });
  }),
);

router.post(
  '/2fa/disable',
  authenticate,
  validateBody(z.object({ password: z.string().min(1) })),
  asyncHandler(async (req, res) => {
    await authService.disableTotp(req.user!.id, req.body.password);
    res.json({ success: true, data: { disabled: true }, requestId: req.requestId });
  }),
);

export const authRouter = router;
