import { Router } from 'express';
import {
  createCustomerSchema,
  formatINR,
  LEDGER_TRANSACTION_TYPES,
  openingBalanceSchema,
  PAYMENT_TRANSACTION_STATUS,
  PERMISSIONS,
  RECEIPT_STATUS,
  USER_ROLES,
  updateCustomerSchema,
  ADJUSTMENT_TYPES,
} from '@shree-ram/shared';
import {
  CustomerModel,
  FinancialAdjustmentModel,
  LedgerEntryModel,
  PaymentAllocationModel,
  PaymentModel,
  ReceiptModel,
} from '../../database/models/index.js';
import { withTransaction } from '../../database/connection.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../errors/AppError.js';
import {
  asyncHandler,
  authenticate,
  hasPermission,
  requirePermission,
  validateBody,
} from '../../middleware/index.js';
import {
  buildCsvDocument,
  buildPaginationMeta,
  escapeRegex,
  parsePagination,
  toObjectId,
} from '../../utils/http.js';
import { generateCustomerCode } from '../../services/counter.service.js';
import { recordAudit } from '../../services/audit.service.js';

async function getCustomerBalancesMap(customerIds: string[]) {
  if (customerIds.length === 0) return new Map<string, { billed: number; received: number; due: number; receiptCount: number; lastPaymentAt: string | null }>();
  const objectIds = customerIds.map((id) => toObjectId(id));

  const [receiptAgg, paymentAgg, openingAgg] = await Promise.all([
    ReceiptModel.aggregate([
      { $match: { customerId: { $in: objectIds }, receiptStatus: RECEIPT_STATUS.FINALIZED } },
      {
        $group: {
          _id: '$customerId',
          billed: { $sum: '$grandTotalInPaise' },
          due: { $sum: '$dueAmountInPaise' },
          receiptCount: { $sum: 1 },
        },
      },
    ]),
    PaymentModel.aggregate([
      { $match: { customerId: { $in: objectIds }, transactionStatus: PAYMENT_TRANSACTION_STATUS.SUCCESS } },
      {
        $group: {
          _id: '$customerId',
          received: { $sum: { $subtract: ['$amountInPaise', '$refundedAmountInPaise'] } },
          lastPaymentAt: { $max: '$receivedAt' },
        },
      },
    ]),
    LedgerEntryModel.aggregate([
      {
        $match: {
          customerId: { $in: objectIds },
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

  const map = new Map<string, { billed: number; received: number; due: number; receiptCount: number; lastPaymentAt: string | null }>();
  for (const id of customerIds) {
    map.set(id, { billed: 0, received: 0, due: 0, receiptCount: 0, lastPaymentAt: null });
  }
  for (const r of receiptAgg) {
    const entry = map.get(String(r._id))!;
    entry.billed = r.billed;
    entry.due = r.due;
    entry.receiptCount = r.receiptCount;
  }
  for (const p of paymentAgg) {
    const entry = map.get(String(p._id))!;
    entry.received = p.received;
    entry.lastPaymentAt = p.lastPaymentAt ? new Date(p.lastPaymentAt).toISOString() : null;
  }
  for (const o of openingAgg) {
    const entry = map.get(String(o._id))!;
    entry.due += o.opening;
  }
  return map;
}

async function getCustomerDueOnlyMap(customerIds: string[]) {
  if (customerIds.length === 0) return new Map<string, number>();
  const objectIds = customerIds.map((id) => toObjectId(id));

  const [receiptAgg, openingAgg] = await Promise.all([
    ReceiptModel.aggregate([
      {
        $match: {
          customerId: { $in: objectIds },
          receiptStatus: RECEIPT_STATUS.FINALIZED,
          dueAmountInPaise: { $gt: 0 },
        },
      },
      {
        $group: {
          _id: '$customerId',
          due: { $sum: '$dueAmountInPaise' },
        },
      },
    ]),
    LedgerEntryModel.aggregate([
      {
        $match: {
          customerId: { $in: objectIds },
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

  const map = new Map<string, number>();
  for (const r of receiptAgg) map.set(String(r._id), r.due);
  for (const o of openingAgg) {
    const key = String(o._id);
    map.set(key, (map.get(key) ?? 0) + o.opening);
  }
  return map;
}

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission(PERMISSIONS.CUSTOMERS_VIEW),
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const isPicker = req.query.picker === '1';
    const filter: Record<string, unknown> = {};
    if (req.query.status === 'active') filter.isActive = true;
    if (req.query.status === 'inactive') filter.isActive = false;
    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const rx = new RegExp(escapeRegex(req.query.search.trim()), 'i');
      filter.$or = [
        { name: rx },
        { businessName: rx },
        { phone: rx },
        { alternatePhone: rx },
        { customerCode: rx },
      ];
    }

    if (isPicker) {
      const customers = await CustomerModel.find(filter)
        .select('customerCode name businessName phone alternatePhone email address isActive createdAt updatedAt')
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();
      const dueMap = await getCustomerDueOnlyMap(customers.map((c) => String(c._id)));
      res.json({
        success: true,
        data: customers.map((c) => {
          const id = String(c._id);
          return {
            id,
            customerCode: c.customerCode,
            name: c.name,
            businessName: c.businessName,
            phone: c.phone,
            alternatePhone: c.alternatePhone,
            email: c.email,
            address: c.address,
            isActive: c.isActive,
            outstandingDueInPaise: Math.max(0, dueMap.get(id) ?? 0),
            createdAt: c.createdAt.toISOString(),
            updatedAt: c.updatedAt.toISOString(),
          };
        }),
        meta: buildPaginationMeta(1, limit, customers.length),
        requestId: req.requestId,
      });
      return;
    }

    const [customers, total] = await Promise.all([
      CustomerModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      CustomerModel.countDocuments(filter),
    ]);
    const balMap = await getCustomerBalancesMap(customers.map((c) => String(c._id)));

    res.json({
      success: true,
      data: customers.map((c) => {
        const b = balMap.get(String(c._id))!;
        return {
          id: String(c._id),
          customerCode: c.customerCode,
          name: c.name,
          businessName: c.businessName,
          phone: c.phone,
          alternatePhone: c.alternatePhone,
          email: c.email,
          address: c.address,
          notes: c.notes,
          creditLimitInPaise: c.creditLimitInPaise,
          isActive: c.isActive,
          totalBilledInPaise: b.billed,
          totalReceivedInPaise: b.received,
          outstandingDueInPaise: Math.max(0, b.due),
          receiptCount: b.receiptCount,
          lastPaymentAt: b.lastPaymentAt,
          createdAt: c.createdAt.toISOString(),
          updatedAt: c.updatedAt.toISOString(),
        };
      }),
      meta: buildPaginationMeta(page, limit, total),
      requestId: req.requestId,
    });
  }),
);

router.post(
  '/',
  requirePermission(PERMISSIONS.CUSTOMERS_CREATE),
  validateBody(createCustomerSchema),
  asyncHandler(async (req, res) => {
    const code = await generateCustomerCode();
    const created = await CustomerModel.create({
      customerCode: code,
      ...req.body,
    });

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'CUSTOMER_CREATED',
      entityType: 'Customer',
      entityId: String(created._id),
      changes: { customerCode: code, name: created.name, phone: created.phone },
      requestId: req.requestId,
    });

    res.status(201).json({
      success: true,
      data: {
        id: String(created._id),
        customerCode: created.customerCode,
        name: created.name,
        businessName: created.businessName,
        phone: created.phone,
        alternatePhone: created.alternatePhone,
        email: created.email,
        address: created.address,
        notes: created.notes,
        creditLimitInPaise: created.creditLimitInPaise,
        isActive: created.isActive,
        totalBilledInPaise: 0,
        totalReceivedInPaise: 0,
        outstandingDueInPaise: 0,
        receiptCount: 0,
        lastPaymentAt: null,
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/:id',
  requirePermission(PERMISSIONS.CUSTOMERS_VIEW),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'customer id');
    const c = await CustomerModel.findById(id).lean();
    if (!c) throw new NotFoundError('Customer not found.');
    const balMap = await getCustomerBalancesMap([String(id)]);
    const b = balMap.get(String(id))!;

    res.json({
      success: true,
      data: {
        id: String(c._id),
        customerCode: c.customerCode,
        name: c.name,
        businessName: c.businessName,
        phone: c.phone,
        alternatePhone: c.alternatePhone,
        email: c.email,
        address: c.address,
        notes: c.notes,
        creditLimitInPaise: c.creditLimitInPaise,
        isActive: c.isActive,
        totalBilledInPaise: b.billed,
        totalReceivedInPaise: b.received,
        outstandingDueInPaise: Math.max(0, b.due),
        receiptCount: b.receiptCount,
        lastPaymentAt: b.lastPaymentAt,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      },
      requestId: req.requestId,
    });
  }),
);

router.patch(
  '/:id',
  requirePermission(PERMISSIONS.CUSTOMERS_UPDATE),
  validateBody(updateCustomerSchema),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'customer id');
    const c = await CustomerModel.findByIdAndUpdate(id, { $set: req.body }, { new: true });
    if (!c) throw new NotFoundError('Customer not found.');
    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'CUSTOMER_UPDATED',
      entityType: 'Customer',
      entityId: String(c._id),
      changes: req.body,
      requestId: req.requestId,
    });
    res.json({
      success: true,
      data: {
        id: String(c._id),
        customerCode: c.customerCode,
        name: c.name,
        businessName: c.businessName,
        phone: c.phone,
        alternatePhone: c.alternatePhone,
        email: c.email,
        address: c.address,
        notes: c.notes,
        creditLimitInPaise: c.creditLimitInPaise,
        isActive: c.isActive,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      },
      requestId: req.requestId,
    });
  }),
);

router.delete(
  '/:id',
  requirePermission(PERMISSIONS.CUSTOMERS_UPDATE),
  asyncHandler(async (req, res) => {
    const customerId = toObjectId(String(req.params.id), 'customer id');
    const cascade = req.query.cascade === 'true';

    if (
      cascade &&
      req.user!.role !== USER_ROLES.OWNER &&
      !hasPermission(req.user!, PERMISSIONS.RECEIPTS_VOID)
    ) {
      throw new ForbiddenError('You are not authorized to delete customer receipt history.');
    }

    const customer = await CustomerModel.findById(customerId).lean();
    if (!customer) throw new NotFoundError('Customer not found.');

    const summary = await withTransaction(async (session) => {
      if (cascade) {
        const [customerReceipts, customerPayments] = await Promise.all([
          ReceiptModel.find({ customerId }).select('_id').session(session).lean(),
          PaymentModel.find({ customerId }).select('_id').session(session).lean(),
        ]);

        const receiptIds = customerReceipts.map((r) => r._id);
        const receiptAllocations = receiptIds.length
          ? await PaymentAllocationModel.find({ receiptId: { $in: receiptIds } })
              .session(session)
              .lean()
          : [];

        const affectedPaymentIdSet = new Set<string>([
          ...customerPayments.map((p) => String(p._id)),
          ...receiptAllocations.map((a) => String(a.paymentId)),
        ]);

        if (receiptIds.length > 0) {
          await PaymentAllocationModel.deleteMany(
            { receiptId: { $in: receiptIds } },
            { session },
          );
        }

        let deletedPaymentsCount = 0;
        for (const pid of affectedPaymentIdSet) {
          const paymentObjId = toObjectId(pid);
          const remainingAllocs = await PaymentAllocationModel.countDocuments({
            paymentId: paymentObjId,
          }).session(session);

          if (remainingAllocs === 0) {
            const pDel = await PaymentModel.deleteOne({ _id: paymentObjId }, { session });
            deletedPaymentsCount += pDel.deletedCount;
            await LedgerEntryModel.deleteMany({ paymentId: paymentObjId }, { session });
            await FinancialAdjustmentModel.deleteMany({ paymentId: paymentObjId }, { session });
          } else {
            const removedSum = receiptAllocations
              .filter((a) => String(a.paymentId) === pid && !a.reversedAt)
              .reduce((sum, a) => sum + a.amountInPaise, 0);
            const updateDoc: Record<string, unknown> = { $set: { customerId: null } };
            if (removedSum > 0) updateDoc.$inc = { amountInPaise: -removedSum };
            await PaymentModel.updateOne({ _id: paymentObjId }, updateDoc, { session });
          }
        }

        if (receiptIds.length > 0) {
          await FinancialAdjustmentModel.deleteMany({ receiptId: { $in: receiptIds } }, { session });
          await LedgerEntryModel.deleteMany({ receiptId: { $in: receiptIds } }, { session });
          await ReceiptModel.deleteMany({ _id: { $in: receiptIds } }, { session });
        }

        await LedgerEntryModel.deleteMany({ customerId }, { session });
        await CustomerModel.deleteOne({ _id: customerId }, { session });

        await recordAudit({
          userId: req.user!.id,
          userSnapshot: req.user!.username,
          action: 'CUSTOMER_DELETED',
          entityType: 'Customer',
          entityId: String(customerId),
          changes: {
            customerCode: customer.customerCode,
            name: customer.name,
            phone: customer.phone,
            cascade: true,
            deletedReceiptsCount: receiptIds.length,
            deletedPaymentsCount,
          },
          requestId: req.requestId,
          session,
        });

        return {
          deleted: true,
          id: String(customerId),
          cascade: true,
          deletedReceiptsCount: receiptIds.length,
          deletedPaymentsCount,
        };
      }

      // Non-cascade detach mode: preserve historical receipt & payment financial records
      // (customerSnapshot on receipts remains intact for accurate accounting & printouts).
      await ReceiptModel.updateMany({ customerId }, { $set: { customerId: null } }, { session });
      await PaymentModel.updateMany({ customerId }, { $set: { customerId: null } }, { session });
      await LedgerEntryModel.deleteMany({ customerId }, { session });
      await CustomerModel.deleteOne({ _id: customerId }, { session });

      await recordAudit({
        userId: req.user!.id,
        userSnapshot: req.user!.username,
        action: 'CUSTOMER_DELETED',
        entityType: 'Customer',
        entityId: String(customerId),
        changes: {
          customerCode: customer.customerCode,
          name: customer.name,
          phone: customer.phone,
          cascade: false,
        },
        requestId: req.requestId,
        session,
      });

      return { deleted: true, id: String(customerId), cascade: false };
    });

    res.json({ success: true, data: summary, requestId: req.requestId });
  }),
);

router.get(
  '/:id/receipts',
  requirePermission(PERMISSIONS.CUSTOMERS_VIEW),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'customer id');
    if (req.query.latestItems === '1') {
      // Fast indexed lookup using customerId_1_receiptStatus_1_finalizedAt_-1 without embedded base64 logos
      const latest = await ReceiptModel.findOne({
        customerId: id,
        receiptStatus: RECEIPT_STATUS.FINALIZED,
        'items.0': { $exists: true },
      })
        .sort({ finalizedAt: -1 })
        .select('receiptNumber receiptStatus items grandTotalInPaise finalizedAt')
        .lean();
      res.json({
        success: true,
        data: latest
          ? [
              {
                id: String(latest._id),
                receiptNumber: latest.receiptNumber,
                receiptStatus: latest.receiptStatus,
                items: latest.items,
                grandTotalInPaise: latest.grandTotalInPaise,
                finalizedAt: latest.finalizedAt,
              },
            ]
          : [],
        requestId: req.requestId,
      });
      return;
    }

    const receipts = await ReceiptModel.find({ customerId: id })
      .select('-shopSnapshot.receiptLogo')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    res.json({
      success: true,
      data: receipts.map((r) => ({ ...r, id: String(r._id) })),
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/:id/payments',
  requirePermission(PERMISSIONS.CUSTOMERS_VIEW),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'customer id');
    const payments = await PaymentModel.find({ customerId: id })
      .sort({ receivedAt: -1 })
      .limit(200)
      .populate('recordedBy', 'name username')
      .lean();
    res.json({
      success: true,
      data: payments.map((p: any) => ({
        id: String(p._id),
        paymentNumber: p.paymentNumber,
        amountInPaise: p.amountInPaise,
        refundedAmountInPaise: p.refundedAmountInPaise,
        paymentMethod: p.paymentMethod,
        transactionReference: p.transactionReference,
        transactionStatus: p.transactionStatus,
        notes: p.notes,
        recordedByName: p.recordedBy?.name ?? '',
        receivedAt: p.receivedAt.toISOString(),
        createdAt: p.createdAt.toISOString(),
      })),
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/:id/dues',
  requirePermission(PERMISSIONS.CUSTOMERS_VIEW),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'customer id');
    const unpaidReceipts = await ReceiptModel.find({
      customerId: id,
      receiptStatus: RECEIPT_STATUS.FINALIZED,
      dueAmountInPaise: { $gt: 0 },
    })
      .sort({ finalizedAt: 1 })
      .lean();
    const totalDue = unpaidReceipts.reduce((sum, r) => sum + r.dueAmountInPaise, 0);
    res.json({
      success: true,
      data: {
        totalDueInPaise: totalDue,
        receipts: unpaidReceipts.map((r) => ({
          id: String(r._id),
          receiptNumber: r.receiptNumber,
          grandTotalInPaise: r.grandTotalInPaise,
          paidAmountInPaise: r.paidAmountInPaise,
          dueAmountInPaise: r.dueAmountInPaise,
          paymentStatus: r.paymentStatus,
          finalizedAt: r.finalizedAt?.toISOString() ?? null,
          dueDate: r.dueDate?.toISOString() ?? null,
        })),
      },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/:id/ledger',
  requirePermission(PERMISSIONS.CUSTOMERS_LEDGER_VIEW),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'customer id');
    const entries = await LedgerEntryModel.find({ customerId: id })
      .sort({ transactionDate: 1, createdAt: 1 })
      .populate('recordedBy', 'name username')
      .lean();

    let runningBalance = 0;
    const rows = entries.map((e: any) => {
      runningBalance += e.debitInPaise - e.creditInPaise;
      return {
        id: String(e._id),
        date: e.transactionDate.toISOString(),
        transactionType: e.transactionType,
        referenceNumber: e.referenceNumber,
        description: e.description,
        debitInPaise: e.debitInPaise,
        creditInPaise: e.creditInPaise,
        runningBalanceInPaise: runningBalance,
        recordedByName: e.recordedBy?.name ?? '',
      };
    });

    res.json({
      success: true,
      data: { entries: rows, closingBalanceInPaise: runningBalance },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/:id/statement',
  requirePermission(PERMISSIONS.CUSTOMERS_LEDGER_VIEW),
  asyncHandler(async (req, res) => {
    const id = toObjectId(String(req.params.id), 'customer id');
    const customer = await CustomerModel.findById(id).lean();
    if (!customer) throw new NotFoundError('Customer not found.');

    const entries = await LedgerEntryModel.find({ customerId: id })
      .sort({ transactionDate: 1, createdAt: 1 })
      .populate('recordedBy', 'name username')
      .lean();

    let running = 0;
    const csvRows = entries.map((e: any) => {
      running += e.debitInPaise - e.creditInPaise;
      return [
        e.transactionDate.toISOString(),
        e.transactionType,
        e.referenceNumber,
        e.description,
        formatINR(e.debitInPaise, { symbol: false }),
        formatINR(e.creditInPaise, { symbol: false }),
        formatINR(running, { symbol: false }),
        e.recordedBy?.name ?? '',
      ];
    });

    const csv = buildCsvDocument(
      ['Date', 'Type', 'Reference', 'Description', 'Debit (INR)', 'Credit (INR)', 'Balance (INR)', 'Recorded By'],
      csvRows,
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="statement-${customer.customerCode}.csv"`,
    );
    res.send(csv);
  }),
);

router.post(
  '/:id/opening-balance',
  requirePermission(PERMISSIONS.CUSTOMERS_OPENING_BALANCE),
  validateBody(openingBalanceSchema),
  asyncHandler(async (req, res) => {
    const customerId = toObjectId(String(req.params.id), 'customer id');
    const customer = await CustomerModel.findById(customerId).lean();
    if (!customer) throw new NotFoundError('Customer not found.');

    if (req.body.idempotencyKey) {
      const existing = await FinancialAdjustmentModel.findOne({
        idempotencyKey: req.body.idempotencyKey,
      }).lean();
      if (existing) {
        throw new ConflictError('Opening balance request already processed.');
      }
    }

    const result = await withTransaction(async (session) => {
      const [adj] = await FinancialAdjustmentModel.create(
        [
          {
            customerId,
            adjustmentType: ADJUSTMENT_TYPES.OPENING_BALANCE,
            amountInPaise: req.body.amountInPaise,
            reason: req.body.reason,
            authorizedBy: req.user!.id,
            ...(req.body.idempotencyKey ? { idempotencyKey: req.body.idempotencyKey } : {}),
          },
        ],
        { session },
      );

      await LedgerEntryModel.create(
        [
          {
            customerId,
            adjustmentId: adj._id,
            transactionType: LEDGER_TRANSACTION_TYPES.OPENING_BALANCE,
            referenceNumber: `OB-${customer.customerCode}`,
            description: `Authorized opening balance: ${req.body.reason}`,
            debitInPaise: req.body.amountInPaise,
            creditInPaise: 0,
            transactionDate: req.body.transactionDate ? new Date(req.body.transactionDate) : new Date(),
            recordedBy: req.user!.id,
          },
        ],
        { session },
      );

      await recordAudit({
        userId: req.user!.id,
        userSnapshot: req.user!.username,
        action: 'CUSTOMER_OPENING_BALANCE_POSTED',
        entityType: 'Customer',
        entityId: String(customerId),
        changes: { amountInPaise: req.body.amountInPaise, reason: req.body.reason },
        requestId: req.requestId,
        session,
      });

      return adj;
    });

    res.status(201).json({
      success: true,
      data: { id: String(result._id), amountInPaise: result.amountInPaise },
      requestId: req.requestId,
    });
  }),
);

export const customersRouter = router;
