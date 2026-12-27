import mongoose, { type ClientSession } from 'mongoose';
import {
  calculateDueInPaise,
  calculateReceipt,
  derivePaymentStatus,
  LEDGER_TRANSACTION_TYPES,
  PAYMENT_STATUS,
  PAYMENT_TRANSACTION_STATUS,
  PERMISSIONS,
  RECEIPT_STATUS,
  resolvePeriodRange,
  USER_ROLES,
  type DiscountInput,
  type ReceiptDTO,
} from '@shree-ram/shared';
import {
  CategoryModel,
  CustomerModel,
  LedgerEntryModel,
  PaymentAllocationModel,
  PaymentModel,
  ReceiptModel,
  ServiceModel,
  type IReceipt,
} from '../../database/models/index.js';
import { withTransaction } from '../../database/connection.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../errors/AppError.js';
import { hasPermission, type AuthUserContext } from '../../middleware/index.js';
import {
  generateCustomerCode,
  generatePaymentNumbers,
  generateReceiptNumber,
  generateSubBillReceiptNumber,
} from '../../services/counter.service.js';
import { recordAudit } from '../../services/audit.service.js';
import { getOrCreateShopSettings } from '../settings/settings.routes.js';
import { recordPaymentWithinSession } from '../payments/payments.service.js';
import { toObjectId } from '../../utils/http.js';

export function toReceiptDTO(r: any): ReceiptDTO {
  return {
    id: String(r._id),
    receiptNumber: r.receiptNumber ?? null,
    customerId: r.customerId ? String(r.customerId) : null,
    customerSnapshot: r.customerSnapshot,
    shopSnapshot: r.shopSnapshot,
    salespersonSnapshot: r.salespersonSnapshot,
    items: (r.items ?? []).map((item: any) => ({
      ...item,
      serviceId: String(item.serviceId),
      categoryId: String(item.categoryId),
    })),
    subtotalInPaise: r.subtotalInPaise,
    itemDiscountTotalInPaise: r.itemDiscountTotalInPaise ?? 0,
    overallDiscountType: r.overallDiscountType ?? null,
    overallDiscountValue: r.overallDiscountValue ?? 0,
    overallDiscountInPaise: r.overallDiscountInPaise ?? 0,
    discountInPaise: r.discountInPaise ?? 0,
    taxInPaise: r.taxInPaise ?? 0,
    grandTotalInPaise: r.grandTotalInPaise,
    paidAmountInPaise: r.paidAmountInPaise ?? 0,
    creditAdjustmentInPaise: r.creditAdjustmentInPaise ?? 0,
    dueAmountInPaise: r.dueAmountInPaise,
    paymentStatus: r.paymentStatus,
    receiptStatus: r.receiptStatus,
    dueDate: r.dueDate ? new Date(r.dueDate).toISOString() : null,
    customerReference: r.customerReference ?? '',
    notes: r.notes ?? '',
    finalizedAt: r.finalizedAt ? new Date(r.finalizedAt).toISOString() : null,
    voidedAt: r.voidedAt ? new Date(r.voidedAt).toISOString() : null,
    voidReason: r.voidReason ?? null,
    reprintCount: r.reprintCount ?? 0,
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString(),
  };
}

/**
 * Omit large embedded base64 receiptLogo strings from JSON mutation responses.
 * The logo stays persisted inside MongoDB shopSnapshot for PDFs/audit snapshots,
 * while the client already holds the live logo in AuthContext settings.
 */
function toFastReceiptDTO(r: any): ReceiptDTO {
  const dto = toReceiptDTO(r);
  if (dto.shopSnapshot?.receiptLogo?.startsWith('data:')) {
    return {
      ...dto,
      shopSnapshot: {
        ...dto.shopSnapshot,
        receiptLogo: '',
      },
    };
  }
  return dto;
}

interface BuildReceiptItemsInput {
  items: Array<{
    serviceId: string;
    quantity: number | string;
    weightGrams?: string;
    overridePriceInPaise?: number;
    priceOverrideReason?: string;
    discount?: DiscountInput | null;
    taxRateBps?: number;
  }>;
  overallDiscount?: DiscountInput | null;
}

