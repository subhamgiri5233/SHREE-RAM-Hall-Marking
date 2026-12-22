import { Router } from 'express';
import {
  ADJUSTMENT_TYPES,
  type DashboardPeriodPreset,
  DASHBOARD_PERIOD_PRESETS,
  daysBetween,
  formatINR,
  PAYMENT_TRANSACTION_STATUS,
  PERMISSIONS,
  RECEIPT_STATUS,
  resolvePeriodRange,
} from '@shree-ram/shared';
import {
  FinancialAdjustmentModel,
  PaymentModel,
  ReceiptModel,
} from '../../database/models/index.js';
import { asyncHandler, authenticate, requirePermission } from '../../middleware/index.js';
import { buildCsvDocument } from '../../utils/http.js';
import { getOrCreateShopSettings } from '../settings/settings.routes.js';

const router = Router();
router.use(authenticate, requirePermission(PERMISSIONS.REPORTS_VIEW));

function getDateFilter(query: Record<string, unknown>, timeZone: string, fyStartMonth: number) {
  const rawPreset = String(query.period ?? 'THIS_MONTH').toUpperCase();
  const preset = (
    DASHBOARD_PERIOD_PRESETS.includes(rawPreset as DashboardPeriodPreset)
      ? rawPreset
      : 'THIS_MONTH'
  ) as DashboardPeriodPreset;
  return resolvePeriodRange(preset, {
    customStart: typeof query.startDate === 'string' ? query.startDate : undefined,
    customEnd: typeof query.endDate === 'string' ? query.endDate : undefined,
    timeZone,
    fyStartMonth,
  });
}

