import { Router } from 'express';
import {
  daysBetween,
  PAYMENT_STATUS,
  PERMISSIONS,
  RECEIPT_STATUS,
} from '@shree-ram/shared';
import { PaymentModel, ReceiptModel } from '../../database/models/index.js';
import { asyncHandler, authenticate, requirePermission } from '../../middleware/index.js';
import { buildPaginationMeta, escapeRegex, parsePagination } from '../../utils/http.js';

const router = Router();
router.use(authenticate, requirePermission(PERMISSIONS.DUES_VIEW));

router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const now = new Date();
    const [agg, customerSet] = await Promise.all([
      ReceiptModel.aggregate([
        { $match: { receiptStatus: RECEIPT_STATUS.FINALIZED, dueAmountInPaise: { $gt: 0 } } },
        {
          $group: {
            _id: null,
            totalOutstandingInPaise: { $sum: '$dueAmountInPaise' },
            unpaidReceiptsCount: {
              $sum: { $cond: [{ $eq: ['$paymentStatus', PAYMENT_STATUS.UNPAID] }, 1, 0] },
            },
            partiallyPaidReceiptsCount: {
              $sum: { $cond: [{ $eq: ['$paymentStatus', PAYMENT_STATUS.PARTIALLY_PAID] }, 1, 0] },
            },
            overdueReceiptsCount: {
              $sum: {
                $cond: [
                  { $and: [{ $ne: ['$dueDate', null] }, { $lt: ['$dueDate', now] }] },
                  1,
                  0,
                ],
              },
            },
            overdueAmountInPaise: {
              $sum: {
                $cond: [
                  { $and: [{ $ne: ['$dueDate', null] }, { $lt: ['$dueDate', now] }] },
                  '$dueAmountInPaise',
                  0,
                ],
              },
            },
          },
        },
      ]),
      ReceiptModel.distinct('customerId', {
        receiptStatus: RECEIPT_STATUS.FINALIZED,
        dueAmountInPaise: { $gt: 0 },
        customerId: { $ne: null },
      }),
    ]);

    res.json({
      success: true,
      data: {
        totalOutstandingInPaise: agg[0]?.totalOutstandingInPaise ?? 0,
        customersWithDuesCount: customerSet.length,
        unpaidReceiptsCount: agg[0]?.unpaidReceiptsCount ?? 0,
        partiallyPaidReceiptsCount: agg[0]?.partiallyPaidReceiptsCount ?? 0,
        overdueReceiptsCount: agg[0]?.overdueReceiptsCount ?? 0,
        overdueAmountInPaise: agg[0]?.overdueAmountInPaise ?? 0,
      },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/aging',
  asyncHandler(async (req, res) => {
    const now = new Date();
    const receipts = await ReceiptModel.find({
      receiptStatus: RECEIPT_STATUS.FINALIZED,
      dueAmountInPaise: { $gt: 0 },
    })
      .select('dueAmountInPaise finalizedAt createdAt dueDate')
      .lean();

    const buckets = [
      { key: '0-7', label: '0–7 days', amountInPaise: 0, count: 0 },
      { key: '8-15', label: '8–15 days', amountInPaise: 0, count: 0 },
      { key: '16-30', label: '16–30 days', amountInPaise: 0, count: 0 },
      { key: '31-60', label: '31–60 days', amountInPaise: 0, count: 0 },
      { key: '60+', label: 'More than 60 days', amountInPaise: 0, count: 0 },
    ];

    for (const r of receipts) {
      const refDate = r.finalizedAt ?? r.createdAt;
      const age = daysBetween(new Date(refDate), now);
      const idx = age <= 7 ? 0 : age <= 15 ? 1 : age <= 30 ? 2 : age <= 60 ? 3 : 4;
      buckets[idx].amountInPaise += r.dueAmountInPaise;
      buckets[idx].count += 1;
    }

    res.json({ success: true, data: buckets, requestId: req.requestId });
  }),
);

router.get(
  '/customers',
  asyncHandler(async (req, res) => {
    const rows = await ReceiptModel.aggregate([
      {
        $match: {
          receiptStatus: RECEIPT_STATUS.FINALIZED,
          dueAmountInPaise: { $gt: 0 },
        },
      },
      {
        $group: {
          _id: '$customerId',
          customerName: { $first: '$customerSnapshot.name' },
          customerPhone: { $first: '$customerSnapshot.phone' },
          totalDueInPaise: { $sum: '$dueAmountInPaise' },
          totalBilledInPaise: { $sum: '$grandTotalInPaise' },
          receiptCount: { $sum: 1 },
          oldestReceiptDate: { $min: '$finalizedAt' },
          earliestDueDate: { $min: '$dueDate' },
        },
      },
      { $sort: { totalDueInPaise: -1 } },
      { $limit: 200 },
    ]);

    const customerIds = rows.map((r) => r._id).filter(Boolean);
    const lastPayments = await PaymentModel.aggregate([
      { $match: { customerId: { $in: customerIds } } },
      { $group: { _id: '$customerId', lastPaymentAt: { $max: '$receivedAt' } } },
    ]);
    const payMap = new Map(
      lastPayments.map((p) => [String(p._id), p.lastPaymentAt ? new Date(p.lastPaymentAt).toISOString() : null]),
    );

    const now = new Date();
    res.json({
      success: true,
      data: rows.map((r) => ({
        customerId: r._id ? String(r._id) : null,
        customerName: r.customerName,
        customerPhone: r.customerPhone ?? '',
        totalDueInPaise: r.totalDueInPaise,
        totalBilledInPaise: r.totalBilledInPaise,
        receiptCount: r.receiptCount,
        oldestOutstandingDays: r.oldestReceiptDate ? daysBetween(new Date(r.oldestReceiptDate), now) : 0,
        lastPaymentAt: r._id ? payMap.get(String(r._id)) ?? null : null,
        isOverdue: Boolean(r.earliestDueDate && new Date(r.earliestDueDate) < now),
      })),
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = {
      receiptStatus: RECEIPT_STATUS.FINALIZED,
      dueAmountInPaise: { $gt: 0 },
    };
    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const rx = new RegExp(escapeRegex(req.query.search.trim()), 'i');
      filter.$or = [
        { receiptNumber: rx },
        { 'customerSnapshot.name': rx },
        { 'customerSnapshot.phone': rx },
      ];
    }
    if (req.query.overdueOnly === 'true') {
      filter.dueDate = { $ne: null, $lt: new Date() };
    }

    const [receipts, total] = await Promise.all([
      ReceiptModel.find(filter)
        .sort({ finalizedAt: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ReceiptModel.countDocuments(filter),
    ]);

    const now = new Date();
    res.json({
      success: true,
      data: receipts.map((r) => ({
        id: String(r._id),
        receiptNumber: r.receiptNumber,
        customerId: r.customerId ? String(r.customerId) : null,
        customerName: r.customerSnapshot.name,
        customerPhone: r.customerSnapshot.phone,
        grandTotalInPaise: r.grandTotalInPaise,
        paidAmountInPaise: r.paidAmountInPaise,
        dueAmountInPaise: r.dueAmountInPaise,
        paymentStatus: r.paymentStatus,
        finalizedAt: r.finalizedAt?.toISOString() ?? null,
        dueDate: r.dueDate?.toISOString() ?? null,
        outstandingDays: daysBetween(new Date(r.finalizedAt ?? r.createdAt), now),
        isOverdue: Boolean(r.dueDate && new Date(r.dueDate) < now),
      })),
      meta: buildPaginationMeta(page, limit, total),
      requestId: req.requestId,
    });
  }),
);

export const duesRouter = router;