async function resolveAuthoritativeReceiptCalculation(
  input: BuildReceiptItemsInput,
  actor: AuthUserContext,
) {
  const settings = await getOrCreateShopSettings();
  const canDiscount =
    actor.role === USER_ROLES.OWNER ||
    hasPermission(actor, PERMISSIONS.RECEIPTS_DISCOUNT_APPLY) ||
    settings.allowEmployeeDiscounts;
  const canOverridePrice =
    actor.role === USER_ROLES.OWNER ||
    hasPermission(actor, PERMISSIONS.RECEIPTS_PRICE_OVERRIDE) ||
    settings.allowEmployeePriceOverrides;

  if (input.overallDiscount && input.overallDiscount.value > 0 && !canDiscount) {
    throw new ForbiddenError('You are not authorized to apply discounts.');
  }

  const serviceIds = input.items.map((i) => toObjectId(i.serviceId, 'serviceId'));
  const services = await ServiceModel.find({
    _id: { $in: serviceIds },
    archivedAt: null,
  }).lean();
  const svcMap = new Map(services.map((s) => [String(s._id), s]));

  const categoryIds = [...new Set(services.map((s) => String(s.categoryId)))].map((id) =>
    toObjectId(id),
  );
  const categories = await CategoryModel.find({ _id: { $in: categoryIds } })
    .select('name isActive')
    .lean();
  const catMap = new Map(categories.map((c) => [String(c._id), c]));

  const calcLines = [];
  const snapshotsMeta = [];

  for (const raw of input.items) {
    const svc = svcMap.get(String(raw.serviceId));
    if (!svc) throw new NotFoundError('One or more selected services no longer exist.');
    if (!svc.isActive) {
      throw new BadRequestError(`Service "${svc.name}" is currently inactive.`);
    }
    const cat = catMap.get(String(svc.categoryId));
    if (!cat) throw new NotFoundError(`Category missing for service "${svc.name}".`);

    const qtyStr = String(raw.quantity).trim();
    const qtyNum = Number(qtyStr);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      throw new BadRequestError(`Invalid quantity for service "${svc.name}".`);
    }
    if (!svc.allowDecimalQuantity && !Number.isInteger(qtyNum)) {
      throw new BadRequestError(`Service "${svc.name}" does not allow decimal quantities.`);
    }
    if (svc.minimumQuantity && qtyNum < svc.minimumQuantity) {
      throw new BadRequestError(
        `Minimum quantity for "${svc.name}" is ${svc.minimumQuantity}.`,
      );
    }
    if (svc.maximumQuantity && qtyNum > svc.maximumQuantity) {
      throw new BadRequestError(
        `Maximum quantity for "${svc.name}" is ${svc.maximumQuantity}.`,
      );
    }

    let unitPrice = svc.priceInPaise;
    let priceOverridden = false;
    let priceOverrideReason = '';

    if (raw.overridePriceInPaise !== undefined && raw.overridePriceInPaise !== svc.priceInPaise) {
      if (!canOverridePrice) {
        throw new ForbiddenError('You are not authorized to override service prices.');
      }
      if (!raw.priceOverrideReason || raw.priceOverrideReason.trim().length < 3) {
        throw new BadRequestError(
          `A reason is required to override the price for "${svc.name}".`,
        );
      }
      unitPrice = raw.overridePriceInPaise;
      priceOverridden = true;
      priceOverrideReason = raw.priceOverrideReason.trim();
    }

    if (raw.discount && raw.discount.value > 0 && !canDiscount) {
      throw new ForbiddenError('You are not authorized to apply item discounts.');
    }

    const effectiveTaxRateBps =
      svc.taxConfiguration?.enabled
        ? svc.taxConfiguration.rateBps
        : settings.taxConfiguration?.enabled
          ? settings.taxConfiguration.rateBps
          : 0;

    calcLines.push({
      unitPriceInPaise: unitPrice,
      quantity: qtyStr,
      discount: raw.discount ?? null,
      taxRateBps: effectiveTaxRateBps,
    });

    snapshotsMeta.push({
      serviceId: svc._id,
      serviceNameSnapshot: svc.name,
      serviceCodeSnapshot: svc.code,
      categoryId: cat._id,
      categoryNameSnapshot: cat.name,
      billingUnitSnapshot: svc.billingUnit,
      quantity: qtyStr,
      weightGrams: raw.weightGrams ? String(raw.weightGrams).trim() : '',
      unitPriceInPaise: unitPrice,
      originalPriceInPaise: svc.priceInPaise,
      priceOverridden,
      priceOverrideReason,
      discountType: raw.discount?.type ?? null,
      discountValue: raw.discount?.value ?? 0,
      taxRateBps: effectiveTaxRateBps,
    });
  }

  const calc = calculateReceipt({
    lines: calcLines,
    overallDiscount: input.overallDiscount ?? null,
  });

  const items = snapshotsMeta.map((meta, idx) => ({
    ...meta,
    discountInPaise: calc.lines[idx].discountInPaise,
    taxInPaise: calc.lines[idx].taxInPaise,
    grossLineTotalInPaise: calc.lines[idx].grossLineTotalInPaise,
    lineTotalInPaise: calc.lines[idx].lineTotalInPaise,
  }));

  return { settings, items, calc };
}

async function resolveOrCreateCustomerInSession(
  raw: {
    name?: string;
    phone?: string;
    address?: string;
    email?: string;
  },
  session: ClientSession,
) {
  const rawName = (raw.name ?? '').trim();
  const rawPhone = (raw.phone ?? '').trim();
  const rawAddress = (raw.address ?? '').trim();
  const rawEmail = (raw.email ?? '').trim();

  if (!rawName || rawName.toLowerCase() === 'walk-in customer') {
    return null;
  }

  // Single indexed case-insensitive lookup (prefers exact phone match over blank phone)
  const phoneFilter = rawPhone ? { $in: [rawPhone, ''] } : '';
  const candidates = await CustomerModel.find({
    isActive: true,
    name: rawName,
    phone: phoneFilter,
  })
    .collation({ locale: 'en', strength: 2 })
    .limit(2)
    .session(session)
    .exec();

  let matched =
    (rawPhone ? candidates.find((c) => c.phone === rawPhone) : null) ?? candidates[0] ?? null;

  if (!matched) {
    const customerCode = await generateCustomerCode(session);
    const [created] = await CustomerModel.create(
      [
        {
          customerCode,
          name: rawName,
          businessName: '',
          phone: rawPhone,
          alternatePhone: '',
          email: rawEmail,
          address: rawAddress,
          notes: '',
          creditLimitInPaise: 0,
          isActive: true,
        },
      ],
      { session },
    );
    matched = created;
  } else {
    let dirty = false;
    if (rawPhone && !matched.phone) {
      matched.phone = rawPhone;
      dirty = true;
    }
    if (rawAddress && !matched.address) {
      matched.address = rawAddress;
      dirty = true;
    }
    if (rawEmail && !matched.email) {
      matched.email = rawEmail;
      dirty = true;
    }
    if (dirty) {
      await matched.save({ session });
    }
  }

  return matched;
}

