import { Router } from 'express';
import {
  calculateCollectionPercentage,
  type DashboardPeriodPreset,
  DASHBOARD_PERIOD_PRESETS,
  PAYMENT_STATUS,
  PAYMENT_TRANSACTION_STATUS,
  PERMISSIONS,
  RECEIPT_STATUS,
  resolvePeriodRange,
} from '@shree-ram/shared';
import {
  CategoryModel,
  CustomerModel,
  PaymentAllocationModel,
  PaymentModel,
  ReceiptModel,
} from '../../database/models/index.js';
import { asyncHandler, authenticate, requirePermission } from '../../middleware/index.js';
import { getOrCreateShopSettings } from '../settings/settings.routes.js';
import { toObjectId } from '../../utils/http.js';

const router = Router();
router.use(authenticate, requirePermission(PERMISSIONS.DASHBOARD_VIEW));

function parseDashboardFilters(reqQuery: Record<string, unknown>, timeZone: string, fyStartMonth: number) {
  const rawPreset = String(reqQuery.period ?? 'THIS_MONTH').toUpperCase();
  const preset = (
    DASHBOARD_PERIOD_PRESETS.includes(rawPreset as DashboardPeriodPreset)
      ? rawPreset
      : 'THIS_MONTH'
  ) as DashboardPeriodPreset;

  const range = resolvePeriodRange(preset, {
    customStart: typeof reqQuery.startDate === 'string' ? reqQuery.startDate : undefined,
    customEnd: typeof reqQuery.endDate === 'string' ? reqQuery.endDate : undefined,
    timeZone,
    fyStartMonth,
  });

  const receiptMatch: Record<string, unknown> = { receiptStatus: RECEIPT_STATUS.FINALIZED };
  const dateFilter: Record<string, Date> = {};
  if (range.startDate) dateFilter.$gte = range.startDate;
  if (range.endDate) dateFilter.$lte = range.endDate;
  if (Object.keys(dateFilter).length > 0) receiptMatch.finalizedAt = dateFilter;

  if (typeof reqQuery.categoryId === 'string' && reqQuery.categoryId.trim()) {
    receiptMatch['items.categoryId'] = toObjectId(reqQuery.categoryId.trim());
  }
  if (typeof reqQuery.serviceId === 'string' && reqQuery.serviceId.trim()) {
    receiptMatch['items.serviceId'] = toObjectId(reqQuery.serviceId.trim());
  }
  if (typeof reqQuery.customerId === 'string' && reqQuery.customerId.trim()) {
    receiptMatch.customerId = toObjectId(reqQuery.customerId.trim());
  }
  if (typeof reqQuery.employeeId === 'string' && reqQuery.employeeId.trim()) {
    receiptMatch.createdBy = toObjectId(reqQuery.employeeId.trim());
  }

  const paymentMatch: Record<string, unknown> = {
    transactionStatus: PAYMENT_TRANSACTION_STATUS.SUCCESS,
  };
  if (Object.keys(dateFilter).length > 0) paymentMatch.receivedAt = dateFilter;
  if (typeof reqQuery.paymentMethod === 'string' && reqQuery.paymentMethod.trim()) {
    paymentMatch.paymentMethod = reqQuery.paymentMethod.trim().toUpperCase();
  }
  if (typeof reqQuery.customerId === 'string' && reqQuery.customerId.trim()) {
    paymentMatch.customerId = toObjectId(reqQuery.customerId.trim());
  }
  if (typeof reqQuery.employeeId === 'string' && reqQuery.employeeId.trim()) {
    paymentMatch.recordedBy = toObjectId(reqQuery.employeeId.trim());
  }

  return { preset, range, receiptMatch, paymentMatch };
}

