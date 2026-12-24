import { Router } from 'express';
import {
  createServiceSchema,
  PERMISSIONS,
  RECEIPT_STATUS,
  updateServiceSchema,
  updateStatusSchema,
} from '@shree-ram/shared';
import {
  CategoryModel,
  ReceiptModel,
  ServiceModel,
  ServicePriceHistoryModel,
} from '../../database/models/index.js';
import { ConflictError, NotFoundError } from '../../errors/AppError.js';
import {
  asyncHandler,
  authenticate,
  requirePermission,
  validateBody,
} from '../../middleware/index.js';
import { escapeRegex, toObjectId } from '../../utils/http.js';
import { recordAudit } from '../../services/audit.service.js';

function toServiceDTO(s: any, category?: { name: string; color: string } | null) {
  return {
    id: String(s._id),
    name: s.name,
    code: s.code,
    categoryId: String(s.categoryId),
    categoryName: category?.name ?? undefined,
    categoryColor: category?.color ?? undefined,
    description: s.description ?? '',
    priceInPaise: s.priceInPaise,
    billingUnit: s.billingUnit,
    minimumQuantity: s.minimumQuantity ?? 1,
    maximumQuantity: s.maximumQuantity ?? null,
    allowDecimalQuantity: Boolean(s.allowDecimalQuantity),
    taxConfiguration: s.taxConfiguration ?? { enabled: false, label: 'GST', rateBps: 0 },
    isActive: s.isActive,
    archivedAt: s.archivedAt ? new Date(s.archivedAt).toISOString() : null,
    createdAt: new Date(s.createdAt).toISOString(),
    updatedAt: new Date(s.updatedAt).toISOString(),
  };
}

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission(PERMISSIONS.SERVICES_VIEW),
  asyncHandler(async (req, res) => {
    const filter: Record<string, unknown> = {};
    if (req.query.status === 'active') filter.isActive = true;
    if (req.query.status === 'inactive') filter.isActive = false;
    if (req.query.includeArchived !== 'true') filter.archivedAt = null;
    if (typeof req.query.categoryId === 'string' && req.query.categoryId.trim()) {
      filter.categoryId = toObjectId(req.query.categoryId.trim(), 'categoryId');
    }
    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const rx = new RegExp(escapeRegex(req.query.search.trim()), 'i');
      filter.$or = [{ name: rx }, { code: rx }, { description: rx }];
    }

    const [services, categories] = await Promise.all([
      ServiceModel.find(filter).sort({ name: 1 }).lean(),
      CategoryModel.find().select('name color').lean(),
    ]);
    const catMap = new Map(categories.map((c) => [String(c._id), { name: c.name, color: c.color }]));

    res.json({
      success: true,
      data: services.map((s) => toServiceDTO(s, catMap.get(String(s.categoryId)))),
      requestId: req.requestId,
    });
  }),
);