async function allocateReceiptNumberForCustomer(
  customerId: mongoose.Types.ObjectId | null,
  prefix: string,
  timeZone: string,
  fyStartMonth: number,
  session: ClientSession,
  now: Date,
): Promise<string> {
  const cleanPrefix = (prefix || 'REC').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'REC';

  if (customerId) {
    const todayRange = resolvePeriodRange('TODAY', { timeZone, fyStartMonth });
    if (todayRange.startDate && todayRange.endDate) {
      const existingBase = await ReceiptModel.findOne({
        customerId,
        receiptStatus: RECEIPT_STATUS.FINALIZED,
        finalizedAt: { $gte: todayRange.startDate, $lte: todayRange.endDate },
        receiptNumber: new RegExp(`^${cleanPrefix}\\d{4}-\\d+(\\.[a-z]+)?$`),
      })
        .sort({ finalizedAt: 1, createdAt: 1 })
        .select('receiptNumber')
        .session(session)
        .lean();

      if (existingBase?.receiptNumber) {
        const baseNumber = existingBase.receiptNumber.replace(/\.[a-z]+$/, '');
        // Guard against any pre-existing sub-bill number collision
        for (let attempt = 0; attempt < 20; attempt += 1) {
          const candidate = await generateSubBillReceiptNumber(baseNumber, session);
          const taken = await ReceiptModel.exists({ receiptNumber: candidate }).session(session);
          if (!taken) return candidate;
        }
      }
    }
  }

  return generateReceiptNumber(cleanPrefix, timeZone, session, now);
}

export async function createReceipt(input: any, actor: AuthUserContext, requestId: string) {
  const idempotencyKey = input.idempotencyKey;
  // Run idempotency check and authoritative service/price calculation concurrently
  const [existing, calcBundle] = await Promise.all([
    idempotencyKey ? ReceiptModel.findOne({ idempotencyKey }).lean() : Promise.resolve(null),
    resolveAuthoritativeReceiptCalculation(input, actor),
  ]);
  if (existing) {
    return { receipt: toFastReceiptDTO(existing), idempotentReplay: true };
  }

  const { settings, items, calc } = calcBundle;

  const initialCustomerSnapshot = {
    customerCode: '',
    name: input.walkInCustomer?.name?.trim() || 'Walk-in Customer',
    businessName: '',
    address: input.walkInCustomer?.address?.trim() || '',
    phone: input.walkInCustomer?.phone?.trim() || '',
    email: input.walkInCustomer?.email?.trim() || '',
  };

  const payments = input.saveAsDraft ? [] : (input.payments ?? []);
  const totalInitialPayment = payments.reduce(
    (sum: number, p: { amountInPaise: number }) => sum + p.amountInPaise,
    0,
  );
  if (totalInitialPayment > calc.grandTotalInPaise) {
    throw new BadRequestError(
      'Total payment amount cannot exceed the receipt grand total.',
      undefined,
      'OVERPAYMENT_BLOCKED',
    );
  }

  const shopSnapshot = {
    shopName: settings.shopName,
    address: settings.address,
    phone: settings.phone,
    email: settings.email,
    optionalGSTIN: settings.optionalGSTIN,
    receiptLogo: settings.receiptLogo,
    footerMessage: settings.footerMessage,
    paperWidth: settings.paperWidth,
    receiptFieldConfiguration: settings.receiptFieldConfiguration,
  };

  const salespersonSnapshot = {
    id: actor.id,
    name: actor.name,
    username: actor.username,
  };

  const defaultDueDate =
    input.dueDate
      ? new Date(input.dueDate)
      : settings.defaultDueDays > 0
        ? new Date(Date.now() + settings.defaultDueDays * 86400000)
        : null;

  const createdReceipt = await withTransaction(async (session) => {
    const now = new Date();
    const isFinalized = !input.saveAsDraft;

    let customerId = null;
    let customerSnapshot = initialCustomerSnapshot;

    // 1. Run all session-scoped operations sequentially (MongoDB ClientSession forbids concurrent
    //    operations inside a transaction and can otherwise trigger WriteConflict retries).
    const receiptId = new mongoose.Types.ObjectId();
    if (input.customerId) {
      const cust = await CustomerModel.findById(toObjectId(input.customerId, 'customerId'))
        .session(session)
        .lean();
      if (!cust) throw new NotFoundError('Selected customer not found.');
      customerId = cust._id;
      customerSnapshot = {
        customerCode: cust.customerCode,
        name: cust.name,
        businessName: cust.businessName,
        address: cust.address,
        phone: cust.phone,
        email: cust.email,
      };
    } else if (isFinalized && input.walkInCustomer?.name?.trim()) {
      const matched = await resolveOrCreateCustomerInSession(input.walkInCustomer, session);
      if (matched) {
        customerId = matched._id;
        customerSnapshot = {
          customerCode: matched.customerCode,
          name: matched.name,
          businessName: matched.businessName,
          address: input.walkInCustomer.address?.trim() || matched.address,
          phone: input.walkInCustomer.phone?.trim() || matched.phone,
          email: matched.email,
        };
      }
    }

    const receiptNumber = isFinalized
      ? await allocateReceiptNumberForCustomer(
          customerId,
          settings.receiptPrefix,
          settings.timezone,
          settings.financialYearStartMonth,
          session,
          now,
        )
      : null;

    // Single atomic counter bump for all split payments instead of N round-trips
    const paymentNumbers =
      isFinalized && payments.length > 0
        ? await generatePaymentNumbers(
            payments.length,
            settings.timezone,
            session,
            payments[0]?.receivedAt ? new Date(payments[0].receivedAt) : now,
          )
        : ([] as string[]);

    const initialDue = calculateDueInPaise(calc.grandTotalInPaise, totalInitialPayment, 0);
    const initialPaymentStatus = derivePaymentStatus(calc.grandTotalInPaise, totalInitialPayment, 0);

    // 2. Build all financial docs upfront and write them in ONE parallel batch inside the ACID transaction
    const paymentDocs =
      isFinalized && payments.length > 0
        ? payments.map((p: any, idx: number) => ({
            _id: new mongoose.Types.ObjectId(),
            paymentNumber: paymentNumbers[idx],
            customerId: customerId ? toObjectId(String(customerId), 'customerId') : null,
            amountInPaise: p.amountInPaise,
            refundedAmountInPaise: 0,
            paymentMethod: String(p.paymentMethod).trim().toUpperCase(),
            transactionReference: p.transactionReference?.trim() ?? '',
            transactionStatus: PAYMENT_TRANSACTION_STATUS.SUCCESS,
            notes: p.notes?.trim() || `Initial payment for ${receiptNumber}`,
            recordedBy: toObjectId(actor.id),
            receivedAt: p.receivedAt ? new Date(p.receivedAt) : now,
          }))
        : [];

    const allocationDocs = paymentDocs.map((p: any) => ({
      paymentId: p._id,
      receiptId,
      amountInPaise: p.amountInPaise,
    }));

    const ledgerDocs: any[] = [];
    if (isFinalized && customerId) {
      ledgerDocs.push({
        customerId,
        receiptId,
        transactionType: LEDGER_TRANSACTION_TYPES.SALE,
        referenceNumber: receiptNumber!,
        description: `Hallmarking sales receipt (${items.length} item${items.length === 1 ? '' : 's'})`,
        debitInPaise: calc.grandTotalInPaise,
        creditInPaise: 0,
        transactionDate: now,
        recordedBy: toObjectId(actor.id),
      });
      for (const p of paymentDocs) {
        ledgerDocs.push({
          customerId,
          paymentId: p._id,
          receiptId,
          transactionType: LEDGER_TRANSACTION_TYPES.PAYMENT,
          referenceNumber: p.paymentNumber,
          description: `Payment received via ${p.paymentMethod}${p.transactionReference ? ` (Ref: ${p.transactionReference})` : ''}`,
          debitInPaise: 0,
          creditInPaise: p.amountInPaise,
          transactionDate: p.receivedAt,
          recordedBy: toObjectId(actor.id),
        });
      }
    }

    const [createdDoc] = await ReceiptModel.create(
      [
        {
          _id: receiptId,
          receiptNumber,
          customerId,
          customerSnapshot,
          shopSnapshot,
          salespersonSnapshot,
          items,
          subtotalInPaise: calc.subtotalInPaise,
          itemDiscountTotalInPaise: calc.itemDiscountTotalInPaise,
          overallDiscountType: input.overallDiscount?.type ?? null,
          overallDiscountValue: input.overallDiscount?.value ?? 0,
          overallDiscountInPaise: calc.overallDiscountInPaise,
          discountInPaise: calc.discountInPaise,
          taxInPaise: calc.taxInPaise,
          grandTotalInPaise: calc.grandTotalInPaise,
          paidAmountInPaise: totalInitialPayment,
          creditAdjustmentInPaise: 0,
          dueAmountInPaise: initialDue,
          paymentStatus: initialPaymentStatus,
          receiptStatus: isFinalized ? RECEIPT_STATUS.FINALIZED : RECEIPT_STATUS.DRAFT,
          dueDate: defaultDueDate,
          customerReference: input.customerReference ?? '',
          notes: input.notes ?? '',
          createdBy: toObjectId(actor.id),
          finalizedAt: isFinalized ? now : null,
          ...(idempotencyKey ? { idempotencyKey } : {}),
        },
      ],
      { session },
    );

    if (paymentDocs.length > 0) {
      await PaymentModel.insertMany(paymentDocs, { session });
      await PaymentAllocationModel.insertMany(allocationDocs, { session });
    }
    if (ledgerDocs.length > 0) {
      await LedgerEntryModel.insertMany(ledgerDocs, { session });
    }

    return createdDoc.toObject() as unknown as IReceipt;
  });

  // Fire audit logs asynchronously AFTER commit so they never slow down Save & Print or hold DB locks
  void recordAudit({
    userId: actor.id,
    userSnapshot: actor.username,
    action: !input.saveAsDraft ? 'RECEIPT_FINALIZED' : 'RECEIPT_DRAFT_CREATED',
    entityType: 'Receipt',
    entityId: String(createdReceipt._id),
    changes: {
      receiptNumber: createdReceipt.receiptNumber,
      grandTotalInPaise: calc.grandTotalInPaise,
      itemsCount: items.length,
      initialPaymentInPaise: totalInitialPayment,
    },
    requestId,
  });

  return { receipt: toFastReceiptDTO(createdReceipt), idempotentReplay: false };
}