router.get(
  '/sales',
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const range = getDateFilter(
      req.query as Record<string, unknown>,
      settings.timezone,
      settings.financialYearStartMonth,
    );
    const match: Record<string, unknown> = { receiptStatus: RECEIPT_STATUS.FINALIZED };
    if (range.startDate || range.endDate) {
      match.finalizedAt = {
        ...(range.startDate ? { $gte: range.startDate } : {}),
        ...(range.endDate ? { $lte: range.endDate } : {}),
      };
    }

    const receipts = await ReceiptModel.find(match).sort({ finalizedAt: -1 }).limit(500).lean();
    const summary = receipts.reduce(
      (acc, r) => ({
        count: acc.count + 1,
        subtotalInPaise: acc.subtotalInPaise + r.subtotalInPaise,
        discountInPaise: acc.discountInPaise + r.discountInPaise,
        taxInPaise: acc.taxInPaise + r.taxInPaise,
        grandTotalInPaise: acc.grandTotalInPaise + r.grandTotalInPaise,
        paidInPaise: acc.paidInPaise + r.paidAmountInPaise,
        dueInPaise: acc.dueInPaise + r.dueAmountInPaise,
      }),
      {
        count: 0,
        subtotalInPaise: 0,
        discountInPaise: 0,
        taxInPaise: 0,
        grandTotalInPaise: 0,
        paidInPaise: 0,
        dueInPaise: 0,
      },
    );

    res.json({
      success: true,
      data: {
        label: range.label,
        disclaimer: 'Sales figures represent billed revenue, not profit. Profit requires cost/expense accounting.',
        summary,
        rows: receipts.map((r) => ({
          id: String(r._id),
          receiptNumber: r.receiptNumber,
          date: r.finalizedAt?.toISOString() ?? r.createdAt.toISOString(),
          customerName: r.customerSnapshot.name,
          salespersonName: r.salespersonSnapshot.name,
          subtotalInPaise: r.subtotalInPaise,
          discountInPaise: r.discountInPaise,
          taxInPaise: r.taxInPaise,
          grandTotalInPaise: r.grandTotalInPaise,
          paidAmountInPaise: r.paidAmountInPaise,
          dueAmountInPaise: r.dueAmountInPaise,
          paymentStatus: r.paymentStatus,
        })),
      },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/collections',
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const range = getDateFilter(
      req.query as Record<string, unknown>,
      settings.timezone,
      settings.financialYearStartMonth,
    );
    const match: Record<string, unknown> = {};
    if (range.startDate || range.endDate) {
      match.receivedAt = {
        ...(range.startDate ? { $gte: range.startDate } : {}),
        ...(range.endDate ? { $lte: range.endDate } : {}),
      };
    }

    const payments = await PaymentModel.find(match)
      .sort({ receivedAt: -1 })
      .limit(500)
      .populate('customerId', 'name')
      .populate('recordedBy', 'name')
      .lean();

    const byMethod = new Map<string, number>();
    let totalCollected = 0;
    let totalRefunded = 0;
    for (const p of payments) {
      totalRefunded += p.refundedAmountInPaise ?? 0;
      if (p.transactionStatus === PAYMENT_TRANSACTION_STATUS.SUCCESS) {
        const net = p.amountInPaise - (p.refundedAmountInPaise ?? 0);
        totalCollected += net;
        byMethod.set(p.paymentMethod, (byMethod.get(p.paymentMethod) ?? 0) + net);
      }
    }

    res.json({
      success: true,
      data: {
        label: range.label,
        summary: {
          count: payments.length,
          netCollectedInPaise: totalCollected,
          totalRefundedInPaise: totalRefunded,
        },
        byMethod: [...byMethod.entries()].map(([method, amountInPaise]) => ({ method, amountInPaise })),
        rows: payments.map((p: any) => ({
          id: String(p._id),
          paymentNumber: p.paymentNumber,
          date: p.receivedAt.toISOString(),
          customerName: p.customerId?.name ?? 'Walk-in Customer',
          paymentMethod: p.paymentMethod,
          transactionReference: p.transactionReference,
          amountInPaise: p.amountInPaise,
          refundedAmountInPaise: p.refundedAmountInPaise ?? 0,
          status: p.transactionStatus,
          recordedByName: p.recordedBy?.name ?? '',
        })),
      },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/categories',
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const range = getDateFilter(
      req.query as Record<string, unknown>,
      settings.timezone,
      settings.financialYearStartMonth,
    );
    const match: Record<string, unknown> = { receiptStatus: RECEIPT_STATUS.FINALIZED };
    if (range.startDate || range.endDate) {
      match.finalizedAt = {
        ...(range.startDate ? { $gte: range.startDate } : {}),
        ...(range.endDate ? { $lte: range.endDate } : {}),
      };
    }

    const rows = await ReceiptModel.aggregate([
      { $match: match },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.categoryId',
          categoryName: { $first: '$items.categoryNameSnapshot' },
          lineItemsCount: { $sum: 1 },
          receiptIds: { $addToSet: '$_id' },
          salesInPaise: { $sum: '$items.lineTotalInPaise' },
          discountInPaise: { $sum: '$items.discountInPaise' },
          taxInPaise: { $sum: '$items.taxInPaise' },
        },
      },
      {
        $project: {
          categoryName: 1,
          lineItemsCount: 1,
          receiptCount: { $size: '$receiptIds' },
          salesInPaise: 1,
          discountInPaise: 1,
          taxInPaise: 1,
        },
      },
      { $sort: { salesInPaise: -1 } },
    ]);

    res.json({
      success: true,
      data: {
        label: range.label,
        allocationNote:
          'Payments are recorded at receipt level. Category-level collections are not estimated to avoid inaccurate accounting figures.',
        rows: rows.map((r) => ({ ...r, id: String(r._id) })),
      },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/services',
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const range = getDateFilter(
      req.query as Record<string, unknown>,
      settings.timezone,
      settings.financialYearStartMonth,
    );
    const match: Record<string, unknown> = { receiptStatus: RECEIPT_STATUS.FINALIZED };
    if (range.startDate || range.endDate) {
      match.finalizedAt = {
        ...(range.startDate ? { $gte: range.startDate } : {}),
        ...(range.endDate ? { $lte: range.endDate } : {}),
      };
    }

    const rows = await ReceiptModel.aggregate([
      { $match: match },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.serviceId',
          serviceName: { $first: '$items.serviceNameSnapshot' },
          serviceCode: { $first: '$items.serviceCodeSnapshot' },
          categoryName: { $first: '$items.categoryNameSnapshot' },
          billingUnit: { $first: '$items.billingUnitSnapshot' },
          lineItemsCount: { $sum: 1 },
          salesInPaise: { $sum: '$items.lineTotalInPaise' },
        },
      },
      { $sort: { salesInPaise: -1 } },
    ]);
    res.json({
      success: true,
      data: { label: range.label, rows: rows.map((r) => ({ ...r, id: String(r._id) })) },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/customers',
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const range = getDateFilter(
      req.query as Record<string, unknown>,
      settings.timezone,
      settings.financialYearStartMonth,
    );
    const match: Record<string, unknown> = { receiptStatus: RECEIPT_STATUS.FINALIZED };
    if (range.startDate || range.endDate) {
      match.finalizedAt = {
        ...(range.startDate ? { $gte: range.startDate } : {}),
        ...(range.endDate ? { $lte: range.endDate } : {}),
      };
    }
    const rows = await ReceiptModel.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$customerId',
          customerName: { $first: '$customerSnapshot.name' },
          customerPhone: { $first: '$customerSnapshot.phone' },
          receiptCount: { $sum: 1 },
          salesInPaise: { $sum: '$grandTotalInPaise' },
          collectedInPaise: { $sum: '$paidAmountInPaise' },
          dueInPaise: { $sum: '$dueAmountInPaise' },
        },
      },
      { $sort: { salesInPaise: -1 } },
    ]);
    res.json({
      success: true,
      data: { label: range.label, rows },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/employees',
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const range = getDateFilter(
      req.query as Record<string, unknown>,
      settings.timezone,
      settings.financialYearStartMonth,
    );
    const match: Record<string, unknown> = { receiptStatus: RECEIPT_STATUS.FINALIZED };
    if (range.startDate || range.endDate) {
      match.finalizedAt = {
        ...(range.startDate ? { $gte: range.startDate } : {}),
        ...(range.endDate ? { $lte: range.endDate } : {}),
      };
    }
    const rows = await ReceiptModel.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$salespersonSnapshot.id',
          employeeName: { $first: '$salespersonSnapshot.name' },
          receiptCount: { $sum: 1 },
          salesInPaise: { $sum: '$grandTotalInPaise' },
          collectedInPaise: { $sum: '$paidAmountInPaise' },
          dueInPaise: { $sum: '$dueAmountInPaise' },
          discountGivenInPaise: { $sum: '$discountInPaise' },
        },
      },
      { $sort: { salesInPaise: -1 } },
    ]);
    res.json({ success: true, data: { label: range.label, rows }, requestId: req.requestId });
  }),
);

