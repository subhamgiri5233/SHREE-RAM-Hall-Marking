import type { ClientSession } from 'mongoose';
import {
  ADJUSTMENT_TYPES,
  calculateDueInPaise,
  derivePaymentStatus,
  LEDGER_TRANSACTION_TYPES,
  PAYMENT_TRANSACTION_STATUS,
  RECEIPT_STATUS,
} from '@shree-ram/shared';
import {
  CustomerModel,
  FinancialAdjustmentModel,
  LedgerEntryModel,
  PaymentAllocationModel,
  PaymentModel,
  ReceiptModel,
  type IPayment,
} from '../../database/models/index.js';
import { withTransaction } from '../../database/connection.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../errors/AppError.js';
import { generatePaymentNumber } from '../../services/counter.service.js';
import { recordAudit } from '../../services/audit.service.js';
import { getOrCreateShopSettings } from '../settings/settings.routes.js';
import { toObjectId } from '../../utils/http.js';

export interface RecordPaymentInput {
  customerId: string | null;
  amountInPaise: number;
  paymentMethod: string;
  transactionReference?: string;
  notes?: string;
  receivedAt?: Date;
  allocations?: Array<{ receiptId: string; amountInPaise: number }>;
  idempotencyKey?: string;
  recordedBy: string;
  recordedByUsername: string;
  requestId: string;
}

/**
 * Core transactional payment recorder — usable standalone or inside a receipt finalization transaction.
 */
export async function recordPaymentWithinSession(
  input: RecordPaymentInput,
  session: ClientSession,
): Promise<IPayment> {
  const settings = await getOrCreateShopSettings();
  if (input.amountInPaise <= 0 || !Number.isInteger(input.amountInPaise)) {
    throw new BadRequestError('Payment amount must be a positive integer in paise.');
  }

  const allocations = input.allocations ?? [];
  const totalAllocated = allocations.reduce((sum, a) => sum + a.amountInPaise, 0);
  if (allocations.length > 0 && totalAllocated > input.amountInPaise) {
    throw new BadRequestError('Total allocated amount cannot exceed the payment amount.');
  }

  const paymentNumber = await generatePaymentNumber(
    settings.timezone,
    session,
    input.receivedAt ?? new Date(),
  );

  const [payment] = await PaymentModel.create(
    [
      {
        paymentNumber,
        customerId: input.customerId ? toObjectId(input.customerId, 'customerId') : null,
        amountInPaise: input.amountInPaise,
        refundedAmountInPaise: 0,
        paymentMethod: input.paymentMethod.trim().toUpperCase(),
        transactionReference: input.transactionReference?.trim() ?? '',
        transactionStatus: PAYMENT_TRANSACTION_STATUS.SUCCESS,
        notes: input.notes?.trim() ?? '',
        recordedBy: toObjectId(input.recordedBy, 'recordedBy'),
        receivedAt: input.receivedAt ?? new Date(),
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      },
    ],
    { session },
  );

  for (const alloc of allocations) {
    if (alloc.amountInPaise <= 0 || !Number.isInteger(alloc.amountInPaise)) {
      throw new BadRequestError('Allocation amount must be a positive integer in paise.');
    }

    const receiptId = toObjectId(alloc.receiptId, 'receiptId');
    // Conditional atomic update guards against concurrent overpayments
    const receipt = await ReceiptModel.findOneAndUpdate(
      {
        _id: receiptId,
        receiptStatus: RECEIPT_STATUS.FINALIZED,
        dueAmountInPaise: { $gte: alloc.amountInPaise },
      },
      {
        $inc: { paidAmountInPaise: alloc.amountInPaise, dueAmountInPaise: -alloc.amountInPaise },
      },
      { new: true, session },
    );

    if (!receipt) {
      const exists = await ReceiptModel.findById(receiptId).session(session).lean();
      if (!exists) throw new NotFoundError('Target receipt not found.');
      if (exists.receiptStatus !== RECEIPT_STATUS.FINALIZED) {
        throw new BadRequestError('Payments can only be applied to finalized receipts.');
      }
      throw new ConflictError(
        `Payment exceeds remaining due amount on receipt ${exists.receiptNumber ?? ''}.`,
        'OVERPAYMENT_BLOCKED',
      );
    }

    const nextDue = calculateDueInPaise(
      receipt.grandTotalInPaise,
      receipt.paidAmountInPaise,
      receipt.creditAdjustmentInPaise,
    );
    receipt.dueAmountInPaise = nextDue;
    receipt.paymentStatus = derivePaymentStatus(
      receipt.grandTotalInPaise,
      receipt.paidAmountInPaise,
      receipt.creditAdjustmentInPaise,
    );
    await receipt.save({ session });

    await PaymentAllocationModel.create(
      [
        {
          paymentId: payment._id,
          receiptId: receipt._id,
          amountInPaise: alloc.amountInPaise,
        },
      ],
      { session },
    );
  }

  if (input.customerId) {
    await LedgerEntryModel.create(
      [
        {
          customerId: toObjectId(input.customerId, 'customerId'),
          paymentId: payment._id,
          receiptId:
            allocations.length === 1 ? toObjectId(allocations[0].receiptId, 'receiptId') : null,
          transactionType: LEDGER_TRANSACTION_TYPES.PAYMENT,
          referenceNumber: paymentNumber,
          description: `Payment received via ${payment.paymentMethod}${payment.transactionReference ? ` (Ref: ${payment.transactionReference})` : ''}`,
          debitInPaise: 0,
          creditInPaise: input.amountInPaise,
          transactionDate: payment.receivedAt,
          recordedBy: toObjectId(input.recordedBy, 'recordedBy'),
        },
      ],
      { session },
    );
  }

  await recordAudit({
    userId: input.recordedBy,
    userSnapshot: input.recordedByUsername,
    action: 'PAYMENT_RECORDED',
    entityType: 'Payment',
    entityId: String(payment._id),
    changes: {
      paymentNumber,
      amountInPaise: input.amountInPaise,
      paymentMethod: payment.paymentMethod,
      allocations,
    },
    requestId: input.requestId,
    session,
  });

  return payment;
}