export async function updateDraftReceipt(
  receiptId: string,
  input: any,
  actor: AuthUserContext,
  requestId: string,
) {
  const existing = await ReceiptModel.findById(toObjectId(receiptId, 'receipt id'));
  if (!existing) throw new NotFoundError('Receipt not found.');
  if (existing.receiptStatus !== RECEIPT_STATUS.DRAFT) {
    throw new BadRequestError('Only draft receipts can be edited.');
  }
  if (
    actor.role !== USER_ROLES.OWNER &&
    !hasPermission(actor, PERMISSIONS.RECEIPTS_VIEW_ALL) &&
    String(existing.createdBy) !== actor.id
  ) {
    throw new ForbiddenError('You can only edit your own draft receipts.');
  }

  const { items, calc } = await resolveAuthoritativeReceiptCalculation(input, actor);

  if (input.customerId) {
    const cust = await CustomerModel.findById(toObjectId(input.customerId, 'customerId')).lean();
    if (!cust) throw new NotFoundError('Customer not found.');
    existing.customerId = cust._id;
    existing.customerSnapshot = {
      customerCode: cust.customerCode,
      name: cust.name,
      businessName: cust.businessName,
      address: cust.address,
      phone: cust.phone,
      email: cust.email,
    };
  } else if (input.walkInCustomer) {
    existing.customerId = null;
    existing.customerSnapshot = {
      customerCode: '',
      name: input.walkInCustomer.name || 'Walk-in Customer',
      businessName: '',
      address: input.walkInCustomer.address || '',
      phone: input.walkInCustomer.phone || '',
      email: input.walkInCustomer.email || '',
    };
  }

  existing.items = items as any;
  existing.subtotalInPaise = calc.subtotalInPaise;
  existing.itemDiscountTotalInPaise = calc.itemDiscountTotalInPaise;
  existing.overallDiscountType = input.overallDiscount?.type ?? null;
  existing.overallDiscountValue = input.overallDiscount?.value ?? 0;
  existing.overallDiscountInPaise = calc.overallDiscountInPaise;
  existing.discountInPaise = calc.discountInPaise;
  existing.taxInPaise = calc.taxInPaise;
  existing.grandTotalInPaise = calc.grandTotalInPaise;
  existing.dueAmountInPaise = calc.grandTotalInPaise;
  existing.paymentStatus =
    calc.grandTotalInPaise === 0 ? PAYMENT_STATUS.PAID : PAYMENT_STATUS.UNPAID;
  if (input.notes !== undefined) existing.notes = input.notes;
  if (input.customerReference !== undefined) existing.customerReference = input.customerReference;
  if (input.dueDate !== undefined) {
    existing.dueDate = input.dueDate ? new Date(input.dueDate) : null;
  }

  await existing.save();

  await recordAudit({
    userId: actor.id,
    userSnapshot: actor.username,
    action: 'RECEIPT_DRAFT_UPDATED',
    entityType: 'Receipt',
    entityId: String(existing._id),
    changes: { grandTotalInPaise: calc.grandTotalInPaise },
    requestId,
  });

  return toReceiptDTO(existing.toObject());
}