router.post(
  '/',
  requirePermission(PERMISSIONS.SERVICES_MANAGE),
  validateBody(createServiceSchema),
  asyncHandler(async (req, res) => {
    const existing = await ServiceModel.findOne({ code: req.body.code }).lean();
    if (existing) throw new ConflictError('An item with this code already exists.');

    // Unified Category+Service flow: if no categoryId is supplied, auto-find or create a matching Category
    // so dashboard category-wise sales charts & historical receipt snapshots keep working seamlessly.
    let category: any = null;
    if (req.body.categoryId) {
      const catId = toObjectId(req.body.categoryId, 'categoryId');
      category = await CategoryModel.findById(catId).lean();
      if (!category || category.archivedAt) throw new NotFoundError('Selected category not found.');
    } else {
      const catCode = req.body.code.slice(0, 24);
      category = await CategoryModel.findOne({
        $or: [{ code: catCode }, { name: req.body.name }],
      })
        .collation({ locale: 'en', strength: 2 })
        .lean();
      if (!category) {
        category = await CategoryModel.create({
          name: req.body.name.slice(0, 80),
          code: catCode,
          description: '',
          parentCategoryId: null,
          icon: 'Layers',
          color: '#C6A75E',
          displayOrder: 0,
          isActive: true,
          createdBy: req.user!.id,
        });
      }
    }
    const catId = category._id;

    const created = await ServiceModel.create({
      name: req.body.name,
      code: req.body.code,
      categoryId: catId,
      description: req.body.description,
      priceInPaise: req.body.priceInPaise,
      billingUnit: req.body.billingUnit,
      minimumQuantity: req.body.minimumQuantity,
      maximumQuantity: req.body.maximumQuantity ?? null,
      allowDecimalQuantity: req.body.allowDecimalQuantity,
      taxConfiguration: req.body.taxConfiguration ?? { enabled: false, label: 'GST', rateBps: 0 },
      isActive: req.body.isActive,
      createdBy: req.user!.id,
    });

    await ServicePriceHistoryModel.create({
      serviceId: created._id,
      previousPriceInPaise: 0,
      newPriceInPaise: created.priceInPaise,
      reason: 'Initial service price',
      changedBy: req.user!.id,
    });

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'SERVICE_CREATED',
      entityType: 'Service',
      entityId: String(created._id),
      changes: req.body,
      requestId: req.requestId,
    });

    res.status(201).json({
      success: true,
      data: toServiceDTO(created, { name: category.name, color: category.color }),
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/:id',
  requirePermission(PERMISSIONS.SERVICES_VIEW),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'service id');
    const svc = await ServiceModel.findById(id).lean();
    if (!svc) throw new NotFoundError('Service not found.');
    const cat = await CategoryModel.findById(svc.categoryId).select('name color').lean();

    const [salesAgg] = await ReceiptModel.aggregate([
      { $match: { receiptStatus: RECEIPT_STATUS.FINALIZED, 'items.serviceId': id } },
      { $unwind: '$items' },
      { $match: { 'items.serviceId': id } },
      {
        $group: {
          _id: '$items.serviceId',
          totalSalesInPaise: { $sum: '$items.lineTotalInPaise' },
          lineItemsCount: { $sum: 1 },
        },
      },
    ]);

    res.json({
      success: true,
      data: {
        ...toServiceDTO(svc, cat ? { name: cat.name, color: cat.color } : null),
        totalSalesInPaise: salesAgg?.totalSalesInPaise ?? 0,
        lineItemsCount: salesAgg?.lineItemsCount ?? 0,
      },
      requestId: req.requestId,
    });
  }),
);

router.patch(
  '/:id',
  requirePermission(PERMISSIONS.SERVICES_MANAGE),
  validateBody(updateServiceSchema),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'service id');
    const svc = await ServiceModel.findById(id);
    if (!svc) throw new NotFoundError('Service not found.');

    if (req.body.categoryId) {
      const cat = await CategoryModel.findById(req.body.categoryId).lean();
      if (!cat || cat.archivedAt) throw new NotFoundError('Target category not found.');
      svc.categoryId = cat._id;
    }

    const previousPrice = svc.priceInPaise;
    if (req.body.name !== undefined) svc.name = req.body.name;
    if (req.body.code !== undefined) svc.code = req.body.code;
    if (req.body.description !== undefined) svc.description = req.body.description;
    if (req.body.priceInPaise !== undefined) svc.priceInPaise = req.body.priceInPaise;
    if (req.body.billingUnit !== undefined) svc.billingUnit = req.body.billingUnit;
    if (req.body.minimumQuantity !== undefined) svc.minimumQuantity = req.body.minimumQuantity;
    if (req.body.maximumQuantity !== undefined) svc.maximumQuantity = req.body.maximumQuantity;
    if (req.body.allowDecimalQuantity !== undefined) {
      svc.allowDecimalQuantity = req.body.allowDecimalQuantity;
    }
    if (req.body.taxConfiguration !== undefined) {
      svc.taxConfiguration = req.body.taxConfiguration;
    }
    if (req.body.isActive !== undefined) svc.isActive = req.body.isActive;

    await svc.save();

    if (req.body.priceInPaise !== undefined && req.body.priceInPaise !== previousPrice) {
      await ServicePriceHistoryModel.create({
        serviceId: svc._id,
        previousPriceInPaise: previousPrice,
        newPriceInPaise: svc.priceInPaise,
        reason: req.body.priceChangeReason || 'Price updated by administrator',
        changedBy: req.user!.id,
      });
    }

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'SERVICE_UPDATED',
      entityType: 'Service',
      entityId: String(svc._id),
      changes: { ...req.body, previousPriceInPaise: previousPrice },
      requestId: req.requestId,
    });

    const cat = await CategoryModel.findById(svc.categoryId).select('name color').lean();
    res.json({
      success: true,
      data: toServiceDTO(svc, cat ? { name: cat.name, color: cat.color } : null),
      requestId: req.requestId,
    });
  }),
);

