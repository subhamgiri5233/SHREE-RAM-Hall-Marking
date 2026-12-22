import { Router } from 'express';
import {
  createCategorySchema,
  PERMISSIONS,
  RECEIPT_STATUS,
  updateCategorySchema,
  updateStatusSchema,
} from '@shree-ram/shared';
import {
  CategoryModel,
  ReceiptModel,
  ServiceModel,
} from '../../database/models/index.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../errors/AppError.js';
import {
  asyncHandler,
  authenticate,
  requirePermission,
  validateBody,
} from '../../middleware/index.js';
import { escapeRegex, toObjectId } from '../../utils/http.js';
import { recordAudit } from '../../services/audit.service.js';
import { getOrCreateShopSettings } from '../settings/settings.routes.js';

async function wouldCreateCycle(categoryId: string, newParentId: string): Promise<boolean> {
  let cursor: string | null = newParentId;
  const visited = new Set<string>([categoryId]);
  while (cursor) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    const parent: { parentCategoryId?: unknown } | null = await CategoryModel.findById(cursor)
      .select('parentCategoryId')
      .lean();
    cursor = parent?.parentCategoryId ? String(parent.parentCategoryId) : null;
  }
  return false;
}

function toCategoryDTO(c: any, parentName?: string | null, serviceCount?: number) {
  return {
    id: String(c._id),
    name: c.name,
    code: c.code,
    description: c.description ?? '',
    parentCategoryId: c.parentCategoryId ? String(c.parentCategoryId) : null,
    parentCategoryName: parentName ?? null,
    icon: c.icon ?? 'Layers',
    color: c.color ?? '#0F172A',
    displayOrder: c.displayOrder ?? 0,
    isActive: c.isActive,
    archivedAt: c.archivedAt ? new Date(c.archivedAt).toISOString() : null,
    ...(serviceCount !== undefined ? { serviceCount } : {}),
    createdAt: new Date(c.createdAt).toISOString(),
    updatedAt: new Date(c.updatedAt).toISOString(),
  };
}

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission(PERMISSIONS.CATEGORIES_VIEW),
  asyncHandler(async (req, res) => {
    const filter: Record<string, unknown> = {};
    if (req.query.status === 'active') filter.isActive = true;
    if (req.query.status === 'inactive') filter.isActive = false;
    if (req.query.includeArchived !== 'true') filter.archivedAt = null;
    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const rx = new RegExp(escapeRegex(req.query.search.trim()), 'i');
      filter.$or = [{ name: rx }, { code: rx }, { description: rx }];
    }

    const [categories, serviceCounts] = await Promise.all([
      CategoryModel.find(filter).sort({ displayOrder: 1, name: 1 }).lean(),
      ServiceModel.aggregate([
        { $match: { archivedAt: null } },
        { $group: { _id: '$categoryId', count: { $sum: 1 } } },
      ]),
    ]);

    const nameById = new Map(categories.map((c) => [String(c._id), c.name]));
    const countById = new Map(serviceCounts.map((s) => [String(s._id), s.count as number]));

    res.json({
      success: true,
      data: categories.map((c) =>
        toCategoryDTO(
          c,
          c.parentCategoryId ? nameById.get(String(c.parentCategoryId)) ?? null : null,
          countById.get(String(c._id)) ?? 0,
        ),
      ),
      requestId: req.requestId,
    });
  }),
);

router.post(
  '/',
  requirePermission(PERMISSIONS.CATEGORIES_MANAGE),
  validateBody(createCategorySchema),
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const totalCount = await CategoryModel.countDocuments({ archivedAt: null });
    if (totalCount >= settings.maxCategoriesLimit) {
      throw new BadRequestError(
        `Category limit (${settings.maxCategoriesLimit}) reached. You can raise this in Shop Settings.`,
      );
    }

    const parentId = req.body.parentCategoryId ? toObjectId(req.body.parentCategoryId, 'parentCategoryId') : null;
    if (parentId) {
      const parentExists = await CategoryModel.exists({ _id: parentId, archivedAt: null });
      if (!parentExists) throw new NotFoundError('Parent category not found.');
    }

    const duplicate = await CategoryModel.findOne({
      name: req.body.name,
      parentCategoryId: parentId,
    })
      .collation({ locale: 'en', strength: 2 })
      .lean();
    if (duplicate) {
      throw new ConflictError('A category with this name already exists under the same parent.');
    }

    const created = await CategoryModel.create({
      name: req.body.name,
      code: req.body.code,
      description: req.body.description,
      parentCategoryId: parentId,
      icon: req.body.icon,
      color: req.body.color,
      displayOrder: req.body.displayOrder,
      isActive: req.body.isActive,
      createdBy: req.user!.id,
    });

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'CATEGORY_CREATED',
      entityType: 'Category',
      entityId: String(created._id),
      changes: req.body,
      requestId: req.requestId,
    });

    res.status(201).json({
      success: true,
      data: toCategoryDTO(created, null, 0),
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/:id',
  requirePermission(PERMISSIONS.CATEGORIES_VIEW),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'category id');
    const cat = await CategoryModel.findById(id).lean();
    if (!cat) throw new NotFoundError('Category not found.');
    const [parent, serviceCount] = await Promise.all([
      cat.parentCategoryId ? CategoryModel.findById(cat.parentCategoryId).select('name').lean() : null,
      ServiceModel.countDocuments({ categoryId: id, archivedAt: null }),
    ]);
    res.json({
      success: true,
      data: toCategoryDTO(cat, parent?.name ?? null, serviceCount),
      requestId: req.requestId,
    });
  }),
);