export async function createPayment(input: RecordPaymentInput) {
  if (input.idempotencyKey) {
    const existing = await PaymentModel.findOne({ idempotencyKey: input.idempotencyKey }).lean();
    if (existing) {
      return { payment: existing, idempotentReplay: true };
    }
  }

  if (input.customerId) {
    const custExists = await CustomerModel.exists({ _id: toObjectId(input.customerId) });
    if (!custExists) throw new NotFoundError('Customer not found.');
  }

  const payment = await withTransaction((session) => recordPaymentWithinSession(input, session));
  return { payment: payment.toObject(), idempotentReplay: false };
}

export async function refundOrReversePayment(params: {
  paymentId: string;
  mode: 'REFUND' | 'REVERSAL';
  reason: string;
  amountInPaise?: number;
  idempotencyKey?: string;
  userId: string;
  username: string;
  requestId: string;
}) {
  if (params.idempotencyKey) {
    const existing = await FinancialAdjustmentModel.findOne({
      idempotencyKey: params.idempotencyKey,
    }).lean();
    if (existing) {
      throw new ConflictError('This refund/reversal has already been processed.');
    }
  }

  return withTransaction(async (session) => {
    const payment = await PaymentModel.findById(toObjectId(params.paymentId, 'payment id')).session(session);
    if (!payment) throw new NotFoundError('Payment not found.');
    if (payment.transactionStatus !== PAYMENT_TRANSACTION_STATUS.SUCCESS) {
      throw new BadRequestError(`Payment is already marked ${payment.transactionStatus}.`);
    }

    const refundableRemaining = payment.amountInPaise - payment.refundedAmountInPaise;
    const refundAmount =
      params.mode === 'REVERSAL'
        ? refundableRemaining
        : (params.amountInPaise ?? refundableRemaining);

    if (refundAmount <= 0 || refundAmount > refundableRemaining) {
      throw new BadRequestError('Refund amount exceeds remaining payment balance.');
    }

    payment.refundedAmountInPaise += refundAmount;
    if (payment.refundedAmountInPaise >= payment.amountInPaise) {
      payment.transactionStatus =
        params.mode === 'REVERSAL'
          ? PAYMENT_TRANSACTION_STATUS.REVERSED
          : PAYMENT_TRANSACTION_STATUS.REFUNDED;
    }
    await payment.save({ session });

    // Restore due balances across allocated receipts proportionally / sequentially
    const allocations = await PaymentAllocationModel.find({
      paymentId: payment._id,
      reversedAt: null,
    }).session(session);

    let toRestore = refundAmount;
    for (const alloc of allocations) {
      if (toRestore <= 0) break;
      const restoreNow = Math.min(alloc.amountInPaise, toRestore);
      const receipt = await ReceiptModel.findById(alloc.receiptId).session(session);
      if (receipt) {
        receipt.paidAmountInPaise = Math.max(0, receipt.paidAmountInPaise - restoreNow);
        receipt.dueAmountInPaise = calculateDueInPaise(
          receipt.grandTotalInPaise,
          receipt.paidAmountInPaise,
          receipt.creditAdjustmentInPaise,
        );
        receipt.paymentStatus = derivePaymentStatus(
          receipt.grandTotalInPaise,
          receipt.paidAmountInPaise,
          receipt.creditAdjustmentInPaise,
        );
        await receipt.save({ session });
      }
      if (restoreNow >= alloc.amountInPaise) {
        alloc.reversedAt = new Date();
      } else {
        alloc.amountInPaise -= restoreNow;
      }
      await alloc.save({ session });
      toRestore -= restoreNow;
    }

    const [adj] = await FinancialAdjustmentModel.create(
      [
        {
          paymentId: payment._id,
          customerId: payment.customerId,
          adjustmentType:
            params.mode === 'REVERSAL' ? ADJUSTMENT_TYPES.REVERSAL : ADJUSTMENT_TYPES.REFUND,
          amountInPaise: refundAmount,
          reason: params.reason,
          authorizedBy: toObjectId(params.userId),
          ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
        },
      ],
      { session },
    );

    if (payment.customerId) {
      await LedgerEntryModel.create(
        [
          {
            customerId: payment.customerId,
            paymentId: payment._id,
            adjustmentId: adj._id,
            transactionType:
              params.mode === 'REVERSAL'
                ? LEDGER_TRANSACTION_TYPES.REVERSAL
                : LEDGER_TRANSACTION_TYPES.REFUND,
            referenceNumber: payment.paymentNumber,
            description: `${params.mode === 'REVERSAL' ? 'Payment reversed' : 'Payment refunded'}: ${params.reason}`,
            debitInPaise: refundAmount,
            creditInPaise: 0,
            transactionDate: new Date(),
            recordedBy: toObjectId(params.userId),
          },
        ],
        { session },
      );
    }

    await recordAudit({
      userId: params.userId,
      userSnapshot: params.username,
      action: params.mode === 'REVERSAL' ? 'PAYMENT_REVERSED' : 'PAYMENT_REFUNDED',
      entityType: 'Payment',
      entityId: String(payment._id),
      changes: { amountInPaise: refundAmount, reason: params.reason },
      requestId: params.requestId,
      session,
    });

    return { payment: payment.toObject(), adjustment: adj.toObject() };
  });
}