router.get(
  '/dues',
  asyncHandler(async (req, res) => {
    const now = new Date();
    const receipts = await ReceiptModel.find({
      receiptStatus: RECEIPT_STATUS.FINALIZED,
      dueAmountInPaise: { $gt: 0 },
    })
      .sort({ finalizedAt: 1 })
      .lean();
    res.json({
      success: true,
      data: {
        rows: receipts.map((r) => ({
          id: String(r._id),
          receiptNumber: r.receiptNumber,
          customerName: r.customerSnapshot.name,
          customerPhone: r.customerSnapshot.phone,
          grandTotalInPaise: r.grandTotalInPaise,
          paidAmountInPaise: r.paidAmountInPaise,
          dueAmountInPaise: r.dueAmountInPaise,
          outstandingDays: daysBetween(new Date(r.finalizedAt ?? r.createdAt), now),
          dueDate: r.dueDate?.toISOString() ?? null,
          isOverdue: Boolean(r.dueDate && r.dueDate < now),
        })),
      },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/voids-and-refunds',
  asyncHandler(async (req, res) => {
    const [voids, refunds] = await Promise.all([
      ReceiptModel.find({ receiptStatus: RECEIPT_STATUS.VOID })
        .sort({ voidedAt: -1 })
        .limit(200)
        .select('receiptNumber customerSnapshot grandTotalInPaise voidedAt voidReason')
        .lean(),
      FinancialAdjustmentModel.find({
        adjustmentType: { $in: [ADJUSTMENT_TYPES.REFUND, ADJUSTMENT_TYPES.REVERSAL] },
      })
        .sort({ createdAt: -1 })
        .limit(200)
        .populate('authorizedBy', 'name')
        .lean(),
    ]);
    res.json({
      success: true,
      data: { voids, refunds },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/export',
  requirePermission(PERMISSIONS.REPORTS_EXPORT),
  asyncHandler(async (req, res) => {
    const type = String(req.query.type ?? 'sales');
    const settings = await getOrCreateShopSettings();
    const range = getDateFilter(
      req.query as Record<string, unknown>,
      settings.timezone,
      settings.financialYearStartMonth,
    );
    const dateFilter =
      range.startDate || range.endDate
        ? {
            ...(range.startDate ? { $gte: range.startDate } : {}),
            ...(range.endDate ? { $lte: range.endDate } : {}),
          }
        : undefined;

    let csv = '';
    if (type === 'collections') {
      const match: Record<string, unknown> = dateFilter ? { receivedAt: dateFilter } : {};
      const rows = await PaymentModel.find(match)
        .sort({ receivedAt: -1 })
        .populate('customerId', 'name')
        .lean();
      csv = buildCsvDocument(
        ['Payment #', 'Date', 'Customer', 'Method', 'Reference', 'Amount (INR)', 'Refunded (INR)', 'Status'],
        rows.map((p: any) => [
          p.paymentNumber,
          p.receivedAt.toISOString(),
          p.customerId?.name ?? 'Walk-in',
          p.paymentMethod,
          p.transactionReference,
          formatINR(p.amountInPaise, { symbol: false }),
          formatINR(p.refundedAmountInPaise ?? 0, { symbol: false }),
          p.transactionStatus,
        ]),
      );
    } else if (type === 'dues') {
      const rows = await ReceiptModel.find({
        receiptStatus: RECEIPT_STATUS.FINALIZED,
        dueAmountInPaise: { $gt: 0 },
      })
        .sort({ finalizedAt: 1 })
        .lean();
      csv = buildCsvDocument(
        ['Receipt #', 'Customer', 'Phone', 'Grand Total (INR)', 'Paid (INR)', 'Due (INR)', 'Outstanding Days'],
        rows.map((r) => [
          r.receiptNumber ?? '',
          r.customerSnapshot.name,
          r.customerSnapshot.phone,
          formatINR(r.grandTotalInPaise, { symbol: false }),
          formatINR(r.paidAmountInPaise, { symbol: false }),
          formatINR(r.dueAmountInPaise, { symbol: false }),
          daysBetween(new Date(r.finalizedAt ?? r.createdAt)),
        ]),
      );
    } else {
      const match: Record<string, unknown> = {
        receiptStatus: RECEIPT_STATUS.FINALIZED,
        ...(dateFilter ? { finalizedAt: dateFilter } : {}),
      };
      const rows = await ReceiptModel.find(match).sort({ finalizedAt: -1 }).lean();
      csv = buildCsvDocument(
        ['Receipt #', 'Date', 'Customer', 'Salesperson', 'Subtotal (INR)', 'Discount (INR)', 'Tax (INR)', 'Grand Total (INR)', 'Paid (INR)', 'Due (INR)', 'Status'],
        rows.map((r) => [
          r.receiptNumber ?? '',
          (r.finalizedAt ?? r.createdAt).toISOString(),
          r.customerSnapshot.name,
          r.salespersonSnapshot.name,
          formatINR(r.subtotalInPaise, { symbol: false }),
          formatINR(r.discountInPaise, { symbol: false }),
          formatINR(r.taxInPaise, { symbol: false }),
          formatINR(r.grandTotalInPaise, { symbol: false }),
          formatINR(r.paidAmountInPaise, { symbol: false }),
          formatINR(r.dueAmountInPaise, { symbol: false }),
          r.paymentStatus,
        ]),
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="srhm-report-${type}.csv"`);
    res.send(csv);
  }),
);

export const reportsRouter = router;