router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const { preset, range, receiptMatch, paymentMatch } = parseDashboardFilters(
      req.query as Record<string, unknown>,
      settings.timezone,
      settings.financialYearStartMonth,
    );
    const todayRange = resolvePeriodRange('TODAY', {
      timeZone: settings.timezone,
      fyStartMonth: settings.financialYearStartMonth,
    });

    const [
      cohortAgg,
      paymentPeriodAgg,
      allTimeDuesAgg,
      todaySalesAgg,
      todayPaymentAgg,
      totalCustomers,
      asOfDuesAgg,
    ] = await Promise.all([
      ReceiptModel.aggregate([
        { $match: receiptMatch },
        {
          $group: {
            _id: null,
            totalSales: { $sum: '$grandTotalInPaise' },
            cohortCollected: {
              $sum: { $add: ['$paidAmountInPaise', '$creditAdjustmentInPaise'] },
            },
            cohortOutstanding: { $sum: '$dueAmountInPaise' },
            totalReceipts: { $sum: 1 },
            paidCount: {
              $sum: { $cond: [{ $eq: ['$paymentStatus', PAYMENT_STATUS.PAID] }, 1, 0] },
            },
            partialCount: {
              $sum: { $cond: [{ $eq: ['$paymentStatus', PAYMENT_STATUS.PARTIALLY_PAID] }, 1, 0] },
            },
            unpaidCount: {
              $sum: { $cond: [{ $eq: ['$paymentStatus', PAYMENT_STATUS.UNPAID] }, 1, 0] },
            },
          },
        },
      ]),
      PaymentModel.aggregate([
        { $match: paymentMatch },
        {
          $group: {
            _id: null,
            totalReceived: {
              $sum: { $subtract: ['$amountInPaise', '$refundedAmountInPaise'] },
            },
          },
        },
      ]),
      ReceiptModel.aggregate([
        { $match: { receiptStatus: RECEIPT_STATUS.FINALIZED, dueAmountInPaise: { $gt: 0 } } },
        { $group: { _id: null, allTimeDue: { $sum: '$dueAmountInPaise' } } },
      ]),
      ReceiptModel.aggregate([
        {
          $match: {
            receiptStatus: RECEIPT_STATUS.FINALIZED,
            finalizedAt: { $gte: todayRange.startDate, $lte: todayRange.endDate },
          },
        },
        {
          $group: {
            _id: null,
            sales: { $sum: '$grandTotalInPaise' },
            newDue: { $sum: '$dueAmountInPaise' },
          },
        },
      ]),
      PaymentModel.aggregate([
        {
          $match: {
            transactionStatus: PAYMENT_TRANSACTION_STATUS.SUCCESS,
            receivedAt: { $gte: todayRange.startDate, $lte: todayRange.endDate },
          },
        },
        {
          $group: {
            _id: null,
            received: { $sum: { $subtract: ['$amountInPaise', '$refundedAmountInPaise'] } },
          },
        },
      ]),
      CustomerModel.countDocuments({ isActive: true }),
      // Cohort outstanding as of selected end date (all non-voided receipts up to endDate)
      ReceiptModel.aggregate([
        {
          $match: {
            receiptStatus: RECEIPT_STATUS.FINALIZED,
            ...(range.endDate ? { finalizedAt: { $lte: range.endDate } } : {}),
            dueAmountInPaise: { $gt: 0 },
          },
        },
        { $group: { _id: null, outstanding: { $sum: '$dueAmountInPaise' } } },
      ]),
    ]);

    const cohort = cohortAgg[0] ?? {
      totalSales: 0,
      cohortCollected: 0,
      cohortOutstanding: 0,
      totalReceipts: 0,
      paidCount: 0,
      partialCount: 0,
      unpaidCount: 0,
    };

    // Guard unused import
    void PaymentAllocationModel;

    res.json({
      success: true,
      data: {
        period: {
          preset,
          label: range.label,
          startDate: range.startDate?.toISOString() ?? null,
          endDate: range.endDate?.toISOString() ?? null,
          timeZone: settings.timezone,
        },
        totalSalesInPaise: cohort.totalSales,
        totalReceivedInPaise: paymentPeriodAgg[0]?.totalReceived ?? 0,
        cohortCollectedInPaise: cohort.cohortCollected,
        cohortOutstandingInPaise: cohort.cohortOutstanding,
        totalOutstandingDuesInPaise: asOfDuesAgg[0]?.outstanding ?? 0,
        allTimeOutstandingDuesInPaise: allTimeDuesAgg[0]?.allTimeDue ?? 0,
        totalReceipts: cohort.totalReceipts,
        totalCustomers,
        todaySalesInPaise: todaySalesAgg[0]?.sales ?? 0,
        todayReceivedInPaise: todayPaymentAgg[0]?.received ?? 0,
        todayNewOutstandingInPaise: todaySalesAgg[0]?.newDue ?? 0,
        paidReceiptsCount: cohort.paidCount,
        partiallyPaidReceiptsCount: cohort.partialCount,
        unpaidReceiptsCount: cohort.unpaidCount,
        collectionPercentage: calculateCollectionPercentage(
          cohort.cohortCollected,
          cohort.totalSales,
        ),
      },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/sales-trend',
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const granularity = req.query.granularity === 'monthly' ? 'monthly' : 'daily';
    const format = granularity === 'monthly' ? '%Y-%m' : '%Y-%m-%d';
    const { receiptMatch, paymentMatch } = parseDashboardFilters(
      req.query as Record<string, unknown>,
      settings.timezone,
      settings.financialYearStartMonth,
    );

    const [sales, collections] = await Promise.all([
      ReceiptModel.aggregate([
        { $match: receiptMatch },
        {
          $group: {
            _id: {
              $dateToString: {
                format,
                date: '$finalizedAt',
                timezone: settings.timezone,
              },
            },
            salesInPaise: { $sum: '$grandTotalInPaise' },
            dueInPaise: { $sum: '$dueAmountInPaise' },
            receiptsCount: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      PaymentModel.aggregate([
        { $match: paymentMatch },
        {
          $group: {
            _id: {
              $dateToString: {
                format,
                date: '$receivedAt',
                timezone: settings.timezone,
              },
            },
            receivedInPaise: {
              $sum: { $subtract: ['$amountInPaise', '$refundedAmountInPaise'] },
            },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    const merged = new Map<
      string,
      { label: string; salesInPaise: number; receivedInPaise: number; dueInPaise: number; receiptsCount: number }
    >();
    for (const s of sales) {
      merged.set(s._id, {
        label: s._id,
        salesInPaise: s.salesInPaise,
        receivedInPaise: 0,
        dueInPaise: s.dueInPaise,
        receiptsCount: s.receiptsCount,
      });
    }
    for (const c of collections) {
      const existing = merged.get(c._id) ?? {
        label: c._id,
        salesInPaise: 0,
        receivedInPaise: 0,
        dueInPaise: 0,
        receiptsCount: 0,
      };
      existing.receivedInPaise = c.receivedInPaise;
      merged.set(c._id, existing);
    }

    const series = [...merged.values()].sort((a, b) => a.label.localeCompare(b.label));
    res.json({ success: true, data: series, requestId: req.requestId });
  }),
);

router.get(
  '/collection-trend',
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const { paymentMatch } = parseDashboardFilters(
      req.query as Record<string, unknown>,
      settings.timezone,
      settings.financialYearStartMonth,
    );
    const data = await PaymentModel.aggregate([
      { $match: paymentMatch },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$receivedAt', timezone: settings.timezone },
          },
          amountInPaise: { $sum: { $subtract: ['$amountInPaise', '$refundedAmountInPaise'] } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);
    res.json({
      success: true,
      data: data.map((d) => ({ label: d._id, amountInPaise: d.amountInPaise, count: d.count })),
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/category-sales',
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const { receiptMatch } = parseDashboardFilters(
      req.query as Record<string, unknown>,
      settings.timezone,
      settings.financialYearStartMonth,
    );
    const [categories, services] = await Promise.all([
      ReceiptModel.aggregate([
        { $match: receiptMatch },
        { $unwind: '$items' },
        {
          $group: {
            _id: '$items.categoryId',
            name: { $first: '$items.categoryNameSnapshot' },
            salesInPaise: { $sum: '$items.lineTotalInPaise' },
            lineItemsCount: { $sum: 1 },
            receiptIds: { $addToSet: '$_id' },
          },
        },
        {
          $project: {
            name: 1,
            salesInPaise: 1,
            lineItemsCount: 1,
            receiptCount: { $size: '$receiptIds' },
          },
        },
        { $sort: { salesInPaise: -1 } },
      ]),
      ReceiptModel.aggregate([
        { $match: receiptMatch },
        { $unwind: '$items' },
        {
          $group: {
            _id: '$items.serviceId',
            name: { $first: '$items.serviceNameSnapshot' },
            code: { $first: '$items.serviceCodeSnapshot' },
            categoryName: { $first: '$items.categoryNameSnapshot' },
            salesInPaise: { $sum: '$items.lineTotalInPaise' },
            lineItemsCount: { $sum: 1 },
          },
        },
        { $sort: { salesInPaise: -1 } },
        { $limit: 12 },
      ]),
    ]);

    res.json({
      success: true,
      data: {
        categories: categories.map((c) => ({ ...c, id: String(c._id) })),
        services: services.map((s) => ({ ...s, id: String(s._id) })),
      },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/payment-overview',
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const { receiptMatch, paymentMatch } = parseDashboardFilters(
      req.query as Record<string, unknown>,
      settings.timezone,
      settings.financialYearStartMonth,
    );

    const [methods, statusBreakdown, employeePerf] = await Promise.all([
      PaymentModel.aggregate([
        { $match: paymentMatch },
        {
          $group: {
            _id: '$paymentMethod',
            amountInPaise: { $sum: { $subtract: ['$amountInPaise', '$refundedAmountInPaise'] } },
            count: { $sum: 1 },
          },
        },
        { $sort: { amountInPaise: -1 } },
      ]),
      ReceiptModel.aggregate([
        { $match: receiptMatch },
        {
          $group: {
            _id: '$paymentStatus',
            count: { $sum: 1 },
            amountInPaise: { $sum: '$grandTotalInPaise' },
          },
        },
      ]),
      ReceiptModel.aggregate([
        { $match: receiptMatch },
        {
          $group: {
            _id: '$salespersonSnapshot.id',
            name: { $first: '$salespersonSnapshot.name' },
            receiptCount: { $sum: 1 },
            salesInPaise: { $sum: '$grandTotalInPaise' },
            dueInPaise: { $sum: '$dueAmountInPaise' },
          },
        },
        { $sort: { salesInPaise: -1 } },
      ]),
    ]);

    res.json({
      success: true,
      data: {
        methods: methods.map((m) => ({ method: m._id, amountInPaise: m.amountInPaise, count: m.count })),
        statusBreakdown: statusBreakdown.map((s) => ({
          status: s._id,
          count: s.count,
          amountInPaise: s.amountInPaise,
        })),
        employeePerformance: employeePerf.map((e) => ({
          employeeId: e._id,
          name: e.name,
          receiptCount: e.receiptCount,
          salesInPaise: e.salesInPaise,
          dueInPaise: e.dueInPaise,
        })),
      },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/outstanding-dues',
  asyncHandler(async (req, res) => {
    const [topDebtors, topCustomersBySales] = await Promise.all([
      ReceiptModel.aggregate([
        { $match: { receiptStatus: RECEIPT_STATUS.FINALIZED, dueAmountInPaise: { $gt: 0 } } },
        {
          $group: {
            _id: '$customerId',
            name: { $first: '$customerSnapshot.name' },
            phone: { $first: '$customerSnapshot.phone' },
            dueInPaise: { $sum: '$dueAmountInPaise' },
            receiptCount: { $sum: 1 },
          },
        },
        { $sort: { dueInPaise: -1 } },
        { $limit: 10 },
      ]),
      ReceiptModel.aggregate([
        { $match: { receiptStatus: RECEIPT_STATUS.FINALIZED } },
        {
          $group: {
            _id: '$customerId',
            name: { $first: '$customerSnapshot.name' },
            salesInPaise: { $sum: '$grandTotalInPaise' },
            receiptCount: { $sum: 1 },
          },
        },
        { $sort: { salesInPaise: -1 } },
        { $limit: 10 },
      ]),
    ]);

    res.json({
      success: true,
      data: {
        topOutstandingCustomers: topDebtors.map((d) => ({
          customerId: d._id ? String(d._id) : null,
          name: d.name,
          phone: d.phone ?? '',
          dueInPaise: d.dueInPaise,
          receiptCount: d.receiptCount,
        })),
        topCustomersBySales: topCustomersBySales.map((c) => ({
          customerId: c._id ? String(c._id) : null,
          name: c.name,
          salesInPaise: c.salesInPaise,
          receiptCount: c.receiptCount,
        })),
      },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/recent-receipts',
  asyncHandler(async (req, res) => {
    const [receipts, payments] = await Promise.all([
      ReceiptModel.find({ receiptStatus: RECEIPT_STATUS.FINALIZED })
        .sort({ finalizedAt: -1 })
        .limit(8)
        .select('receiptNumber customerSnapshot grandTotalInPaise paidAmountInPaise dueAmountInPaise paymentStatus finalizedAt salespersonSnapshot')
        .lean(),
      PaymentModel.find()
        .sort({ receivedAt: -1 })
        .limit(8)
        .populate('customerId', 'name')
        .populate('recordedBy', 'name')
        .lean(),
    ]);

    res.json({
      success: true,
      data: {
        recentReceipts: receipts.map((r) => ({
          id: String(r._id),
          receiptNumber: r.receiptNumber,
          customerName: r.customerSnapshot.name,
          salespersonName: r.salespersonSnapshot.name,
          grandTotalInPaise: r.grandTotalInPaise,
          paidAmountInPaise: r.paidAmountInPaise,
          dueAmountInPaise: r.dueAmountInPaise,
          paymentStatus: r.paymentStatus,
          finalizedAt: r.finalizedAt?.toISOString() ?? null,
        })),
        recentPayments: payments.map((p: any) => ({
          id: String(p._id),
          paymentNumber: p.paymentNumber,
          customerName: p.customerId?.name ?? 'Walk-in Customer',
          paymentMethod: p.paymentMethod,
          amountInPaise: p.amountInPaise,
          transactionStatus: p.transactionStatus,
          recordedByName: p.recordedBy?.name ?? '',
          receivedAt: p.receivedAt.toISOString(),
        })),
      },
      requestId: req.requestId,
    });
  }),
);

// Batched single-request overview replaces 7 parallel browser round-trips on Dashboard load.
router.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const granularity = req.query.granularity === 'daily' ? 'daily' : 'monthly';
    const dateFormat = granularity === 'monthly' ? '%Y-%m' : '%Y-%m-%d';
    const { preset, range, receiptMatch, paymentMatch } = parseDashboardFilters(
      req.query as Record<string, unknown>,
      settings.timezone,
      settings.financialYearStartMonth,
    );
    const todayRange = resolvePeriodRange('TODAY', {
      timeZone: settings.timezone,
      fyStartMonth: settings.financialYearStartMonth,
    });

    const [
      cohortAgg,
      paymentPeriodAgg,
      allTimeDuesAgg,
      todaySalesAgg,
      todayPaymentAgg,
      totalCustomers,
      asOfDuesAgg,
      salesTrendAgg,
      collectionsTrendAgg,
      categorySalesAgg,
      methodsAgg,
      topDuesAgg,
      recentReceiptsDocs,
      activeCategoriesDocs,
    ] = await Promise.all([
      ReceiptModel.aggregate([
        { $match: receiptMatch },
        {
          $group: {
            _id: null,
            totalSales: { $sum: '$grandTotalInPaise' },
            cohortCollected: {
              $sum: { $add: ['$paidAmountInPaise', '$creditAdjustmentInPaise'] },
            },
            cohortOutstanding: { $sum: '$dueAmountInPaise' },
            totalReceipts: { $sum: 1 },
            paidCount: { $sum: { $cond: [{ $eq: ['$paymentStatus', PAYMENT_STATUS.PAID] }, 1, 0] } },
            partialCount: { $sum: { $cond: [{ $eq: ['$paymentStatus', PAYMENT_STATUS.PARTIALLY_PAID] }, 1, 0] } },
            unpaidCount: { $sum: { $cond: [{ $eq: ['$paymentStatus', PAYMENT_STATUS.UNPAID] }, 1, 0] } },
          },
        },
      ]),
      PaymentModel.aggregate([
        { $match: paymentMatch },
        { $group: { _id: null, totalReceived: { $sum: { $subtract: ['$amountInPaise', '$refundedAmountInPaise'] } } } },
      ]),
      ReceiptModel.aggregate([
        { $match: { receiptStatus: RECEIPT_STATUS.FINALIZED, dueAmountInPaise: { $gt: 0 } } },
        { $group: { _id: null, allTimeDue: { $sum: '$dueAmountInPaise' } } },
      ]),
      ReceiptModel.aggregate([
        {
          $match: {
            receiptStatus: RECEIPT_STATUS.FINALIZED,
            finalizedAt: { $gte: todayRange.startDate, $lte: todayRange.endDate },
          },
        },
        { $group: { _id: null, sales: { $sum: '$grandTotalInPaise' }, newDue: { $sum: '$dueAmountInPaise' } } },
      ]),
      PaymentModel.aggregate([
        {
          $match: {
            transactionStatus: PAYMENT_TRANSACTION_STATUS.SUCCESS,
            receivedAt: { $gte: todayRange.startDate, $lte: todayRange.endDate },
          },
        },
        { $group: { _id: null, received: { $sum: { $subtract: ['$amountInPaise', '$refundedAmountInPaise'] } } } },
      ]),
      CustomerModel.countDocuments({ isActive: true }),
      ReceiptModel.aggregate([
        {
          $match: {
            receiptStatus: RECEIPT_STATUS.FINALIZED,
            ...(range.endDate ? { finalizedAt: { $lte: range.endDate } } : {}),
            dueAmountInPaise: { $gt: 0 },
          },
        },
        { $group: { _id: null, outstanding: { $sum: '$dueAmountInPaise' } } },
      ]),
      ReceiptModel.aggregate([
        { $match: receiptMatch },
        {
          $group: {
            _id: { $dateToString: { format: dateFormat, date: '$finalizedAt', timezone: settings.timezone } },
            salesInPaise: { $sum: '$grandTotalInPaise' },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      PaymentModel.aggregate([
        { $match: paymentMatch },
        {
          $group: {
            _id: { $dateToString: { format: dateFormat, date: '$receivedAt', timezone: settings.timezone } },
            receivedInPaise: { $sum: { $subtract: ['$amountInPaise', '$refundedAmountInPaise'] } },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      ReceiptModel.aggregate([
        { $match: receiptMatch },
        { $unwind: '$items' },
        {
          $group: {
            _id: '$items.categoryId',
            name: { $first: '$items.categoryNameSnapshot' },
            salesInPaise: { $sum: '$items.lineTotalInPaise' },
            lineItemsCount: { $sum: 1 },
            receiptIds: { $addToSet: '$_id' },
          },
        },
        { $project: { name: 1, salesInPaise: 1, lineItemsCount: 1, receiptCount: { $size: '$receiptIds' } } },
        { $sort: { salesInPaise: -1 } },
      ]),
      PaymentModel.aggregate([
        { $match: paymentMatch },
        {
          $group: {
            _id: '$paymentMethod',
            amountInPaise: { $sum: { $subtract: ['$amountInPaise', '$refundedAmountInPaise'] } },
            count: { $sum: 1 },
          },
        },
        { $sort: { amountInPaise: -1 } },
      ]),
      ReceiptModel.aggregate([
        { $match: { receiptStatus: RECEIPT_STATUS.FINALIZED, dueAmountInPaise: { $gt: 0 } } },
        {
          $group: {
            _id: '$customerId',
            name: { $first: '$customerSnapshot.name' },
            dueInPaise: { $sum: '$dueAmountInPaise' },
            receiptCount: { $sum: 1 },
          },
        },
        { $sort: { dueInPaise: -1 } },
        { $limit: 5 },
      ]),
      ReceiptModel.find({ receiptStatus: RECEIPT_STATUS.FINALIZED })
        .sort({ finalizedAt: -1 })
        .limit(8)
        .select('receiptNumber customerSnapshot grandTotalInPaise paidAmountInPaise dueAmountInPaise paymentStatus finalizedAt salespersonSnapshot')
        .lean(),
      CategoryModel.find({ isActive: true, archivedAt: null })
        .sort({ displayOrder: 1, name: 1 })
        .select('name code')
        .lean(),
    ]);

    const cohort = cohortAgg[0] ?? {
      totalSales: 0,
      cohortCollected: 0,
      cohortOutstanding: 0,
      totalReceipts: 0,
      paidCount: 0,
      partialCount: 0,
      unpaidCount: 0,
    };

    const trendMap = new Map<string, { label: string; salesInPaise: number; receivedInPaise: number; count: number }>();
    for (const s of salesTrendAgg) {
      trendMap.set(s._id, { label: s._id, salesInPaise: s.salesInPaise, receivedInPaise: 0, count: s.count });
    }
    for (const c of collectionsTrendAgg) {
      const existing = trendMap.get(c._id);
      if (existing) existing.receivedInPaise = c.receivedInPaise;
      else trendMap.set(c._id, { label: c._id, salesInPaise: 0, receivedInPaise: c.receivedInPaise, count: 0 });
    }
    const salesTrend = [...trendMap.values()].sort((a, b) => a.label.localeCompare(b.label));

    res.json({
      success: true,
      data: {
        summary: {
          period: {
            preset,
            label: range.label,
            startDate: range.startDate?.toISOString() ?? null,
            endDate: range.endDate?.toISOString() ?? null,
            timeZone: settings.timezone,
          },
          totalSalesInPaise: cohort.totalSales,
          totalReceivedInPaise: paymentPeriodAgg[0]?.totalReceived ?? 0,
          cohortCollectedInPaise: cohort.cohortCollected,
          cohortOutstandingInPaise: cohort.cohortOutstanding,
          totalOutstandingDuesInPaise: asOfDuesAgg[0]?.outstanding ?? 0,
          allTimeOutstandingDuesInPaise: allTimeDuesAgg[0]?.allTimeDue ?? 0,
          totalReceipts: cohort.totalReceipts,
          totalCustomers,
          todaySalesInPaise: todaySalesAgg[0]?.sales ?? 0,
          todayReceivedInPaise: todayPaymentAgg[0]?.received ?? 0,
          todayNewOutstandingInPaise: todaySalesAgg[0]?.newDue ?? 0,
          paidReceiptsCount: cohort.paidCount,
          partiallyPaidReceiptsCount: cohort.partialCount,
          unpaidReceiptsCount: cohort.unpaidCount,
          collectionPercentage: calculateCollectionPercentage(cohort.cohortCollected, cohort.totalSales),
        },
        salesTrend,
        categories: categorySalesAgg.map((c) => ({
          id: String(c._id),
          name: c.name,
          salesInPaise: c.salesInPaise,
          receiptCount: c.receiptCount,
          lineItemsCount: c.lineItemsCount,
        })),
        methods: methodsAgg.map((m) => ({
          method: m._id,
          amountInPaise: m.amountInPaise,
          count: m.count,
        })),
        topOutstandingCustomers: topDuesAgg.map((d) => ({
          customerId: d._id ? String(d._id) : null,
          name: d.name,
          dueInPaise: d.dueInPaise,
          receiptCount: d.receiptCount,
        })),
        recentReceipts: recentReceiptsDocs.map((r) => ({
          id: String(r._id),
          receiptNumber: r.receiptNumber,
          customerName: r.customerSnapshot.name,
          salespersonName: r.salespersonSnapshot.name,
          grandTotalInPaise: r.grandTotalInPaise,
          paidAmountInPaise: r.paidAmountInPaise,
          dueAmountInPaise: r.dueAmountInPaise,
          paymentStatus: r.paymentStatus,
          finalizedAt: r.finalizedAt?.toISOString() ?? null,
        })),
        activeCategories: activeCategoriesDocs.map((c) => ({
          id: String(c._id),
          name: c.name,
          code: c.code,
        })),
      },
      requestId: req.requestId,
    });
  }),
);

export const dashboardRouter = router;
