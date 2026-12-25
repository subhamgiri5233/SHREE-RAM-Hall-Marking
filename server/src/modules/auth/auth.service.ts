import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import {
  USER_ROLES,
  type Permission,
  type UserDTO,
} from '@shree-ram/shared';
import { env } from '../../config/env.js';
import {
  PasswordResetTokenModel,
  RefreshSessionModel,
  UserModel,
  type IUser,
} from '../../database/models/index.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../errors/AppError.js';
import {
  buildOtpAuthUrl,
  decryptSecret,
  encryptSecret,
  generateRandomToken,
  generateRecoveryCodes,
  generateTotpSecret,
  hashPassword,
  safeEqual,
  sha256,
  verifyPassword,
  verifyTotp,
} from '../../utils/crypto.js';
import { recordAudit } from '../../services/audit.service.js';
import { logger } from '../../config/logger.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export function toUserDTO(user: IUser): UserDTO {
  return {
    id: String(user._id),
    name: user.name,
    username: user.username,
    email: user.email,
    phone: user.phone ?? '',
    role: user.role,
    permissions: (user.permissions ?? []) as Permission[],
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    totpEnabled: Boolean(user.totpEnabled),
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
  };
}

function signAccessToken(user: IUser): string {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      typ: 'access',
    },
    env.JWT_ACCESS_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    },
  );
}

function signRefreshTokenRaw(): string {
  return generateRandomToken(48);
}