export async function finalizeDraftReceipt(
  receiptId: string,
  payments: Array<{ amountInPaise: number; paymentMethod: string; transactionReference?: string; notes?: string }>,
  actor: AuthUserContext,
  requestId: string,
) {
  const settings = await getOrCreateShopSettings();
  return withTransaction(async (session) => {
    const receipt = await ReceiptModel.findById(toObjectId(receiptId, 'receipt id')).session(session);
    if (!receipt) throw new NotFoundError('Receipt not found.');
    if (receipt.receiptStatus !== RECEIPT_STATUS.DRAFT) {
      throw new BadRequestError('Only draft receipts can be finalized.');
    }

    const totalInitialPayment = payments.reduce((s, p) => s + p.amountInPaise, 0);
    if (totalInitialPayment > receipt.grandTotalInPaise) {
      throw new BadRequestError('Payment exceeds receipt grand total.');
    }

    const now = new Date();

    if (!receipt.customerId && receipt.customerSnapshot?.name?.trim()) {
      const matched = await resolveOrCreateCustomerInSession(receipt.customerSnapshot, session);
      if (matched) {
        receipt.customerId = matched._id;
        receipt.customerSnapshot = {
          customerCode: matched.customerCode,
          name: matched.name,
          businessName: matched.businessName,
          address: receipt.customerSnapshot.address?.trim() || matched.address,
          phone: receipt.customerSnapshot.phone?.trim() || matched.phone,
          email: matched.email,
        };
      }
    }

    const receiptNumber = await allocateReceiptNumberForCustomer(
      receipt.customerId ?? null,
      settings.receiptPrefix,
      settings.timezone,
      settings.financialYearStartMonth,
      session,
      now,
    );

    receipt.receiptNumber = receiptNumber;
    receipt.receiptStatus = RECEIPT_STATUS.FINALIZED;
    receipt.finalizedAt = now;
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

    if (receipt.customerId) {
      await LedgerEntryModel.create(
        [
          {
            customerId: receipt.customerId,
            receiptId: receipt._id,
            transactionType: LEDGER_TRANSACTION_TYPES.SALE,
            referenceNumber: receiptNumber,
            description: `Hallmarking sales receipt (${receipt.items.length} item${receipt.items.length === 1 ? '' : 's'})`,
            debitInPaise: receipt.grandTotalInPaise,
            creditInPaise: 0,
            transactionDate: now,
            recordedBy: toObjectId(actor.id),
          },
        ],
        { session },
      );
    }

    for (const p of payments) {
      await recordPaymentWithinSession(
        {
          customerId: receipt.customerId ? String(receipt.customerId) : null,
          amountInPaise: p.amountInPaise,
          paymentMethod: p.paymentMethod,
          transactionReference: p.transactionReference,
          notes: p.notes || `Payment for ${receiptNumber}`,
          receivedAt: now,
          allocations: [{ receiptId: String(receipt._id), amountInPaise: p.amountInPaise }],
          recordedBy: actor.id,
          recordedByUsername: actor.username,
          requestId,
        },
        session,
      );
    }

    await recordAudit({
      userId: actor.id,
      userSnapshot: actor.username,
      action: 'RECEIPT_FINALIZED',
      entityType: 'Receipt',
      entityId: String(receipt._id),
      changes: { receiptNumber, grandTotalInPaise: receipt.grandTotalInPaise },
      requestId,
      session,
    });

    const refreshed = await ReceiptModel.findById(receipt._id).session(session).lean();
    return toReceiptDTO(refreshed);
  });
}

export async function voidReceipt(
  receiptId: string,
  reason: string,
  actor: AuthUserContext,
  requestId: string,
) {
  return withTransaction(async (session) => {
    const receipt = await ReceiptModel.findById(toObjectId(receiptId, 'receipt id')).session(session);
    if (!receipt) throw new NotFoundError('Receipt not found.');
    if (receipt.receiptStatus === RECEIPT_STATUS.VOID) {
      throw new BadRequestError('Receipt is already voided.');
    }
    if (receipt.receiptStatus === RECEIPT_STATUS.FINALIZED && receipt.paidAmountInPaise > 0) {
      throw new ConflictError(
        'This receipt has recorded payments. Refund or reverse its payments before voiding.',
        'VOID_BLOCKED_HAS_PAYMENTS',
      );
    }

    const wasFinalized = receipt.receiptStatus === RECEIPT_STATUS.FINALIZED;
    receipt.receiptStatus = RECEIPT_STATUS.VOID;
    receipt.dueAmountInPaise = 0;
    receipt.voidedAt = new Date();
    receipt.voidReason = reason;
    receipt.voidedBy = toObjectId(actor.id);
    await receipt.save({ session });

    if (wasFinalized && receipt.customerId) {
      await LedgerEntryModel.create(
        [
          {
            customerId: receipt.customerId,
            receiptId: receipt._id,
            transactionType: LEDGER_TRANSACTION_TYPES.REVERSAL,
            referenceNumber: receipt.receiptNumber ?? '',
            description: `Receipt voided: ${reason}`,
            debitInPaise: 0,
            creditInPaise: receipt.grandTotalInPaise,
            transactionDate: new Date(),
            recordedBy: toObjectId(actor.id),
          },
        ],
        { session },
      );
    }

    await recordAudit({
      userId: actor.id,
      userSnapshot: actor.username,
      action: 'RECEIPT_VOIDED',
      entityType: 'Receipt',
      entityId: String(receipt._id),
      changes: { receiptNumber: receipt.receiptNumber, reason },
      requestId,
      session,
    });

    return toReceiptDTO(receipt.toObject());
  });
}

