import { Router } from 'express';
import { z } from 'zod';
import {
  createReceiptSchema,
  LEDGER_TRANSACTION_TYPES,
  PERMISSIONS,
  RECEIPT_STATUS,
  receiptListFilterSchema,
  receiptPaymentInputSchema,
  USER_ROLES,
  voidReceiptSchema,
} from '@shree-ram/shared';
import { LedgerEntryModel, PaymentModel, ReceiptModel } from '../../database/models/index.js';
import { ForbiddenError, NotFoundError } from '../../errors/AppError.js';
import {
  asyncHandler,
  authenticate,
  hasPermission,
  requireAnyPermission,
  requirePermission,
  validateBody,
  validateQuery,
} from '../../middleware/index.js';
import { buildPaginationMeta, escapeRegex, toObjectId } from '../../utils/http.js';
import * as receiptsService from './receipts.service.js';
import { createPayment } from '../payments/payments.service.js';
import { renderReceiptPdf } from '../../services/pdf.service.js';
import { getOrCreateShopSettings } from '../settings/settings.routes.js';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requireAnyPermission(PERMISSIONS.RECEIPTS_VIEW_ALL, PERMISSIONS.RECEIPTS_VIEW_OWN),
  validateQuery(receiptListFilterSchema),
  asyncHandler(async (req, res) => {
    const q = req.query as unknown as z.infer<typeof receiptListFilterSchema>;
    const skip = (q.page - 1) * q.limit;
    const filter: Record<string, unknown> = {};

    const canViewAll =
      req.user!.role === USER_ROLES.OWNER ||
      hasPermission(req.user!, PERMISSIONS.RECEIPTS_VIEW_ALL);
    if (!canViewAll) {
      filter.createdBy = toObjectId(req.user!.id);
    }

    if (q.receiptStatus) filter.receiptStatus = q.receiptStatus;
    if (q.paymentStatus) filter.paymentStatus = q.paymentStatus;
    if (q.categoryId) filter['items.categoryId'] = toObjectId(q.categoryId);
    if (q.serviceId) filter['items.serviceId'] = toObjectId(q.serviceId);
    if (q.employeeId && canViewAll) filter.createdBy = toObjectId(q.employeeId);
    if (q.customerId) filter.customerId = toObjectId(q.customerId);

    if (q.startDate || q.endDate) {
      const dateField = q.receiptStatus === 'DRAFT' ? 'createdAt' : 'finalizedAt';
      const range: Record<string, Date> = {};
      if (q.startDate) range.$gte = new Date(q.startDate);
      if (q.endDate) {
        const end = new Date(q.endDate);
        if (/^\d{4}-\d{2}-\d{2}$/.test(q.endDate)) end.setUTCHours(23, 59, 59, 999);
        range.$lte = end;
      }
      filter[dateField] = range;
    }

    if (q.minAmountPaise !== undefined || q.maxAmountPaise !== undefined) {
      const amt: Record<string, number> = {};
      if (q.minAmountPaise !== undefined) amt.$gte = q.minAmountPaise;
      if (q.maxAmountPaise !== undefined) amt.$lte = q.maxAmountPaise;
      filter.grandTotalInPaise = amt;
    }

    if (q.search) {
      const rx = new RegExp(escapeRegex(q.search), 'i');
      filter.$or = [
        { receiptNumber: rx },
        { 'customerSnapshot.name': rx },
        { 'customerSnapshot.phone': rx },
        { 'customerSnapshot.businessName': rx },
        { customerReference: rx },
      ];
    }

    const sortDir = q.sortOrder === 'asc' ? 1 : -1;
    const sort: Record<string, 1 | -1> = { [q.sortBy]: sortDir };

    const [docs, total] = await Promise.all([
      ReceiptModel.find(filter)
        .select('-shopSnapshot.receiptLogo')
        .sort(sort)
        .skip(skip)
        .limit(q.limit)
        .lean(),
      ReceiptModel.countDocuments(filter),
    ]);

    const uniqueCustomerIds = [
      ...new Set(
        docs
          .map((d) => (d.customerId ? String(d.customerId) : ''))
          .filter(Boolean),
      ),
    ].map((id) => toObjectId(id));

    const customerDueMap = new Map<string, { totalDue: number; unpaidCount: number }>();
    if (uniqueCustomerIds.length > 0) {
      const [receiptDuesAgg, openingAgg] = await Promise.all([
        ReceiptModel.aggregate([
          {
            $match: {
              customerId: { $in: uniqueCustomerIds },
              receiptStatus: RECEIPT_STATUS.FINALIZED,
              dueAmountInPaise: { $gt: 0 },
            },
          },
          {
            $group: {
              _id: '$customerId',
              totalDue: { $sum: '$dueAmountInPaise' },
              unpaidCount: { $sum: 1 },
            },
          },
        ]),
        LedgerEntryModel.aggregate([
          {
            $match: {
              customerId: { $in: uniqueCustomerIds },
              transactionType: LEDGER_TRANSACTION_TYPES.OPENING_BALANCE,
            },
          },
          {
            $group: {
              _id: '$customerId',
              opening: { $sum: { $subtract: ['$debitInPaise', '$creditInPaise'] } },
            },
          },
        ]),
      ]);

      for (const r of receiptDuesAgg) {
        customerDueMap.set(String(r._id), {
          totalDue: r.totalDue ?? 0,
          unpaidCount: r.unpaidCount ?? 0,
        });
      }
      for (const o of openingAgg) {
        const key = String(o._id);
        const existing = customerDueMap.get(key) ?? { totalDue: 0, unpaidCount: 0 };
        existing.totalDue += o.opening ?? 0;
        customerDueMap.set(key, existing);
      }
    }

    res.json({
      success: true,
      data: docs.map((d) => {
        const dto = receiptsService.toReceiptDTO(d);
        const dueInfo = dto.customerId ? customerDueMap.get(dto.customerId) : undefined;
        return {
          ...dto,
          customerTotalDueInPaise: Math.max(0, dueInfo?.totalDue ?? 0),
          customerUnpaidReceiptsCount: dueInfo?.unpaidCount ?? 0,
        };
      }),
      meta: buildPaginationMeta(q.page, q.limit, total),
      requestId: req.requestId,
    });
  }),
);