export async function login(
  input: { usernameOrEmail: string; password: string; totpCode?: string },
  meta: { ipAddress: string; userAgent: string; requestId: string },
) {
  const identifier = input.usernameOrEmail.trim().toLowerCase();
  const user = await UserModel.findOne({
    $or: [{ username: identifier }, { email: identifier }],
  }).select('+totpSecretEncrypted');

  if (!user || !user.isActive) {
    // Timing mitigation with dummy verification path is intentionally kept brief in test
    await recordAudit({
      action: 'AUTH_LOGIN_FAILED',
      entityType: 'Auth',
      changes: { reason: user ? 'account_inactive' : 'unknown_account' },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    throw new UnauthorizedError('Invalid username or password.', 'INVALID_CREDENTIALS');
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    await recordAudit({
      userId: user._id,
      userSnapshot: user.username,
      action: 'AUTH_LOGIN_LOCKED',
      entityType: 'Auth',
      entityId: String(user._id),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    throw new UnauthorizedError('Account temporarily locked due to repeated failed attempts.', 'ACCOUNT_LOCKED');
  }

  const passwordValid = await verifyPassword(user.passwordHash, input.password);
  if (!passwordValid) {
    const attempts = (user.failedLoginAttempts ?? 0) + 1;
    user.failedLoginAttempts = attempts;
    if (attempts >= MAX_FAILED_ATTEMPTS) {
      user.lockedUntil = new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000);
    }
    await user.save();

    await recordAudit({
      userId: user._id,
      userSnapshot: user.username,
      action: 'AUTH_LOGIN_FAILED',
      entityType: 'Auth',
      entityId: String(user._id),
      changes: { attempts, locked: Boolean(user.lockedUntil) },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    throw new UnauthorizedError('Invalid username or password.', 'INVALID_CREDENTIALS');
  }

  // Optional 2FA check
  if (user.totpEnabled && user.totpSecretEncrypted) {
    if (!input.totpCode) {
      throw new UnauthorizedError('Two-factor authentication code is required.', 'TOTP_REQUIRED');
    }
    const secret = decryptSecret(user.totpSecretEncrypted);
    const totpOk = verifyTotp(secret, input.totpCode);
    let recoveryUsed = false;

    if (!totpOk) {
      // Check hashed single-use recovery codes
      const normalizedCode = input.totpCode.trim().toUpperCase();
      const candidateHash = sha256(normalizedCode);
      const matchIdx = user.recoveryCodeHashes.findIndex((h) => safeEqual(h, candidateHash));
      if (matchIdx === -1) {
        await recordAudit({
          userId: user._id,
          userSnapshot: user.username,
          action: 'AUTH_TOTP_FAILED',
          entityType: 'Auth',
          entityId: String(user._id),
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        });
        throw new UnauthorizedError('Invalid authentication code.', 'INVALID_TOTP');
      }
      user.recoveryCodeHashes.splice(matchIdx, 1);
      recoveryUsed = true;
    }

    if (recoveryUsed) {
      await recordAudit({
        userId: user._id,
        userSnapshot: user.username,
        action: 'AUTH_RECOVERY_CODE_USED',
        entityType: 'Auth',
        entityId: String(user._id),
        changes: { remainingRecoveryCodes: user.recoveryCodeHashes.length },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }
  }

  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  user.lastLoginAt = new Date();
  await user.save();

  const accessToken = signAccessToken(user);
  const rawRefreshToken = signRefreshTokenRaw();
  const tokenHash = sha256(rawRefreshToken);
  const tokenFamily = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_DAYS * 86400 * 1000);

  await RefreshSessionModel.create({
    userId: user._id,
    tokenHash,
    tokenFamily,
    userAgent: meta.userAgent.slice(0, 300),
    ipAddress: meta.ipAddress.slice(0, 80),
    expiresAt,
    lastUsedAt: new Date(),
  });

  await recordAudit({
    userId: user._id,
    userSnapshot: user.username,
    action: 'AUTH_LOGIN_SUCCESS',
    entityType: 'Auth',
    entityId: String(user._id),
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return {
    accessToken,
    refreshToken: rawRefreshToken,
    refreshExpiresAt: expiresAt,
    user: toUserDTO(user),
  };
}

export async function rotateRefreshToken(
  rawRefreshToken: string | undefined,
  meta: { ipAddress: string; userAgent: string; requestId: string },
) {
  if (!rawRefreshToken) {
    throw new UnauthorizedError('Refresh session missing.', 'REFRESH_MISSING');
  }

  const tokenHash = sha256(rawRefreshToken);
  const existing = await RefreshSessionModel.findOne({ tokenHash });

  if (!existing) {
    throw new UnauthorizedError('Invalid refresh session.', 'REFRESH_INVALID');
  }

  // Reuse detection: if an already-revoked token is replayed, revoke the entire token family!
  if (existing.revokedAt) {
    await RefreshSessionModel.updateMany(
      { tokenFamily: existing.tokenFamily, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'TOKEN_REUSE_DETECTED' } },
    );
    await recordAudit({
      userId: existing.userId,
      action: 'AUTH_REFRESH_REUSE_DETECTED',
      entityType: 'Auth',
      entityId: String(existing.userId),
      changes: { tokenFamily: existing.tokenFamily },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    throw new UnauthorizedError('Session compromised and revoked. Please sign in again.', 'TOKEN_REUSE');
  }

  if (existing.expiresAt.getTime() <= Date.now()) {
    existing.revokedAt = new Date();
    existing.revokedReason = 'EXPIRED';
    await existing.save();
    throw new UnauthorizedError('Refresh session expired.', 'REFRESH_EXPIRED');
  }

  const user = await UserModel.findById(existing.userId);
  if (!user || !user.isActive) {
    existing.revokedAt = new Date();
    existing.revokedReason = 'ACCOUNT_INACTIVE';
    await existing.save();
    throw new UnauthorizedError('Account is inactive.', 'ACCOUNT_INACTIVE');
  }

  const newRawRefresh = signRefreshTokenRaw();
  const newTokenHash = sha256(newRawRefresh);
  const newExpiresAt = new Date(Math.min(existing.expiresAt.getTime(), Date.now() + env.JWT_REFRESH_DAYS * 86400 * 1000));

  existing.revokedAt = new Date();
  existing.revokedReason = 'ROTATED';
  existing.replacedByTokenHash = newTokenHash;
  existing.lastUsedAt = new Date();
  await existing.save();

  await RefreshSessionModel.create({
    userId: user._id,
    tokenHash: newTokenHash,
    tokenFamily: existing.tokenFamily,
    userAgent: meta.userAgent.slice(0, 300),
    ipAddress: meta.ipAddress.slice(0, 80),
    expiresAt: newExpiresAt,
    lastUsedAt: new Date(),
  });

  const accessToken = signAccessToken(user);
  return {
    accessToken,
    refreshToken: newRawRefresh,
    refreshExpiresAt: newExpiresAt,
    user: toUserDTO(user),
  };
}

export async function logoutCurrentSession(rawRefreshToken?: string): Promise<void> {
  if (!rawRefreshToken) return;
  const tokenHash = sha256(rawRefreshToken);
  await RefreshSessionModel.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'USER_LOGOUT' } },
  );
}

export async function revokeAllUserSessions(userId: string, reason = 'LOGOUT_ALL'): Promise<void> {
  await RefreshSessionModel.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: reason } },
  );
}

export async function listActiveSessions(
  userId: string,
  currentRawRefresh?: string,
  isOwner = false,
) {
  const currentHash = currentRawRefresh ? sha256(currentRawRefresh) : null;
  const now = new Date();
  const filter: Record<string, unknown> = {
    revokedReason: { $ne: 'ROTATED' },
  };
  if (!isOwner) {
    filter.userId = userId;
  }

  const sessions = await RefreshSessionModel.find(filter)
    .populate('userId', 'name username role')
    .sort({ createdAt: -1 })
    .limit(40)
    .lean();

  const items = sessions.map((s: any) => {
    const isActive = !s.revokedAt && new Date(s.expiresAt).getTime() > now.getTime();
    const status: 'ACTIVE' | 'LOGGED_OUT' | 'EXPIRED' = isActive
      ? 'ACTIVE'
      : s.revokedAt
        ? 'LOGGED_OUT'
        : 'EXPIRED';

    return {
      id: String(s._id),
      userId: String(s.userId?._id ?? s.userId),
      userName: s.userId?.name || s.userId?.username || 'Unknown',
      userRole: s.userId?.role || 'EMPLOYEE',
      userAgent: s.userAgent,
      status,
      isActive,
      loginAt: new Date(s.createdAt).toISOString(),
      logoutAt: s.revokedAt ? new Date(s.revokedAt).toISOString() : null,
      lastUsedAt: new Date(s.lastUsedAt).toISOString(),
      createdAt: new Date(s.createdAt).toISOString(),
      expiresAt: new Date(s.expiresAt).toISOString(),
      isCurrent: currentHash === s.tokenHash,
    };
  });

  // Sort: current session first, then active sessions, then recent logouts
  items.sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    return new Date(b.lastUsedAt).getTime() - new Date(a.lastUsedAt).getTime();
  });

  return items;
}

export async function revokeSpecificSession(userId: string, sessionId: string, isOwner: boolean) {
  const query = isOwner ? { _id: sessionId } : { _id: sessionId, userId };
  const session = await RefreshSessionModel.findOneAndUpdate(
    query,
    { $set: { revokedAt: new Date(), revokedReason: 'MANUAL_REVOKE' } },
    { new: true },
  );
  if (!session) throw new NotFoundError('Session not found.');
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  meta: { ipAddress: string; userAgent: string; requestId: string },
) {
  const user = await UserModel.findById(userId);
  if (!user) throw new NotFoundError('User not found.');
  const valid = await verifyPassword(user.passwordHash, currentPassword);
  if (!valid) throw new BadRequestError('Current password is incorrect.', undefined, 'WRONG_PASSWORD');
  if (currentPassword === newPassword) {
    throw new BadRequestError('New password must differ from current password.');
  }
  user.passwordHash = await hashPassword(newPassword);
  user.mustChangePassword = false;
  await user.save();

  await revokeAllUserSessions(userId, 'PASSWORD_CHANGED');

  await recordAudit({
    userId: user._id,
    userSnapshot: user.username,
    action: 'AUTH_PASSWORD_CHANGED',
    entityType: 'User',
    entityId: userId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });
}

export async function requestPasswordReset(email: string): Promise<{ message: string; debugToken?: string }> {
  const user = await UserModel.findOne({ email: email.trim().toLowerCase(), isActive: true });
  // Always return generic message to prevent email enumeration
  const genericMsg = 'If an active account matches that email, a password reset link has been issued.';
  if (!user) return { message: genericMsg };

  const rawToken = generateRandomToken(32);
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

  await PasswordResetTokenModel.updateMany(
    { userId: user._id, usedAt: null },
    { $set: { usedAt: new Date() } },
  );
  await PasswordResetTokenModel.create({
    userId: user._id,
    tokenHash,
    expiresAt,
  });

  logger.info({ userId: String(user._id) }, 'Password reset token generated');
  await recordAudit({
    userId: user._id,
    userSnapshot: user.username,
    action: 'AUTH_PASSWORD_RESET_REQUESTED',
    entityType: 'User',
    entityId: String(user._id),
  });

  return env.NODE_ENV === 'development' || env.NODE_ENV === 'test'
    ? { message: genericMsg, debugToken: rawToken }
    : { message: genericMsg };
}

export async function resetPasswordWithToken(rawToken: string, newPassword: string) {
  const tokenHash = sha256(rawToken);
  const record = await PasswordResetTokenModel.findOne({
    tokenHash,
    usedAt: null,
    expiresAt: { $gt: new Date() },
  });
  if (!record) {
    throw new BadRequestError('Invalid or expired password reset token.', undefined, 'RESET_INVALID');
  }
  const user = await UserModel.findById(record.userId);
  if (!user || !user.isActive) {
    throw new BadRequestError('Account unavailable.');
  }

  record.usedAt = new Date();
  await record.save();

  user.passwordHash = await hashPassword(newPassword);
  user.mustChangePassword = false;
  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  await user.save();

  await revokeAllUserSessions(String(user._id), 'PASSWORD_RESET');

  await recordAudit({
    userId: user._id,
    userSnapshot: user.username,
    action: 'AUTH_PASSWORD_RESET_COMPLETED',
    entityType: 'User',
    entityId: String(user._id),
  });
}

export async function initiateTotpSetup(userId: string) {
  const user = await UserModel.findById(userId);
  if (!user) throw new NotFoundError('User not found.');
  if (user.role !== USER_ROLES.OWNER) {
    throw new ForbiddenError('TOTP setup is currently available for Owner accounts.');
  }
  const secret = generateTotpSecret();
  const otpauthUrl = buildOtpAuthUrl(secret, user.email);
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { width: 220, margin: 1 });

  user.totpPendingSecretEncrypted = encryptSecret(secret);
  await user.save();

  return { secret, otpauthUrl, qrDataUrl };
}