export async function getReceiptPaymentAllocations(receiptId: string) {
  const allocations = await PaymentAllocationModel.find({
    receiptId: toObjectId(receiptId, 'receipt id'),
  })
    .populate({
      path: 'paymentId',
      populate: { path: 'recordedBy', select: 'name username' },
    })
    .sort({ createdAt: -1 })
    .lean();

  return allocations.map((a: any) => ({
    allocationId: String(a._id),
    paymentId: String(a.paymentId?._id ?? a.paymentId),
    paymentNumber: a.paymentId?.paymentNumber ?? '',
    amountInPaise: a.amountInPaise,
    paymentMethod: a.paymentId?.paymentMethod ?? '',
    transactionReference: a.paymentId?.transactionReference ?? '',
    transactionStatus: a.paymentId?.transactionStatus ?? '',
    recordedByName: a.paymentId?.recordedBy?.name ?? '',
    receivedAt: a.paymentId?.receivedAt ? new Date(a.paymentId.receivedAt).toISOString() : null,
    reversedAt: a.reversedAt ? new Date(a.reversedAt).toISOString() : null,
  }));
}

/**
 * Owner-authorized atomic receipt edit (supports both finalized and draft receipts).
 * Preserves receiptNumber & finalizedAt, recalculates totals strictly on the server,
 * reconciles customer/payment/ledger links inside one MongoDB transaction, and audits changes.
 */
