import mongoose, { Schema, type Document, type Types } from 'mongoose';
import {
  ADJUSTMENT_TYPES,
  ALL_PERMISSIONS,
  DASHBOARD_PERIOD_PRESETS,
  DEFAULT_PAYMENT_METHODS,
  LEDGER_TRANSACTION_TYPES,
  PAPER_WIDTHS,
  PAYMENT_STATUS,
  PAYMENT_TRANSACTION_STATUS,
  RECEIPT_STATUS,
  USER_ROLES,
  type AdjustmentType,
  type DashboardPeriodPreset,
  type LedgerTransactionType,
  type PaperWidth,
  type PaymentStatus,
  type PaymentTransactionStatus,
  type Permission,
  type ReceiptStatus,
  type UserRole,
} from '@shree-ram/shared';

// ---------- User ----------
export interface IUser extends Document {
  name: string;
  username: string;
  email: string;
  phone: string;
  passwordHash: string;
  role: UserRole;
  permissions: Permission[];
  isActive: boolean;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  totpSecretEncrypted?: string;
  totpPendingSecretEncrypted?: string;
  recoveryCodeHashes: string[];
  failedLoginAttempts: number;
  lockedUntil?: Date | null;
  lastLoginAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 50 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 160 },
    phone: { type: String, default: '', trim: true, maxlength: 24 },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: Object.values(USER_ROLES), required: true, default: USER_ROLES.EMPLOYEE },
    permissions: [{ type: String, enum: ALL_PERMISSIONS }],
    isActive: { type: Boolean, default: true, index: true },
    mustChangePassword: { type: Boolean, default: false },
    totpEnabled: { type: Boolean, default: false },
    totpSecretEncrypted: { type: String, select: false },
    totpPendingSecretEncrypted: { type: String, select: false },
    recoveryCodeHashes: [{ type: String }],
    failedLoginAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true },
);

UserSchema.index({ role: 1, isActive: 1 });

// ---------- RefreshSession ----------
export interface IRefreshSession extends Document {
  userId: Types.ObjectId;
  tokenHash: string;
  tokenFamily: string;
  userAgent: string;
  ipAddress: string;
  expiresAt: Date;
  revokedAt?: Date | null;
  revokedReason?: string;
  replacedByTokenHash?: string;
  lastUsedAt: Date;
  createdAt: Date;
}

const RefreshSessionSchema = new Schema<IRefreshSession>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    tokenFamily: { type: String, required: true, index: true },
    userAgent: { type: String, default: '', maxlength: 300 },
    ipAddress: { type: String, default: '', maxlength: 80 },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: '' },
    replacedByTokenHash: { type: String },
    lastUsedAt: { type: Date, default: Date.now },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

RefreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
RefreshSessionSchema.index({ userId: 1, revokedAt: 1 });

// ---------- PasswordResetToken ----------
export interface IPasswordResetToken extends Document {
  userId: Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  usedAt?: Date | null;
  createdAt: Date;
}

const PasswordResetTokenSchema = new Schema<IPasswordResetToken>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
PasswordResetTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// ---------- Category ----------
export interface ICategory extends Document {
  name: string;
  code: string;
  description: string;
  parentCategoryId?: Types.ObjectId | null;
  icon: string;
  color: string;
  displayOrder: number;
  isActive: boolean;
  archivedAt?: Date | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const CategorySchema = new Schema<ICategory>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 24 },
    description: { type: String, default: '', trim: true, maxlength: 300 },
    parentCategoryId: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
    icon: { type: String, default: 'Layers', maxlength: 40 },
    color: { type: String, default: '#0F172A', maxlength: 10 },
    displayOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true, index: true },
    archivedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