export async function enableTotp(userId: string, code: string) {
  const user = await UserModel.findById(userId).select('+totpPendingSecretEncrypted');
  if (!user || !user.totpPendingSecretEncrypted) {
    throw new BadRequestError('Please start 2FA setup first.');
  }
  const secret = decryptSecret(user.totpPendingSecretEncrypted);
  if (!verifyTotp(secret, code)) {
    throw new BadRequestError('Invalid authenticator code.');
  }
  const recoveryCodes = generateRecoveryCodes(8);
  user.totpEnabled = true;
  user.totpSecretEncrypted = user.totpPendingSecretEncrypted;
  user.totpPendingSecretEncrypted = undefined;
  user.recoveryCodeHashes = recoveryCodes.map((c) => sha256(c));
  await user.save();

  await recordAudit({
    userId: user._id,
    userSnapshot: user.username,
    action: 'AUTH_TOTP_ENABLED',
    entityType: 'User',
    entityId: userId,
  });

  return { recoveryCodes };
}

export async function disableTotp(userId: string, password: string) {
  const user = await UserModel.findById(userId).select('+totpSecretEncrypted');
  if (!user) throw new NotFoundError('User not found.');
  const ok = await verifyPassword(user.passwordHash, password);
  if (!ok) throw new BadRequestError('Password confirmation failed.');

  user.totpEnabled = false;
  user.totpSecretEncrypted = undefined;
  user.totpPendingSecretEncrypted = undefined;
  user.recoveryCodeHashes = [];
  await user.save();

  await recordAudit({
    userId: user._id,
    userSnapshot: user.username,
    action: 'AUTH_TOTP_DISABLED',
    entityType: 'User',
    entityId: userId,
  });
}