export async function updateReceiptAtomically(
  receiptId: string,
  input: any,
  actor: AuthUserContext,
  requestId: string,
) {
  const { settings, items, calc } = await resolveAuthoritativeReceiptCalculation(input, actor);

  let auditPayload: {
    id: string;
    receiptNumber: string | null;
    prevCustomerName: string;
    nextCustomerName: string;
    prevGrandTotal: number;
    newPaymentTotalInPaise: number;
  } | null = null;

  const updatedDto = await withTransaction(async (session) => {
    const id = toObjectId(receiptId, 'receipt id');
    const existing = await ReceiptModel.findById(id).session(session);
    if (!existing) throw new NotFoundError('Receipt not found.');
    if (existing.receiptStatus === RECEIPT_STATUS.VOID) {
      throw new BadRequestError('Voided receipts cannot be edited.');
    }

    const alreadyPaid = existing.paidAmountInPaise ?? 0;
    const creditAdj = existing.creditAdjustmentInPaise ?? 0;
    if (existing.receiptStatus === RECEIPT_STATUS.FINALIZED && calc.grandTotalInPaise < alreadyPaid + creditAdj) {
      throw new BadRequestError(
        `New total (₹${(calc.grandTotalInPaise / 100).toFixed(2)}) cannot be less than already paid amount (₹${((alreadyPaid + creditAdj) / 100).toFixed(2)}). Refund the excess payment first.`,
      );
    }

    const newPayments =
      existing.receiptStatus === RECEIPT_STATUS.FINALIZED
        ? (input.payments ?? []).filter((p: any) => p.amountInPaise > 0)
        : [];
    const newPaymentTotalInPaise = newPayments.reduce(
      (sum: number, p: { amountInPaise: number }) => sum + p.amountInPaise,
      0,
    );
    if (
      existing.receiptStatus === RECEIPT_STATUS.FINALIZED &&
      alreadyPaid + creditAdj + newPaymentTotalInPaise > calc.grandTotalInPaise
    ) {
      throw new BadRequestError(
        'Total payment amount cannot exceed the updated receipt grand total.',
        undefined,
        'OVERPAYMENT_BLOCKED',
      );
    }
    const nextPaidAmount = alreadyPaid + newPaymentTotalInPaise;

    const prevCustomerId = existing.customerId ? String(existing.customerId) : null;
    const prevGrandTotal = existing.grandTotalInPaise;
    const prevCustomerName = existing.customerSnapshot?.name ?? '';

    let nextCustomerId = existing.customerId;
    let nextCustomerSnapshot = {
      customerCode: existing.customerSnapshot?.customerCode ?? '',
      name: input.walkInCustomer?.name?.trim() || existing.customerSnapshot?.name || 'Walk-in Customer',
      businessName: existing.customerSnapshot?.businessName ?? '',
      address: input.walkInCustomer?.address !== undefined ? input.walkInCustomer.address.trim() : (existing.customerSnapshot?.address ?? ''),
      phone: input.walkInCustomer?.phone !== undefined ? input.walkInCustomer.phone.trim() : (existing.customerSnapshot?.phone ?? ''),
      email: input.walkInCustomer?.email !== undefined ? input.walkInCustomer.email.trim() : (existing.customerSnapshot?.email ?? ''),
    };

    if (input.customerId) {
      const cust = await CustomerModel.findById(toObjectId(input.customerId, 'customerId'))
        .session(session)
        .lean();
      if (!cust) throw new NotFoundError('Selected customer not found.');
      nextCustomerId = cust._id;
      nextCustomerSnapshot = {
        customerCode: cust.customerCode,
        name: cust.name,
        businessName: cust.businessName,
        address: cust.address,
        phone: cust.phone,
        email: cust.email,
      };
    } else if (existing.receiptStatus === RECEIPT_STATUS.FINALIZED && input.walkInCustomer?.name?.trim()) {
      const matched = await resolveOrCreateCustomerInSession(input.walkInCustomer, session);
      if (matched) {
        nextCustomerId = matched._id;
        nextCustomerSnapshot = {
          customerCode: matched.customerCode,
          name: matched.name,
          businessName: matched.businessName,
          address: input.walkInCustomer.address?.trim() || matched.address,
          phone: input.walkInCustomer.phone?.trim() || matched.phone,
          email: matched.email,
        };
      } else {
        nextCustomerId = null;
        nextCustomerSnapshot.customerCode = '';
      }
    }

    const nextCustomerIdStr = nextCustomerId ? String(nextCustomerId) : null;
    const customerChanged = prevCustomerId !== nextCustomerIdStr;

    existing.customerId = nextCustomerId;
    existing.customerSnapshot = nextCustomerSnapshot;
    existing.items = items as any;
    existing.subtotalInPaise = calc.subtotalInPaise;
    existing.itemDiscountTotalInPaise = calc.itemDiscountTotalInPaise;
    existing.overallDiscountType = input.overallDiscount?.type ?? null;
    existing.overallDiscountValue = input.overallDiscount?.value ?? 0;
    existing.overallDiscountInPaise = calc.overallDiscountInPaise;
    existing.discountInPaise = calc.discountInPaise;
    existing.taxInPaise = calc.taxInPaise;
    existing.grandTotalInPaise = calc.grandTotalInPaise;
    existing.paidAmountInPaise = nextPaidAmount;
    existing.dueAmountInPaise = calculateDueInPaise(calc.grandTotalInPaise, nextPaidAmount, creditAdj);
    existing.paymentStatus = derivePaymentStatus(calc.grandTotalInPaise, nextPaidAmount, creditAdj);
    if (input.dueDate !== undefined) {
      existing.dueDate = input.dueDate ? new Date(input.dueDate) : null;
    }
    if (input.notes !== undefined) existing.notes = input.notes;
    if (input.customerReference !== undefined) existing.customerReference = input.customerReference;
    await existing.save({ session });

    if (existing.receiptStatus === RECEIPT_STATUS.FINALIZED) {
      // Update or recreate SALE ledger entry so running balance matches new grand total
      if (nextCustomerId) {
        const saleUpdated = await LedgerEntryModel.findOneAndUpdate(
          { receiptId: id, transactionType: LEDGER_TRANSACTION_TYPES.SALE },
          {
            $set: {
              customerId: nextCustomerId,
              debitInPaise: calc.grandTotalInPaise,
              description: `Hallmarking sales receipt (${items.length} item${items.length === 1 ? '' : 's'})`,
            },
          },
          { session },
        );
        if (!saleUpdated) {
          await LedgerEntryModel.create(
            [
              {
                customerId: nextCustomerId,
                receiptId: id,
                transactionType: LEDGER_TRANSACTION_TYPES.SALE,
                referenceNumber: existing.receiptNumber ?? '',
                description: `Hallmarking sales receipt (${items.length} item${items.length === 1 ? '' : 's'})`,
                debitInPaise: calc.grandTotalInPaise,
                creditInPaise: 0,
                transactionDate: existing.finalizedAt ?? existing.createdAt,
                recordedBy: toObjectId(actor.id),
              },
            ],
            { session },
          );
        }
      } else {
        await LedgerEntryModel.deleteMany(
          { receiptId: id, transactionType: LEDGER_TRANSACTION_TYPES.SALE },
          { session },
        );
      }

      // If customer changed, move sole linked payments & their PAYMENT ledger entries cleanly
      if (customerChanged) {
        const allocations = await PaymentAllocationModel.find({ receiptId: id }).session(session).lean();
        for (const alloc of allocations) {
          const otherAllocs = await PaymentAllocationModel.countDocuments({
            paymentId: alloc.paymentId,
            receiptId: { $ne: id },
          }).session(session);
          if (otherAllocs === 0) {
            await PaymentModel.updateOne(
              { _id: alloc.paymentId },
              { $set: { customerId: nextCustomerId } },
              { session },
            );
            if (nextCustomerId) {
              await LedgerEntryModel.updateMany(
                { paymentId: alloc.paymentId },
                { $set: { customerId: nextCustomerId } },
                { session },
              );
            } else {
              await LedgerEntryModel.deleteMany({ paymentId: alloc.paymentId }, { session });
            }
          }
        }

        // Remove previous customer if this edit left them completely orphaned
        if (prevCustomerId) {
          const oldCustObjId = toObjectId(prevCustomerId);
          const remR = await ReceiptModel.countDocuments({ customerId: oldCustObjId }).session(session);
          if (remR === 0) {
            const remP = await PaymentModel.countDocuments({ customerId: oldCustObjId }).session(session);
            if (remP === 0) {
              const remL = await LedgerEntryModel.countDocuments({ customerId: oldCustObjId }).session(session);
              if (remL === 0) {
                await CustomerModel.deleteOne({ _id: oldCustObjId }, { session });
              }
            }
          }
        }
      }

      // Record any new full or split payments submitted inside the Edit Receipt modal
      if (newPayments.length > 0) {
        const now = new Date();
        const paymentNumbers = await generatePaymentNumbers(
          newPayments.length,
          settings.timezone,
          session,
          now,
        );
        const paymentDocs = newPayments.map((p: any, idx: number) => ({
          _id: new mongoose.Types.ObjectId(),
          paymentNumber: paymentNumbers[idx],
          customerId: nextCustomerId ? toObjectId(String(nextCustomerId), 'customerId') : null,
          amountInPaise: p.amountInPaise,
          refundedAmountInPaise: 0,
          paymentMethod: String(p.paymentMethod).trim().toUpperCase(),
          transactionReference: p.transactionReference?.trim() ?? '',
          transactionStatus: PAYMENT_TRANSACTION_STATUS.SUCCESS,
          notes: p.notes?.trim() || `Payment for ${existing.receiptNumber ?? ''}`,
          recordedBy: toObjectId(actor.id),
          receivedAt: p.receivedAt ? new Date(p.receivedAt) : now,
        }));
        const allocationDocs = paymentDocs.map((p: any) => ({
          paymentId: p._id,
          receiptId: id,
          amountInPaise: p.amountInPaise,
        }));
        await PaymentModel.insertMany(paymentDocs, { session });
        await PaymentAllocationModel.insertMany(allocationDocs, { session });

        if (nextCustomerId) {
          const ledgerDocs = paymentDocs.map((p: any) => ({
            customerId: nextCustomerId,
            paymentId: p._id,
            receiptId: id,
            transactionType: LEDGER_TRANSACTION_TYPES.PAYMENT,
            referenceNumber: p.paymentNumber,
            description: `Payment received via ${p.paymentMethod}${p.transactionReference ? ` (Ref: ${p.transactionReference})` : ''}`,
            debitInPaise: 0,
            creditInPaise: p.amountInPaise,
            transactionDate: p.receivedAt,
            recordedBy: toObjectId(actor.id),
          }));
          await LedgerEntryModel.insertMany(ledgerDocs, { session });
        }
      }
    }

    auditPayload = {
      id: String(id),
      receiptNumber: existing.receiptNumber,
      prevCustomerName,
      nextCustomerName: nextCustomerSnapshot.name,
      prevGrandTotal,
      newPaymentTotalInPaise,
    };

    return toFastReceiptDTO(existing.toObject());
  });

  // Fire audit log asynchronously after commit so Update & Print responds immediately
  if (auditPayload) {
    const info = auditPayload as {
      id: string;
      receiptNumber: string | null;
      prevCustomerName: string;
      nextCustomerName: string;
      prevGrandTotal: number;
      newPaymentTotalInPaise: number;
    };
    void recordAudit({
      userId: actor.id,
      userSnapshot: actor.username,
      action: 'RECEIPT_EDITED',
      entityType: 'Receipt',
      entityId: info.id,
      changes: {
        receiptNumber: info.receiptNumber,
        previousCustomerName: info.prevCustomerName,
        newCustomerName: info.nextCustomerName,
        previousGrandTotalInPaise: info.prevGrandTotal,
        newGrandTotalInPaise: calc.grandTotalInPaise,
        newPaymentTotalInPaise: info.newPaymentTotalInPaise,
        itemsCount: items.length,
      },
      requestId,
    });
  }

  return updatedDto;
}

