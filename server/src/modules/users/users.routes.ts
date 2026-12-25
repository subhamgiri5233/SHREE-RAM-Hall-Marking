import { Router } from 'express';
import { z } from 'zod';
import {
  ALL_PERMISSIONS,
  createUserSchema,
  DEFAULT_EMPLOYEE_PERMISSIONS,
  passwordSchema,
  PERMISSIONS,
  updateStatusSchema,
  updateUserPermissionsSchema,
  updateUserSchema,
  USER_ROLES,
  type Permission,
} from '@shree-ram/shared';
import {
  PasswordResetTokenModel,
  PaymentModel,
  ReceiptModel,
  RefreshSessionModel,
  UserModel,
} from '../../database/models/index.js';
import { withTransaction } from '../../database/connection.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../errors/AppError.js';
import {
  asyncHandler,
  authenticate,
  invalidateUserCache,
  requirePermission,
  validateBody,
} from '../../middleware/index.js';
import { hashPassword } from '../../utils/crypto.js';
import { toObjectId } from '../../utils/http.js';
import { recordAudit } from '../../services/audit.service.js';
import { revokeAllUserSessions, toUserDTO } from '../auth/auth.service.js';

const router = Router();
router.use(authenticate, requirePermission(PERMISSIONS.USERS_MANAGE));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const users = await UserModel.find().sort({ role: -1, createdAt: -1 });
    res.json({
      success: true,
      data: users.map(toUserDTO),
      requestId: req.requestId,
    });
  }),
);

router.post(
  '/',
  validateBody(createUserSchema),
  asyncHandler(async (req, res) => {
    const { name, username, email, phone, password, role, permissions, mustChangePassword } =
      req.body;
    const exists = await UserModel.findOne({ $or: [{ username }, { email }] }).lean();
    if (exists) {
      throw new ConflictError('A user with this username or email already exists.');
    }
    const assignedPermissions =
      role === USER_ROLES.OWNER
        ? ALL_PERMISSIONS
        : ((permissions && permissions.length > 0
            ? permissions
            : DEFAULT_EMPLOYEE_PERMISSIONS) as Permission[]);

    const passwordHash = await hashPassword(password);
    const created = await UserModel.create({
      name,
      username,
      email,
      phone,
      passwordHash,
      role,
      permissions: assignedPermissions,
      isActive: true,
      mustChangePassword,
    });

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'USER_CREATED',
      entityType: 'User',
      entityId: String(created._id),
      changes: { username, email, role, permissions: assignedPermissions },
      ipAddress: req.ip ?? '',
      requestId: req.requestId,
    });

    res.status(201).json({
      success: true,
      data: toUserDTO(created),
      requestId: req.requestId,
    });
  }),
);

router.patch(
  '/:id',
  validateBody(updateUserSchema),
  asyncHandler(async (req, res) => {
    const userId = toObjectId(String(req.params.id), 'user id');
    const user = await UserModel.findById(userId);
    if (!user) throw new NotFoundError('User not found.');

    if (req.body.name !== undefined) user.name = req.body.name;
    if (req.body.email !== undefined) user.email = req.body.email;
    if (req.body.phone !== undefined) user.phone = req.body.phone;
    if (req.body.mustChangePassword !== undefined) {
      user.mustChangePassword = req.body.mustChangePassword;
    }
    await user.save();
    invalidateUserCache(String(user._id));

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'USER_UPDATED',
      entityType: 'User',
      entityId: String(user._id),
      changes: req.body,
      requestId: req.requestId,
    });

    res.json({ success: true, data: toUserDTO(user), requestId: req.requestId });
  }),
);

router.patch(
  '/:id/permissions',
  validateBody(updateUserPermissionsSchema),
  asyncHandler(async (req, res) => {
    const userId = toObjectId(String(req.params.id), 'user id');
    const user = await UserModel.findById(userId);
    if (!user) throw new NotFoundError('User not found.');
    if (user.role === USER_ROLES.OWNER) {
      throw new BadRequestError('Owner permissions cannot be restricted.');
    }
    const previous = user.permissions;
    user.permissions = req.body.permissions as Permission[];
    await user.save();
    invalidateUserCache(String(user._id));

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'USER_PERMISSIONS_UPDATED',
      entityType: 'User',
      entityId: String(user._id),
      changes: { previous, next: user.permissions },
      requestId: req.requestId,
    });

    res.json({ success: true, data: toUserDTO(user), requestId: req.requestId });
  }),
);