router.patch(
  '/:id/status',
  requirePermission(PERMISSIONS.SERVICES_MANAGE),
  validateBody(updateStatusSchema),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'service id');
    const svc = await ServiceModel.findByIdAndUpdate(
      id,
      { $set: { isActive: req.body.isActive } },
      { new: true },
    );
    if (!svc) throw new NotFoundError('Service not found.');
    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: req.body.isActive ? 'SERVICE_ENABLED' : 'SERVICE_DISABLED',
      entityType: 'Service',
      entityId: String(svc._id),
      requestId: req.requestId,
    });
    res.json({ success: true, data: toServiceDTO(svc), requestId: req.requestId });
  }),
);

router.post(
  '/:id/duplicate',
  requirePermission(PERMISSIONS.SERVICES_MANAGE),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'service id');
    const source = await ServiceModel.findById(id).lean();
    if (!source) throw new NotFoundError('Service not found.');

    const suffix = Math.floor(100 + Math.random() * 900);
    const copy = await ServiceModel.create({
      name: `${source.name} (Copy)`,
      code: `${source.code.slice(0, 22)}_${suffix}`,
      categoryId: source.categoryId,
      description: source.description,
      priceInPaise: source.priceInPaise,
      billingUnit: source.billingUnit,
      minimumQuantity: source.minimumQuantity,
      maximumQuantity: source.maximumQuantity,
      allowDecimalQuantity: source.allowDecimalQuantity,
      taxConfiguration: source.taxConfiguration,
      isActive: true,
      createdBy: req.user!.id,
    });

    res.status(201).json({ success: true, data: toServiceDTO(copy), requestId: req.requestId });
  }),
);

router.delete(
  '/:id',
  requirePermission(PERMISSIONS.SERVICES_MANAGE),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'service id');
    const svc = await ServiceModel.findByIdAndUpdate(
      id,
      { $set: { isActive: false, archivedAt: new Date() } },
      { new: true },
    );
    if (!svc) throw new NotFoundError('Service not found.');
    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'SERVICE_ARCHIVED',
      entityType: 'Service',
      entityId: String(id),
      requestId: req.requestId,
    });
    res.json({ success: true, data: { archived: true, id: String(id) }, requestId: req.requestId });
  }),
);

router.get(
  '/:id/price-history',
  requirePermission(PERMISSIONS.SERVICES_VIEW),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'service id');
    const history = await ServicePriceHistoryModel.find({ serviceId: id })
      .sort({ createdAt: -1 })
      .populate('changedBy', 'name username')
      .lean();
    res.json({
      success: true,
      data: history.map((h: any) => ({
        id: String(h._id),
        previousPriceInPaise: h.previousPriceInPaise,
        newPriceInPaise: h.newPriceInPaise,
        reason: h.reason,
        changedByName: h.changedBy?.name ?? 'System',
        createdAt: new Date(h.createdAt).toISOString(),
      })),
      requestId: req.requestId,
    });
  }),
);

export const servicesRouter = router;