/**
 * Owner-authorized atomic receipt deletion.
 * Cleans up linked PaymentAllocations, sole Payments, FinancialAdjustments, and LedgerEntries
 * inside a single MongoDB ACID transaction so dashboards & ledgers stay 100% reconciled.
 * Writes an immutable AuditLog record preserving the deleted receipt metadata.
 */
export async function deleteReceiptAtomically(
  receiptId: string,
  actor: AuthUserContext,
  requestId: string,
) {
  const { FinancialAdjustmentModel, PaymentModel } = await import('../../database/models/index.js');

  return withTransaction(async (session) => {
    const id = toObjectId(receiptId, 'receipt id');
    const receipt = await ReceiptModel.findById(id).session(session);
    if (!receipt) throw new NotFoundError('Receipt not found.');

    const allocations = await PaymentAllocationModel.find({ receiptId: id }).session(session);
    const affectedPaymentIds = [...new Set(allocations.map((a) => String(a.paymentId)))];

    await PaymentAllocationModel.deleteMany({ receiptId: id }, { session });

    const deletedPaymentIds: string[] = [];
    for (const pid of affectedPaymentIds) {
      const remainingAllocs = await PaymentAllocationModel.countDocuments({
        paymentId: toObjectId(pid),
      }).session(session);
      if (remainingAllocs === 0) {
        await PaymentModel.deleteOne({ _id: toObjectId(pid) }, { session });
        await LedgerEntryModel.deleteMany({ paymentId: toObjectId(pid) }, { session });
        await FinancialAdjustmentModel.deleteMany({ paymentId: toObjectId(pid) }, { session });
        deletedPaymentIds.push(pid);
      } else {
        const removedSum = allocations
          .filter((a) => String(a.paymentId) === pid && !a.reversedAt)
          .reduce((sum, a) => sum + a.amountInPaise, 0);
        if (removedSum > 0) {
          await PaymentModel.updateOne(
            { _id: toObjectId(pid) },
            { $inc: { amountInPaise: -removedSum } },
            { session },
          );
        }
      }
    }

    await LedgerEntryModel.deleteMany({ receiptId: id }, { session });
    await FinancialAdjustmentModel.deleteMany({ receiptId: id }, { session });
    await ReceiptModel.deleteOne({ _id: id }, { session });

    // Clean up orphaned Customer record if this deleted receipt was their only activity.
    let deletedOrphanCustomer = false;
    if (receipt.customerId) {
      const custId = receipt.customerId;
      const [remainingReceipts, remainingPayments, remainingLedger] = await Promise.all([
        ReceiptModel.countDocuments({ customerId: custId }).session(session),
        PaymentModel.countDocuments({ customerId: custId }).session(session),
        LedgerEntryModel.countDocuments({ customerId: custId }).session(session),
      ]);
      if (remainingReceipts === 0 && remainingPayments === 0 && remainingLedger === 0) {
        const delRes = await CustomerModel.deleteOne({ _id: custId }, { session });
        deletedOrphanCustomer = delRes.deletedCount > 0;
      }
    }

    await recordAudit({
      userId: actor.id,
      userSnapshot: actor.username,
      action: 'RECEIPT_DELETED',
      entityType: 'Receipt',
      entityId: String(id),
      changes: {
        receiptNumber: receipt.receiptNumber,
        customerName: receipt.customerSnapshot?.name,
        grandTotalInPaise: receipt.grandTotalInPaise,
        paidAmountInPaise: receipt.paidAmountInPaise,
        receiptStatus: receipt.receiptStatus,
        deletedPaymentsCount: deletedPaymentIds.length,
        deletedOrphanCustomer,
      },
      requestId,
      session,
    });

    return {
      deleted: true,
      id: String(id),
      receiptNumber: receipt.receiptNumber,
      deletedPaymentsCount: deletedPaymentIds.length,
      deletedOrphanCustomer,
    };
  });
}