router.patch(
  '/:id',
  requirePermission(PERMISSIONS.CATEGORIES_MANAGE),
  validateBody(updateCategorySchema),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'category id');
    const cat = await CategoryModel.findById(id);
    if (!cat) throw new NotFoundError('Category not found.');

    if (req.body.parentCategoryId !== undefined) {
      const nextParent = req.body.parentCategoryId ? String(req.body.parentCategoryId) : null;
      if (nextParent === String(id)) {
        throw new BadRequestError('A category cannot be its own parent.');
      }
      if (nextParent) {
        if (await wouldCreateCycle(String(id), nextParent)) {
          throw new BadRequestError('Circular parent-child category relationship detected.');
        }
        const exists = await CategoryModel.exists({ _id: nextParent, archivedAt: null });
        if (!exists) throw new NotFoundError('Parent category not found.');
        cat.parentCategoryId = toObjectId(nextParent, 'parentCategoryId');
      } else {
        cat.parentCategoryId = null;
      }
    }

    if (req.body.name !== undefined) cat.name = req.body.name;
    if (req.body.code !== undefined) cat.code = req.body.code;
    if (req.body.description !== undefined) cat.description = req.body.description;
    if (req.body.icon !== undefined) cat.icon = req.body.icon;
    if (req.body.color !== undefined) cat.color = req.body.color;
    if (req.body.displayOrder !== undefined) cat.displayOrder = req.body.displayOrder;
    if (req.body.isActive !== undefined) cat.isActive = req.body.isActive;

    await cat.save();

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'CATEGORY_UPDATED',
      entityType: 'Category',
      entityId: String(cat._id),
      changes: req.body,
      requestId: req.requestId,
    });

    res.json({ success: true, data: toCategoryDTO(cat), requestId: req.requestId });
  }),
);

router.patch(
  '/:id/status',
  requirePermission(PERMISSIONS.CATEGORIES_MANAGE),
  validateBody(updateStatusSchema),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'category id');
    const cat = await CategoryModel.findByIdAndUpdate(
      id,
      { $set: { isActive: req.body.isActive } },
      { new: true },
    );
    if (!cat) throw new NotFoundError('Category not found.');
    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: req.body.isActive ? 'CATEGORY_ENABLED' : 'CATEGORY_DISABLED',
      entityType: 'Category',
      entityId: String(cat._id),
      requestId: req.requestId,
    });
    res.json({ success: true, data: toCategoryDTO(cat), requestId: req.requestId });
  }),
);

router.delete(
  '/:id',
  requirePermission(PERMISSIONS.CATEGORIES_MANAGE),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'category id');
    const cat = await CategoryModel.findById(id);
    if (!cat) throw new NotFoundError('Category not found.');

    const [usedInReceipts, usedInServices, hasChildren] = await Promise.all([
      ReceiptModel.exists({ 'items.categoryId': id }),
      ServiceModel.exists({ categoryId: id, archivedAt: null }),
      CategoryModel.exists({ parentCategoryId: id, archivedAt: null }),
    ]);

    if (hasChildren) {
      throw new ConflictError('Cannot archive a category that has active subcategories.');
    }
    if (usedInServices) {
      throw new ConflictError('Cannot archive a category with active services. Disable or move them first.');
    }

    // Soft-archive if referenced by receipts or always keep safe audit history
    cat.isActive = false;
    cat.archivedAt = new Date();
    await cat.save();

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: usedInReceipts ? 'CATEGORY_SOFT_ARCHIVED' : 'CATEGORY_ARCHIVED',
      entityType: 'Category',
      entityId: String(cat._id),
      requestId: req.requestId,
    });

    res.json({ success: true, data: { archived: true, id: String(id) }, requestId: req.requestId });
  }),
);

router.get(
  '/:id/services',
  requirePermission(PERMISSIONS.CATEGORIES_VIEW),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'category id');
    const services = await ServiceModel.find({ categoryId: id, archivedAt: null })
      .sort({ name: 1 })
      .lean();
    res.json({
      success: true,
      data: services.map((s) => ({
        id: String(s._id),
        name: s.name,
        code: s.code,
        categoryId: String(s.categoryId),
        description: s.description,
        priceInPaise: s.priceInPaise,
        billingUnit: s.billingUnit,
        allowDecimalQuantity: s.allowDecimalQuantity,
        taxConfiguration: s.taxConfiguration,
        isActive: s.isActive,
        archivedAt: s.archivedAt,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
      })),
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/:id/analytics',
  requirePermission(PERMISSIONS.CATEGORIES_VIEW),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'category id');
    const [salesAgg] = await ReceiptModel.aggregate([
      { $match: { receiptStatus: RECEIPT_STATUS.FINALIZED, 'items.categoryId': id } },
      { $unwind: '$items' },
      { $match: { 'items.categoryId': id } },
      {
        $group: {
          _id: '$items.categoryId',
          grossSalesInPaise: { $sum: '$items.lineTotalInPaise' },
          lineItemsCount: { $sum: 1 },
          receiptIds: { $addToSet: '$_id' },
        },
      },
      {
        $project: {
          grossSalesInPaise: 1,
          lineItemsCount: 1,
          receiptCount: { $size: '$receiptIds' },
        },
      },
    ]);

    res.json({
      success: true,
      data: {
        categoryId: String(id),
        grossSalesInPaise: salesAgg?.grossSalesInPaise ?? 0,
        receiptCount: salesAgg?.receiptCount ?? 0,
        lineItemsCount: salesAgg?.lineItemsCount ?? 0,
        allocationNote:
          'Payments are allocated at receipt level unless itemized. Category-level sales reflect exact finalized receipt line totals.',
      },
      requestId: req.requestId,
    });
  }),
);

export const categoriesRouter = router;
