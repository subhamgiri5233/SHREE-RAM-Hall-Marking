import { Router } from 'express';
import { PERMISSIONS } from '@shree-ram/shared';
import { AuditLogModel } from '../../database/models/index.js';
import { asyncHandler, authenticate, requirePermission } from '../../middleware/index.js';
import { buildPaginationMeta, escapeRegex, parsePagination } from '../../utils/http.js';

const router = Router();
router.use(authenticate, requirePermission(PERMISSIONS.AUDIT_VIEW));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = {};
    if (typeof req.query.action === 'string' && req.query.action.trim()) {
      filter.action = { $regex: escapeRegex(req.query.action.trim()), $options: 'i' };
    }
    if (typeof req.query.entityType === 'string' && req.query.entityType.trim()) {
      filter.entityType = req.query.entityType.trim();
    }
    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const rx = new RegExp(escapeRegex(req.query.search.trim()), 'i');
      filter.$or = [{ action: rx }, { entityType: rx }, { entityId: rx }, { userSnapshot: rx }];
    }

    const [items, total] = await Promise.all([
      AuditLogModel.find(filter).sort({ timestamp: -1 }).skip(skip).limit(limit).lean(),
      AuditLogModel.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: items.map((i) => ({
        id: String(i._id),
        userId: i.userId ? String(i.userId) : null,
        userSnapshot: i.userSnapshot,
        action: i.action,
        entityType: i.entityType,
        entityId: i.entityId,
        sanitizedChanges: i.sanitizedChanges,
        ipAddress: i.ipAddress,
        requestId: i.requestId,
        timestamp: i.timestamp.toISOString(),
      })),
      meta: buildPaginationMeta(page, limit, total),
      requestId: req.requestId,
    });
  }),
);

export const auditRouter = router;