router.post(
  '/',
  requirePermission(PERMISSIONS.RECEIPTS_CREATE),
  validateBody(createReceiptSchema),
  asyncHandler(async (req, res) => {
    const idempotencyKey =
      req.body.idempotencyKey || (req.headers['idempotency-key'] as string | undefined);
    const result = await receiptsService.createReceipt(
      { ...req.body, idempotencyKey },
      req.user!,
      req.requestId,
    );
    res.status(result.idempotentReplay ? 200 : 201).json({
      success: true,
      data: result.receipt,
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/:id',
  requireAnyPermission(PERMISSIONS.RECEIPTS_VIEW_ALL, PERMISSIONS.RECEIPTS_VIEW_OWN),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'receipt id');
    const doc = await ReceiptModel.findById(id).lean();
    if (!doc) throw new NotFoundError('Receipt not found.');
    const canViewAll =
      req.user!.role === USER_ROLES.OWNER ||
      hasPermission(req.user!, PERMISSIONS.RECEIPTS_VIEW_ALL);
    if (!canViewAll && String(doc.createdBy) !== req.user!.id) {
      throw new ForbiddenError('You do not have permission to view this receipt.');
    }
    res.json({
      success: true,
      data: receiptsService.toReceiptDTO(doc),
      requestId: req.requestId,
    });
  }),
);

router.patch(
  '/:id/draft',
  requirePermission(PERMISSIONS.RECEIPTS_EDIT_DRAFT),
  validateBody(createReceiptSchema),
  asyncHandler(async (req, res) => {
    const updated = await receiptsService.updateDraftReceipt(
      String(req.params.id),
      req.body,
      req.user!,
      req.requestId,
    );
    res.json({ success: true, data: updated, requestId: req.requestId });
  }),
);

router.patch(
  '/:id',
  requirePermission(PERMISSIONS.RECEIPTS_VOID),
  validateBody(createReceiptSchema),
  asyncHandler(async (req, res) => {
    const updated = await receiptsService.updateReceiptAtomically(
      String(req.params.id),
      req.body,
      req.user!,
      req.requestId,
    );
    res.json({ success: true, data: updated, requestId: req.requestId });
  }),
);

router.post(
  '/:id/finalize',
  requirePermission(PERMISSIONS.RECEIPTS_CREATE),
  validateBody(
    z.object({
      payments: z.array(receiptPaymentInputSchema).max(10).optional().default([]),
    }),
  ),
  asyncHandler(async (req, res) => {
    const finalized = await receiptsService.finalizeDraftReceipt(
      String(req.params.id),
      req.body.payments,
      req.user!,
      req.requestId,
    );
    res.json({ success: true, data: finalized, requestId: req.requestId });
  }),
);

router.post(
  '/:id/void',
  requirePermission(PERMISSIONS.RECEIPTS_VOID),
  validateBody(voidReceiptSchema),
  asyncHandler(async (req, res) => {
    const voided = await receiptsService.voidReceipt(
      String(req.params.id),
      req.body.reason,
      req.user!,
      req.requestId,
    );
    res.json({ success: true, data: voided, requestId: req.requestId });
  }),
);

router.delete(
  '/:id',
  requirePermission(PERMISSIONS.RECEIPTS_VOID),
  asyncHandler(async (req, res) => {
    const result = await receiptsService.deleteReceiptAtomically(
      String(req.params.id),
      req.user!,
      req.requestId,
    );
    res.json({ success: true, data: result, requestId: req.requestId });
  }),
);

router.post(
  '/:id/reprint',
  requirePermission(PERMISSIONS.RECEIPTS_PRINT),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'receipt id');
    const doc = await ReceiptModel.findByIdAndUpdate(
      id,
      { $inc: { reprintCount: 1 } },
      { new: true },
    ).lean();
    if (!doc) throw new NotFoundError('Receipt not found.');
    res.json({ success: true, data: receiptsService.toReceiptDTO(doc), requestId: req.requestId });
  }),
);