router.patch(
  '/:id/status',
  validateBody(updateStatusSchema),
  asyncHandler(async (req, res) => {
    const userId = toObjectId(String(req.params.id), 'user id');
    const user = await UserModel.findById(userId);
    if (!user) throw new NotFoundError('User not found.');

    if (!req.body.isActive && user.role === USER_ROLES.OWNER) {
      const activeOwners = await UserModel.countDocuments({
        role: USER_ROLES.OWNER,
        isActive: true,
        _id: { $ne: user._id },
      });
      if (activeOwners === 0) {
        throw new BadRequestError('Cannot deactivate the last active Owner account.');
      }
    }

    user.isActive = req.body.isActive;
    await user.save();
    invalidateUserCache(String(user._id));
    if (!req.body.isActive) {
      await revokeAllUserSessions(String(user._id), 'ACCOUNT_DEACTIVATED');
    }

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: req.body.isActive ? 'USER_ENABLED' : 'USER_DISABLED',
      entityType: 'User',
      entityId: String(user._id),
      requestId: req.requestId,
    });

    res.json({ success: true, data: toUserDTO(user), requestId: req.requestId });
  }),
);

router.post(
  '/:id/reset-password',
  validateBody(z.object({ newPassword: passwordSchema, mustChangePassword: z.boolean().default(true) })),
  asyncHandler(async (req, res) => {
    const userId = toObjectId(String(req.params.id), 'user id');
    const user = await UserModel.findById(userId);
    if (!user) throw new NotFoundError('User not found.');

    user.passwordHash = await hashPassword(req.body.newPassword);
    user.mustChangePassword = req.body.mustChangePassword;
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    await user.save();
    invalidateUserCache(String(user._id));
    await revokeAllUserSessions(String(user._id), 'ADMIN_PASSWORD_RESET');

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'USER_PASSWORD_RESET_BY_OWNER',
      entityType: 'User',
      entityId: String(user._id),
      requestId: req.requestId,
    });

    res.json({ success: true, data: { reset: true }, requestId: req.requestId });
  }),
);

router.post(
  '/:id/revoke-sessions',
  asyncHandler(async (req, res) => {
    const userId = toObjectId(String(req.params.id), 'user id');
    await revokeAllUserSessions(String(userId), 'OWNER_REVOKED');
    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'USER_SESSIONS_REVOKED',
      entityType: 'User',
      entityId: String(userId),
      requestId: req.requestId,
    });
    res.json({ success: true, data: { revoked: true }, requestId: req.requestId });
  }),
);

router.get(
  '/:id/activity',
  asyncHandler(async (req, res) => {
    const userId = toObjectId(String(req.params.id), 'user id');
    const [receipts, payments] = await Promise.all([
      ReceiptModel.find({ createdBy: userId })
        .sort({ createdAt: -1 })
        .limit(20)
        .select('receiptNumber customerSnapshot grandTotalInPaise paidAmountInPaise dueAmountInPaise paymentStatus receiptStatus createdAt')
        .lean(),
      PaymentModel.find({ recordedBy: userId })
        .sort({ createdAt: -1 })
        .limit(20)
        .select('paymentNumber amountInPaise paymentMethod transactionStatus receivedAt')
        .lean(),
    ]);
    res.json({
      success: true,
      data: { receipts, payments },
      requestId: req.requestId,
    });
  }),
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const userId = toObjectId(String(req.params.id), 'user id');
    if (String(userId) === req.user!.id) {
      throw new BadRequestError('You cannot delete your own currently logged-in account.');
    }

    const user = await UserModel.findById(userId).lean();
    if (!user) throw new NotFoundError('User not found.');

    if (user.role === USER_ROLES.OWNER) {
      const otherActiveOwners = await UserModel.countDocuments({
        role: USER_ROLES.OWNER,
        isActive: true,
        _id: { $ne: userId },
      });
      if (otherActiveOwners === 0) {
        throw new BadRequestError('Cannot delete the last active Owner account.');
      }
    }

    await withTransaction(async (session) => {
      await RefreshSessionModel.deleteMany({ userId }, { session });
      await PasswordResetTokenModel.deleteMany({ userId }, { session });
      await UserModel.deleteOne({ _id: userId }, { session });
      invalidateUserCache(String(userId));

      await recordAudit({
        userId: req.user!.id,
        userSnapshot: req.user!.username,
        action: 'USER_DELETED',
        entityType: 'User',
        entityId: String(userId),
        changes: { username: user.username, name: user.name, role: user.role },
        requestId: req.requestId,
        session,
      });
    });

    res.json({
      success: true,
      data: { deleted: true, id: String(userId) },
      requestId: req.requestId,
    });
  }),
);

export const usersRouter = router;