export async function applyCreditAdjustment(params: {
  receiptId: string;
  amountInPaise: number;
  reason: string;
  idempotencyKey?: string;
  userId: string;
  username: string;
  requestId: string;
}) {
  if (params.idempotencyKey) {
    const existing = await FinancialAdjustmentModel.findOne({
      idempotencyKey: params.idempotencyKey,
    }).lean();
    if (existing) {
      throw new ConflictError('Credit adjustment already applied.');
    }
  }

  return withTransaction(async (session) => {
    const receipt = await ReceiptModel.findById(toObjectId(params.receiptId, 'receipt id')).session(session);
    if (!receipt) throw new NotFoundError('Receipt not found.');
    if (receipt.receiptStatus !== RECEIPT_STATUS.FINALIZED) {
      throw new BadRequestError('Credit adjustments apply only to finalized receipts.');
    }
    if (params.amountInPaise > receipt.dueAmountInPaise) {
      throw new BadRequestError('Credit adjustment cannot exceed the receipt due amount.');
    }

    receipt.creditAdjustmentInPaise += params.amountInPaise;
    receipt.dueAmountInPaise = calculateDueInPaise(
      receipt.grandTotalInPaise,
      receipt.paidAmountInPaise,
      receipt.creditAdjustmentInPaise,
    );
    receipt.paymentStatus = derivePaymentStatus(
      receipt.grandTotalInPaise,
      receipt.paidAmountInPaise,
      receipt.creditAdjustmentInPaise,
    );
    await receipt.save({ session });

    const [adj] = await FinancialAdjustmentModel.create(
      [
        {
          receiptId: receipt._id,
          customerId: receipt.customerId,
          adjustmentType: ADJUSTMENT_TYPES.CREDIT_ADJUSTMENT,
          amountInPaise: params.amountInPaise,
          reason: params.reason,
          authorizedBy: toObjectId(params.userId),
          ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
        },
      ],
      { session },
    );

    if (receipt.customerId) {
      await LedgerEntryModel.create(
        [
          {
            customerId: receipt.customerId,
            receiptId: receipt._id,
            adjustmentId: adj._id,
            transactionType: LEDGER_TRANSACTION_TYPES.CREDIT_ADJUSTMENT,
            referenceNumber: receipt.receiptNumber ?? '',
            description: `Credit adjustment: ${params.reason}`,
            debitInPaise: 0,
            creditInPaise: params.amountInPaise,
            transactionDate: new Date(),
            recordedBy: toObjectId(params.userId),
          },
        ],
        { session },
      );
    }

    await recordAudit({
      userId: params.userId,
      userSnapshot: params.username,
      action: 'CREDIT_ADJUSTMENT_APPLIED',
      entityType: 'Receipt',
      entityId: String(receipt._id),
      changes: { amountInPaise: params.amountInPaise, reason: params.reason },
      requestId: params.requestId,
      session,
    });

    return { receipt: receipt.toObject(), adjustment: adj.toObject() };
  });
}