router.get(
  '/:id/payments',
  requireAnyPermission(PERMISSIONS.RECEIPTS_VIEW_ALL, PERMISSIONS.RECEIPTS_VIEW_OWN, PERMISSIONS.PAYMENTS_VIEW),
  asyncHandler(async (req, res) => {
    const data = await receiptsService.getReceiptPaymentAllocations(String(req.params.id));
    res.json({ success: true, data, requestId: req.requestId });
  }),
);

router.post(
  '/:id/payments',
  requirePermission(PERMISSIONS.PAYMENTS_RECORD),
  validateBody(
    receiptPaymentInputSchema.extend({
      idempotencyKey: z.string().trim().min(8).max(120).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const receiptId = toObjectId(String(req.params.id), 'receipt id');
    const receipt = await ReceiptModel.findById(receiptId).lean();
    if (!receipt) throw new NotFoundError('Receipt not found.');
    const idempotencyKey =
      req.body.idempotencyKey || (req.headers['idempotency-key'] as string | undefined);

    const result = await createPayment({
      customerId: receipt.customerId ? String(receipt.customerId) : null,
      amountInPaise: req.body.amountInPaise,
      paymentMethod: req.body.paymentMethod,
      transactionReference: req.body.transactionReference,
      notes: req.body.notes || `Payment for ${receipt.receiptNumber ?? ''}`,
      receivedAt: req.body.receivedAt ? new Date(req.body.receivedAt) : new Date(),
      allocations: [{ receiptId: String(receiptId), amountInPaise: req.body.amountInPaise }],
      idempotencyKey,
      recordedBy: req.user!.id,
      recordedByUsername: req.user!.username,
      requestId: req.requestId,
    });

    res.status(result.idempotentReplay ? 200 : 201).json({
      success: true,
      data: {
        ...result.payment,
        id: String(result.payment._id),
      },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/:id/pdf',
  requirePermission(PERMISSIONS.RECEIPTS_PRINT),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'receipt id');
    const doc = await ReceiptModel.findById(id).lean();
    if (!doc) throw new NotFoundError('Receipt not found.');
    const settings = await getOrCreateShopSettings();
    const paperWidth =
      req.query.paperWidth === '58mm' || req.query.paperWidth === '80mm' || req.query.paperWidth === 'A4'
        ? req.query.paperWidth
        : doc.shopSnapshot.paperWidth || settings.paperWidth;
    const isDuplicate = req.query.duplicate === 'true';
    const allocations = await receiptsService.getReceiptPaymentAllocations(String(id));

    const pdf = await renderReceiptPdf(receiptsService.toReceiptDTO(doc), {
      paperWidth,
      timeZone: settings.timezone,
      duplicate: isDuplicate,
      payments: allocations.filter((a) => !a.reversedAt),
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${doc.receiptNumber ?? 'draft-receipt'}.pdf"`,
    );
    res.send(pdf);
  }),
);

// Keep unused PaymentModel warning away if not needed
void PaymentModel;

export const receiptsRouter = router;