CategorySchema.index({ name: 1, parentCategoryId: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
CategorySchema.index({ displayOrder: 1, name: 1 });

// ---------- Service ----------
export interface IService extends Document {
  name: string;
  code: string;
  categoryId: Types.ObjectId;
  description: string;
  priceInPaise: number;
  billingUnit: string;
  minimumQuantity: number;
  maximumQuantity?: number | null;
  allowDecimalQuantity: boolean;
  taxConfiguration: {
    enabled: boolean;
    label: string;
    rateBps: number;
  };
  isActive: boolean;
  archivedAt?: Date | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const ServiceSchema = new Schema<IService>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 30 },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
    description: { type: String, default: '', trim: true, maxlength: 300 },
    priceInPaise: { type: Number, required: true, min: 0 },
    billingUnit: { type: String, required: true, default: 'Piece', trim: true, maxlength: 30 },
    minimumQuantity: { type: Number, default: 1, min: 0.001 },
    maximumQuantity: { type: Number, default: null },
    allowDecimalQuantity: { type: Boolean, default: false },
    taxConfiguration: {
      enabled: { type: Boolean, default: false },
      label: { type: String, default: 'GST', maxlength: 30 },
      rateBps: { type: Number, default: 0, min: 0, max: 10000 },
    },
    isActive: { type: Boolean, default: true, index: true },
    archivedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

ServiceSchema.index({ categoryId: 1, isActive: 1, name: 1 });

// ---------- ServicePriceHistory ----------
export interface IServicePriceHistory extends Document {
  serviceId: Types.ObjectId;
  previousPriceInPaise: number;
  newPriceInPaise: number;
  reason: string;
  changedBy: Types.ObjectId;
  createdAt: Date;
}

const ServicePriceHistorySchema = new Schema<IServicePriceHistory>(
  {
    serviceId: { type: Schema.Types.ObjectId, ref: 'Service', required: true, index: true },
    previousPriceInPaise: { type: Number, required: true, min: 0 },
    newPriceInPaise: { type: Number, required: true, min: 0 },
    reason: { type: String, default: 'Price updated', trim: true, maxlength: 240 },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// ---------- Customer ----------
export interface ICustomer extends Document {
  customerCode: string;
  name: string;
  businessName: string;
  phone: string;
  alternatePhone: string;
  email: string;
  address: string;
  notes: string;
  creditLimitInPaise: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const CustomerSchema = new Schema<ICustomer>(
  {
    customerCode: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    businessName: { type: String, default: '', trim: true, maxlength: 160 },
    phone: { type: String, default: '', trim: true, maxlength: 24, index: true },
    alternatePhone: { type: String, default: '', trim: true, maxlength: 24 },
    email: { type: String, default: '', lowercase: true, trim: true, maxlength: 160 },
    address: { type: String, default: '', trim: true, maxlength: 300 },
    notes: { type: String, default: '', trim: true, maxlength: 500 },
    creditLimitInPaise: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

CustomerSchema.index({ name: 'text', businessName: 'text', phone: 'text', customerCode: 'text' });
CustomerSchema.index(
  { isActive: 1, name: 1, phone: 1 },
  { collation: { locale: 'en', strength: 2 } },
);

// ---------- Receipt ----------
export interface IReceiptItem {
  serviceId: Types.ObjectId;
  serviceNameSnapshot: string;
  serviceCodeSnapshot: string;
  categoryId: Types.ObjectId;
  categoryNameSnapshot: string;
  billingUnitSnapshot: string;
  quantity: string;
  weightGrams?: string;
  unitPriceInPaise: number;
  originalPriceInPaise: number;
  priceOverridden: boolean;
  priceOverrideReason?: string;
  discountType?: 'FIXED' | 'PERCENT' | null;
  discountValue?: number;
  discountInPaise: number;
  taxRateBps: number;
  taxInPaise: number;
  grossLineTotalInPaise: number;
  lineTotalInPaise: number;
}

export interface IReceipt extends Document {
  receiptNumber: string | null;
  customerId: Types.ObjectId | null;
  customerSnapshot: {
    customerCode?: string;
    name: string;
    businessName?: string;
    address: string;
    phone: string;
    email?: string;
  };
  shopSnapshot: {
    shopName: string;
    address: string;
    phone: string;
    email: string;
    optionalGSTIN: string;
    receiptLogo: string;
    footerMessage: string;
    paperWidth: PaperWidth;
    receiptFieldConfiguration: Record<string, boolean>;
  };
  salespersonSnapshot: {
    id: string;
    name: string;
    username: string;
  };
  items: IReceiptItem[];
  subtotalInPaise: number;
  itemDiscountTotalInPaise: number;
  overallDiscountType?: 'FIXED' | 'PERCENT' | null;
  overallDiscountValue?: number;
  overallDiscountInPaise: number;
  discountInPaise: number;
  taxInPaise: number;
  grandTotalInPaise: number;
  paidAmountInPaise: number;
  creditAdjustmentInPaise: number;
  dueAmountInPaise: number;
  paymentStatus: PaymentStatus;
  receiptStatus: ReceiptStatus;
  dueDate?: Date | null;
  customerReference: string;
  notes: string;
  createdBy: Types.ObjectId;
  finalizedAt?: Date | null;
  voidedAt?: Date | null;
  voidReason?: string | null;
  voidedBy?: Types.ObjectId | null;
  reprintCount: number;
  idempotencyKey?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ReceiptItemSchema = new Schema<IReceiptItem>(
  {
    serviceId: { type: Schema.Types.ObjectId, ref: 'Service', required: true },
    serviceNameSnapshot: { type: String, required: true },
    serviceCodeSnapshot: { type: String, required: true },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    categoryNameSnapshot: { type: String, required: true },
    billingUnitSnapshot: { type: String, required: true },
    quantity: { type: String, required: true },
    weightGrams: { type: String, default: '' },
    unitPriceInPaise: { type: Number, required: true, min: 0 },
    originalPriceInPaise: { type: Number, required: true, min: 0 },
    priceOverridden: { type: Boolean, default: false },
    priceOverrideReason: { type: String, default: '' },
    discountType: { type: String, enum: ['FIXED', 'PERCENT', null], default: null },
    discountValue: { type: Number, default: 0 },
    discountInPaise: { type: Number, default: 0, min: 0 },
    taxRateBps: { type: Number, default: 0, min: 0, max: 10000 },
    taxInPaise: { type: Number, default: 0, min: 0 },
    grossLineTotalInPaise: { type: Number, required: true, min: 0 },
    lineTotalInPaise: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const ReceiptSchema = new Schema<IReceipt>(
  {
    receiptNumber: { type: String, default: null },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    customerSnapshot: {
      customerCode: { type: String, default: '' },
      name: { type: String, required: true },
      businessName: { type: String, default: '' },
      address: { type: String, default: '' },
      phone: { type: String, default: '' },
      email: { type: String, default: '' },
    },
    shopSnapshot: {
      shopName: { type: String, required: true },
      address: { type: String, default: '' },
      phone: { type: String, default: '' },
      email: { type: String, default: '' },
      optionalGSTIN: { type: String, default: '' },
      receiptLogo: { type: String, default: '' },
      footerMessage: { type: String, default: 'Thank you for your business.' },
      paperWidth: { type: String, enum: PAPER_WIDTHS, default: '80mm' },
      receiptFieldConfiguration: { type: Schema.Types.Mixed, default: {} },
    },
    salespersonSnapshot: {
      id: { type: String, required: true },
      name: { type: String, required: true },
      username: { type: String, required: true },
    },
    items: { type: [ReceiptItemSchema], required: true },
    subtotalInPaise: { type: Number, required: true, min: 0 },
    itemDiscountTotalInPaise: { type: Number, default: 0, min: 0 },
    overallDiscountType: { type: String, enum: ['FIXED', 'PERCENT', null], default: null },
    overallDiscountValue: { type: Number, default: 0 },
    overallDiscountInPaise: { type: Number, default: 0, min: 0 },
    discountInPaise: { type: Number, default: 0, min: 0 },
    taxInPaise: { type: Number, default: 0, min: 0 },
    grandTotalInPaise: { type: Number, required: true, min: 0 },
    paidAmountInPaise: { type: Number, default: 0, min: 0 },
    creditAdjustmentInPaise: { type: Number, default: 0, min: 0 },
    dueAmountInPaise: { type: Number, required: true, min: 0 },
    paymentStatus: { type: String, enum: Object.values(PAYMENT_STATUS), required: true },
    receiptStatus: { type: String, enum: Object.values(RECEIPT_STATUS), required: true },
    dueDate: { type: Date, default: null },
    customerReference: { type: String, default: '', maxlength: 100 },
    notes: { type: String, default: '', maxlength: 500 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    finalizedAt: { type: Date, default: null, index: true },
    voidedAt: { type: Date, default: null },
    voidReason: { type: String, default: null },
    voidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reprintCount: { type: Number, default: 0, min: 0 },
    idempotencyKey: { type: String },
  },
  { timestamps: true, optimisticConcurrency: true },
);

ReceiptSchema.index({ receiptNumber: 1 }, { unique: true, sparse: true });
ReceiptSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });
ReceiptSchema.index({ receiptStatus: 1, finalizedAt: -1 });
ReceiptSchema.index({ receiptStatus: 1, paymentStatus: 1, dueAmountInPaise: -1 });
ReceiptSchema.index({ customerId: 1, receiptStatus: 1, finalizedAt: -1 });
ReceiptSchema.index({ 'items.categoryId': 1, finalizedAt: -1 });
ReceiptSchema.index({ 'items.serviceId': 1, finalizedAt: -1 });

// ---------- Payment ----------
export interface IPayment extends Document {
  paymentNumber: string;
  customerId: Types.ObjectId | null;
  amountInPaise: number;
  refundedAmountInPaise: number;
  paymentMethod: string;
  transactionReference: string;
  transactionStatus: PaymentTransactionStatus;
  notes: string;
  recordedBy: Types.ObjectId;
  idempotencyKey?: string;
  receivedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentSchema = new Schema<IPayment>(
  {
    paymentNumber: { type: String, required: true, unique: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    amountInPaise: { type: Number, required: true, min: 1 },
    refundedAmountInPaise: { type: Number, default: 0, min: 0 },
    paymentMethod: { type: String, required: true, trim: true, uppercase: true },
    transactionReference: { type: String, default: '', trim: true, maxlength: 120 },
    transactionStatus: {
      type: String,
      enum: Object.values(PAYMENT_TRANSACTION_STATUS),
      default: PAYMENT_TRANSACTION_STATUS.SUCCESS,
      index: true,
    },
    notes: { type: String, default: '', maxlength: 300 },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    idempotencyKey: { type: String },
    receivedAt: { type: Date, required: true, default: Date.now, index: true },
  },
  { timestamps: true },
);

PaymentSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });
PaymentSchema.index({ transactionStatus: 1, receivedAt: -1 });
PaymentSchema.index({ paymentMethod: 1, receivedAt: -1 });

// ---------- PaymentAllocation ----------
export interface IPaymentAllocation extends Document {
  paymentId: Types.ObjectId;
  receiptId: Types.ObjectId;
  amountInPaise: number;
  reversedAt?: Date | null;
  createdAt: Date;
}

const PaymentAllocationSchema = new Schema<IPaymentAllocation>(
  {
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true, index: true },
    receiptId: { type: Schema.Types.ObjectId, ref: 'Receipt', required: true, index: true },
    amountInPaise: { type: Number, required: true, min: 1 },
    reversedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

PaymentAllocationSchema.index({ paymentId: 1, receiptId: 1 });

// ---------- FinancialAdjustment ----------
export interface IFinancialAdjustment extends Document {
  receiptId?: Types.ObjectId | null;
  paymentId?: Types.ObjectId | null;
  customerId?: Types.ObjectId | null;
  adjustmentType: AdjustmentType;
  amountInPaise: number;
  reason: string;
  authorizedBy: Types.ObjectId;
  idempotencyKey?: string;
  createdAt: Date;
}

const FinancialAdjustmentSchema = new Schema<IFinancialAdjustment>(
  {
    receiptId: { type: Schema.Types.ObjectId, ref: 'Receipt', default: null, index: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', default: null, index: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    adjustmentType: { type: String, enum: Object.values(ADJUSTMENT_TYPES), required: true },
    amountInPaise: { type: Number, required: true, min: 1 },
    reason: { type: String, required: true, maxlength: 400 },
    authorizedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    idempotencyKey: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
FinancialAdjustmentSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });

// ---------- LedgerEntry ----------
export interface ILedgerEntry extends Document {
  customerId: Types.ObjectId;
  receiptId?: Types.ObjectId | null;
  paymentId?: Types.ObjectId | null;
  adjustmentId?: Types.ObjectId | null;
  transactionType: LedgerTransactionType;
  referenceNumber: string;
  description: string;
  debitInPaise: number;
  creditInPaise: number;
  transactionDate: Date;
  recordedBy: Types.ObjectId;
  createdAt: Date;
}

const LedgerEntrySchema = new Schema<ILedgerEntry>(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true, index: true },
    receiptId: { type: Schema.Types.ObjectId, ref: 'Receipt', default: null },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', default: null },
    adjustmentId: { type: Schema.Types.ObjectId, ref: 'FinancialAdjustment', default: null },
    transactionType: { type: String, enum: Object.values(LEDGER_TRANSACTION_TYPES), required: true },
    referenceNumber: { type: String, default: '' },
    description: { type: String, required: true, maxlength: 300 },
    debitInPaise: { type: Number, default: 0, min: 0 },
    creditInPaise: { type: Number, default: 0, min: 0 },
    transactionDate: { type: Date, required: true, default: Date.now },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
LedgerEntrySchema.index({ customerId: 1, transactionDate: 1, createdAt: 1 });

// ---------- Counter ----------
export interface ICounter extends Document {
  counterType: string;
  period: string;
  sequence: number;
}

const CounterSchema = new Schema<ICounter>({
  counterType: { type: String, required: true },
  period: { type: String, required: true },
  sequence: { type: Number, required: true, default: 0 },
});
CounterSchema.index({ counterType: 1, period: 1 }, { unique: true });

// ---------- AuditLog ----------
export interface IAuditLog extends Document {
  userId?: Types.ObjectId | null;
  userSnapshot?: string;
  action: string;
  entityType: string;
  entityId: string;
  sanitizedChanges: Record<string, unknown>;
  ipAddress: string;
  userAgent: string;
  requestId: string;
  timestamp: Date;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    userSnapshot: { type: String, default: '' },
    action: { type: String, required: true, index: true },
    entityType: { type: String, required: true, index: true },
    entityId: { type: String, default: '', index: true },
    sanitizedChanges: { type: Schema.Types.Mixed, default: {} },
    ipAddress: { type: String, default: '' },
    userAgent: { type: String, default: '' },
    requestId: { type: String, default: '' },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { versionKey: false },
);
AuditLogSchema.index({ entityType: 1, entityId: 1, timestamp: -1 });

// ---------- ShopSettings ----------
export interface IShopSettings extends Document {
  singletonKey: string;
  shopName: string;
  logo: string;
  receiptLogo: string;
  address: string;
  phone: string;
  email: string;
  optionalGSTIN: string;
  currency: string;
  timezone: string;
  financialYearStartMonth: number;
  paperWidth: PaperWidth;
  receiptPrefix: string;
  footerMessage: string;
  taxConfiguration: {
    enabled: boolean;
    label: string;
    rateBps: number;
  };
  receiptFieldConfiguration: {
    showShopAddress: boolean;
    showShopPhone: boolean;
    showShopEmail: boolean;
    showGSTIN: boolean;
    showSalesperson: boolean;
    showCategoryName: boolean;
    showServiceCode: boolean;
    showBillingUnit: boolean;
    showCustomerAddress: boolean;
    showCustomerPhone: boolean;
    showSubtotal: boolean;
    showDiscount: boolean;
    showTax: boolean;
    showDueAmount: boolean;
    showPaymentStatus: boolean;
    showPaymentBreakdown: boolean;
    showLogo: boolean;
    showDuplicateLabel: boolean;
  };
  paymentMethods: string[];
  allowEmployeeDiscounts: boolean;
  allowEmployeePriceOverrides: boolean;
  defaultDueDays: number;
  defaultDashboardPeriod: DashboardPeriodPreset;
  maxCategoriesLimit: number;
  marketRates?: {
    kolkata24kPer10gInPaise: number | null;
    kolkata22kPer10gInPaise: number | null;
    publishedDate: string | null;
    sourceName: string;
    gstIncluded: boolean;
    updatedAt: Date | null;
  };
  updatedAt: Date;
}

const ShopSettingsSchema = new Schema<IShopSettings>(
  {
    singletonKey: { type: String, default: 'DEFAULT', unique: true },
    shopName: { type: String, required: true, default: 'SREE RAM ASSAY AND HALLMARKING CENTRE' },
    logo: { type: String, default: '/branding/sr-logo-light.svg' },
    receiptLogo: { type: String, default: '/branding/sr-receipt-mono.svg' },
    address: { type: String, default: 'Kakdwip Purba Bajar, Baidyanath Market, South 24 Parganas, Kakdwip, West Bengal - 743347' },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    optionalGSTIN: { type: String, default: '' },
    currency: { type: String, default: 'INR' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    financialYearStartMonth: { type: Number, default: 4, min: 1, max: 12 },
    paperWidth: { type: String, enum: PAPER_WIDTHS, default: '80mm' },
    receiptPrefix: { type: String, default: 'REC', uppercase: true },
    footerMessage: { type: String, default: 'Thank you for your business.' },
    taxConfiguration: {
      enabled: { type: Boolean, default: false },
      label: { type: String, default: 'GST' },
      rateBps: { type: Number, default: 0, min: 0, max: 10000 },
    },
    receiptFieldConfiguration: {
      showShopAddress: { type: Boolean, default: true },
      showShopPhone: { type: Boolean, default: true },
      showShopEmail: { type: Boolean, default: false },
      showGSTIN: { type: Boolean, default: false },
      showSalesperson: { type: Boolean, default: true },
      showCategoryName: { type: Boolean, default: false },
      showServiceCode: { type: Boolean, default: true },
      showBillingUnit: { type: Boolean, default: false },
      showCustomerAddress: { type: Boolean, default: true },
      showCustomerPhone: { type: Boolean, default: true },
      showSubtotal: { type: Boolean, default: false },
      showDiscount: { type: Boolean, default: true },
      showTax: { type: Boolean, default: true },
      showDueAmount: { type: Boolean, default: true },
      showPaymentStatus: { type: Boolean, default: true },
      showPaymentBreakdown: { type: Boolean, default: false },
      showLogo: { type: Boolean, default: true },
      showDuplicateLabel: { type: Boolean, default: false },
    },
    paymentMethods: { type: [String], default: [...DEFAULT_PAYMENT_METHODS] },
    allowEmployeeDiscounts: { type: Boolean, default: false },
    allowEmployeePriceOverrides: { type: Boolean, default: false },
    defaultDueDays: { type: Number, default: 0, min: 0, max: 365 },
    defaultDashboardPeriod: { type: String, enum: DASHBOARD_PERIOD_PRESETS, default: 'THIS_MONTH' },
    maxCategoriesLimit: { type: Number, default: 250, min: 10, max: 1000 },
    // Optional owner-managed daily Kolkata published reference rates (stored in integer paise).
    // Strictly reference-only: never connected to billing, receipts, or accounting calculations.
    marketRates: {
      kolkata24kPer10gInPaise: { type: Number, default: null, min: 0 },
      kolkata22kPer10gInPaise: { type: Number, default: null, min: 0 },
      publishedDate: { type: String, default: null, maxlength: 10 },
      sourceName: { type: String, default: '', trim: true, maxlength: 100 },
      gstIncluded: { type: Boolean, default: false },
      updatedAt: { type: Date, default: null },
    },
  },
  { timestamps: true },
);

export const UserModel = mongoose.model<IUser>('User', UserSchema);
export const RefreshSessionModel = mongoose.model<IRefreshSession>('RefreshSession', RefreshSessionSchema);
export const PasswordResetTokenModel = mongoose.model<IPasswordResetToken>('PasswordResetToken', PasswordResetTokenSchema);
export const CategoryModel = mongoose.model<ICategory>('Category', CategorySchema);
export const ServiceModel = mongoose.model<IService>('Service', ServiceSchema);
export const ServicePriceHistoryModel = mongoose.model<IServicePriceHistory>('ServicePriceHistory', ServicePriceHistorySchema);
export const CustomerModel = mongoose.model<ICustomer>('Customer', CustomerSchema);
export const ReceiptModel = mongoose.model<IReceipt>('Receipt', ReceiptSchema);
export const PaymentModel = mongoose.model<IPayment>('Payment', PaymentSchema);
export const PaymentAllocationModel = mongoose.model<IPaymentAllocation>('PaymentAllocation', PaymentAllocationSchema);
export const FinancialAdjustmentModel = mongoose.model<IFinancialAdjustment>('FinancialAdjustment', FinancialAdjustmentSchema);
export const LedgerEntryModel = mongoose.model<ILedgerEntry>('LedgerEntry', LedgerEntrySchema);
export const CounterModel = mongoose.model<ICounter>('Counter', CounterSchema);
export const AuditLogModel = mongoose.model<IAuditLog>('AuditLog', AuditLogSchema);
export const ShopSettingsModel = mongoose.model<IShopSettings>('ShopSettings', ShopSettingsSchema);
