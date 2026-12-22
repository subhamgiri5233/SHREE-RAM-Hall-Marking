import { Router } from 'express';
import {
  createPaymentSchema,
  creditAdjustmentSchema,
  PERMISSIONS,
  refundOrReverseSchema,
} from '@shree-ram/shared';
import {
  PaymentAllocationModel,
  PaymentModel,
  ReceiptModel,
} from '../../database/models/index.js';
import { NotFoundError } from '../../errors/AppError.js';
import {
  asyncHandler,
  authenticate,
  requirePermission,
  validateBody,
} from '../../middleware/index.js';
import {
  buildPaginationMeta,
  escapeRegex,
  parsePagination,
  toObjectId,
} from '../../utils/http.js';
import * as paymentsService from './payments.service.js';
import { renderPaymentReceiptPdf } from '../../services/pdf.service.js';
import { getOrCreateShopSettings } from '../settings/settings.routes.js';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission(PERMISSIONS.PAYMENTS_VIEW),
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = {};
    if (typeof req.query.paymentMethod === 'string' && req.query.paymentMethod.trim()) {
      filter.paymentMethod = req.query.paymentMethod.trim().toUpperCase();
    }
    if (typeof req.query.status === 'string' && req.query.status.trim()) {
      filter.transactionStatus = req.query.status.trim().toUpperCase();
    }
    if (typeof req.query.customerId === 'string' && req.query.customerId.trim()) {
      filter.customerId = toObjectId(req.query.customerId.trim(), 'customerId');
    }
    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const rx = new RegExp(escapeRegex(req.query.search.trim()), 'i');
      filter.$or = [{ paymentNumber: rx }, { transactionReference: rx }, { notes: rx }];
    }
    if (req.query.startDate || req.query.endDate) {
      const range: Record<string, Date> = {};
      if (typeof req.query.startDate === 'string') range.$gte = new Date(req.query.startDate);
      if (typeof req.query.endDate === 'string') range.$lte = new Date(req.query.endDate);
      filter.receivedAt = range;
    }

    const [payments, total] = await Promise.all([
      PaymentModel.find(filter)
        .sort({ receivedAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('customerId', 'name customerCode phone')
        .populate('recordedBy', 'name username')
        .lean(),
      PaymentModel.countDocuments(filter),
    ]);

    const paymentIds = payments.map((p) => p._id);
    const allocations = await PaymentAllocationModel.find({
      paymentId: { $in: paymentIds },
      reversedAt: null,
    })
      .populate('receiptId', 'receiptNumber')
      .lean();

    const allocMap = new Map<string, Array<{ receiptId: string; receiptNumber: string | null; amountInPaise: number }>>();
    for (const a of allocations as any[]) {
      const key = String(a.paymentId);
      const list = allocMap.get(key) ?? [];
      list.push({
        receiptId: String(a.receiptId?._id ?? a.receiptId),
        receiptNumber: a.receiptId?.receiptNumber ?? null,
        amountInPaise: a.amountInPaise,
      });
      allocMap.set(key, list);
    }

    res.json({
      success: true,
      data: payments.map((p: any) => ({
        id: String(p._id),
        paymentNumber: p.paymentNumber,
        customerId: p.customerId ? String(p.customerId._id ?? p.customerId) : null,
        customerName: p.customerId?.name ?? 'Walk-in Customer',
        amountInPaise: p.amountInPaise,
        refundedAmountInPaise: p.refundedAmountInPaise ?? 0,
        paymentMethod: p.paymentMethod,
        transactionReference: p.transactionReference,
        transactionStatus: p.transactionStatus,
        notes: p.notes,
        recordedBy: String(p.recordedBy?._id ?? p.recordedBy),
        recordedByName: p.recordedBy?.name ?? '',
        receivedAt: new Date(p.receivedAt).toISOString(),
        allocations: allocMap.get(String(p._id)) ?? [],
        createdAt: new Date(p.createdAt).toISOString(),
      })),
      meta: buildPaginationMeta(page, limit, total),
      requestId: req.requestId,
    });
  }),
);

router.post(
  '/',
  requirePermission(PERMISSIONS.PAYMENTS_RECORD),
  validateBody(createPaymentSchema),
  asyncHandler(async (req, res) => {
    const idempotencyKey =
      req.body.idempotencyKey || (req.headers['idempotency-key'] as string | undefined);
    const result = await paymentsService.createPayment({
      customerId: req.body.customerId,
      amountInPaise: req.body.amountInPaise,
      paymentMethod: req.body.paymentMethod,
      transactionReference: req.body.transactionReference,
      notes: req.body.notes,
      receivedAt: req.body.receivedAt ? new Date(req.body.receivedAt) : new Date(),
      allocations: req.body.allocations,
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

router.post(
  '/adjustments',
  requirePermission(PERMISSIONS.PAYMENTS_ADJUST),
  validateBody(creditAdjustmentSchema),
  asyncHandler(async (req, res) => {
    const data = await paymentsService.applyCreditAdjustment({
      receiptId: req.body.receiptId,
      amountInPaise: req.body.amountInPaise,
      reason: req.body.reason,
      idempotencyKey: req.body.idempotencyKey,
      userId: req.user!.id,
      username: req.user!.username,
      requestId: req.requestId,
    });
    res.status(201).json({ success: true, data, requestId: req.requestId });
  }),
);

router.get(
  '/:id',
  requirePermission(PERMISSIONS.PAYMENTS_VIEW),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'payment id');
    const p: any = await PaymentModel.findById(id)
      .populate('customerId', 'name customerCode phone address')
      .populate('recordedBy', 'name username')
      .lean();
    if (!p) throw new NotFoundError('Payment not found.');
    const allocations = await PaymentAllocationModel.find({ paymentId: id })
      .populate('receiptId', 'receiptNumber grandTotalInPaise dueAmountInPaise')
      .lean();

    res.json({
      success: true,
      data: {
        id: String(p._id),
        paymentNumber: p.paymentNumber,
        customerId: p.customerId ? String(p.customerId._id) : null,
        customerName: p.customerId?.name ?? 'Walk-in Customer',
        amountInPaise: p.amountInPaise,
        refundedAmountInPaise: p.refundedAmountInPaise ?? 0,
        paymentMethod: p.paymentMethod,
        transactionReference: p.transactionReference,
        transactionStatus: p.transactionStatus,
        notes: p.notes,
        recordedByName: p.recordedBy?.name ?? '',
        receivedAt: p.receivedAt.toISOString(),
        allocations: allocations.map((a: any) => ({
          receiptId: String(a.receiptId?._id ?? a.receiptId),
          receiptNumber: a.receiptId?.receiptNumber ?? null,
          amountInPaise: a.amountInPaise,
          reversedAt: a.reversedAt ? new Date(a.reversedAt).toISOString() : null,
        })),
        createdAt: p.createdAt.toISOString(),
      },
      requestId: req.requestId,
    });
  }),
);

router.post(
  '/:id/refund',
  requirePermission(PERMISSIONS.PAYMENTS_REFUND),
  validateBody(refundOrReverseSchema),
  asyncHandler(async (req, res) => {
    const data = await paymentsService.refundOrReversePayment({
      paymentId: String(req.params.id),
      mode: 'REFUND',
      reason: req.body.reason,
      amountInPaise: req.body.amountInPaise,
      idempotencyKey: req.body.idempotencyKey,
      userId: req.user!.id,
      username: req.user!.username,
      requestId: req.requestId,
    });
    res.json({ success: true, data, requestId: req.requestId });
  }),
);

router.post(
  '/:id/reverse',
  requirePermission(PERMISSIONS.PAYMENTS_REVERSE),
  validateBody(refundOrReverseSchema),
  asyncHandler(async (req, res) => {
    const data = await paymentsService.refundOrReversePayment({
      paymentId: String(req.params.id),
      mode: 'REVERSAL',
      reason: req.body.reason,
      idempotencyKey: req.body.idempotencyKey,
      userId: req.user!.id,
      username: req.user!.username,
      requestId: req.requestId,
    });
    res.json({ success: true, data, requestId: req.requestId });
  }),
);

router.get(
  '/:id/pdf',
  requirePermission(PERMISSIONS.PAYMENTS_VIEW),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'payment id');
    const p: any = await PaymentModel.findById(id)
      .populate('customerId', 'name address phone')
      .populate('recordedBy', 'name')
      .lean();
    if (!p) throw new NotFoundError('Payment not found.');
    const allocations = await PaymentAllocationModel.find({ paymentId: id, reversedAt: null }).lean();
    const receiptIds = allocations.map((a) => a.receiptId);
    const receipts = await ReceiptModel.find({ _id: { $in: receiptIds } })
      .select('receiptNumber')
      .lean();
    const rnMap = new Map(receipts.map((r) => [String(r._id), r.receiptNumber ?? '']));
    const settings = await getOrCreateShopSettings();

    const pdf = await renderPaymentReceiptPdf({
      shopName: settings.shopName,
      shopAddress: settings.address,
      shopPhone: settings.phone,
      paymentNumber: p.paymentNumber,
      receivedAt: p.receivedAt,
      timeZone: settings.timezone,
      customerName: p.customerId?.name ?? 'Walk-in Customer',
      customerPhone: p.customerId?.phone ?? '',
      paymentMethod: p.paymentMethod,
      transactionReference: p.transactionReference,
      amountInPaise: p.amountInPaise,
      recordedByName: p.recordedBy?.name ?? '',
      allocations: allocations.map((a) => ({
        receiptNumber: rnMap.get(String(a.receiptId)) ?? '-',
        amountInPaise: a.amountInPaise,
      })),
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${p.paymentNumber}.pdf"`);
    res.send(pdf);
  }),
);

export const paymentsRouter = router;
