import { z } from 'zod';
import {
  ALL_PERMISSIONS,
  DASHBOARD_PERIOD_PRESETS,
  PAPER_WIDTHS,
  PAYMENT_STATUS,
  RECEIPT_STATUS,
  USER_ROLES,
} from '../constants/permissions.js';

export const passwordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters long.')
  .max(128, 'Password must not exceed 128 characters.');

export const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{24}$/, 'Invalid identifier format.');

export const optionalObjectIdSchema = objectIdSchema.optional().nullable().or(z.literal(''));

export const discountSchema = z
  .object({
    type: z.enum(['FIXED', 'PERCENT']),
    value: z.number().int().min(0),
  })
  .refine((d) => (d.type === 'PERCENT' ? d.value <= 10000 : true), {
    message: 'Percentage discount cannot exceed 100%.',
  });

export const loginSchema = z.object({
  usernameOrEmail: z.string().trim().min(1, 'Username or email is required.').max(120),
  password: z.string().min(1, 'Password is required.').max(128),
  totpCode: z.string().trim().max(16).optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.').max(128),
  newPassword: passwordSchema,
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email is required.').max(160),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(20, 'Reset token is required.').max(256),
  newPassword: passwordSchema,
});

export const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Name is required.').max(120),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Username must be at least 3 characters.')
    .max(50)
    .regex(/^[a-z0-9._-]+$/, 'Username may contain lowercase letters, numbers, dot, dash, underscore.'),
  email: z.string().trim().toLowerCase().email('Valid email is required.').max(160),
  phone: z.string().trim().max(24).optional().default(''),
  password: passwordSchema,
  role: z.enum([USER_ROLES.OWNER, USER_ROLES.EMPLOYEE]).default(USER_ROLES.EMPLOYEE),
  permissions: z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])).optional(),
  mustChangePassword: z.boolean().optional().default(true),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().toLowerCase().email().max(160).optional(),
  phone: z.string().trim().max(24).optional(),
  mustChangePassword: z.boolean().optional(),
});

export const updateUserPermissionsSchema = z.object({
  permissions: z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])),
});

export const updateStatusSchema = z.object({
  isActive: z.boolean(),
});

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required.').max(80),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, 'Category code is required.')
    .max(24)
    .regex(/^[A-Z0-9_-]+$/, 'Code may only contain uppercase letters, numbers, underscore, and hyphen.'),
  description: z.string().trim().max(300).optional().default(''),
  parentCategoryId: optionalObjectIdSchema,
  icon: z.string().trim().max(40).optional().default('Layers'),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Color must be a valid hex code.')
    .optional()
    .default('#0F172A'),
  displayOrder: z.number().int().min(0).max(9999).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export const updateCategorySchema = createCategorySchema.partial();

export const taxConfigSchema = z.object({
  enabled: z.boolean().default(false),
  label: z.string().trim().max(30).default('GST'),
  rateBps: z.number().int().min(0).max(10000).default(0),
});

export const createServiceSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(120),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, 'Code is required.')
    .max(30)
    .regex(/^[A-Z0-9_-]+$/, 'Code may only contain uppercase letters, numbers, underscore, and hyphen.'),
  categoryId: optionalObjectIdSchema,
  description: z.string().trim().max(300).optional().default(''),
  priceInPaise: z.number().int().min(0, 'Price cannot be negative.').max(100_000_000_00),
  billingUnit: z.string().trim().min(1, 'Billing unit is required.').max(30).default('Piece'),
  minimumQuantity: z.number().positive().max(1_000_000).optional().default(1),
  maximumQuantity: z.number().positive().max(1_000_000).optional().nullable(),
  allowDecimalQuantity: z.boolean().optional().default(false),
  taxConfiguration: taxConfigSchema.optional(),
  isActive: z.boolean().optional().default(true),
  priceChangeReason: z.string().trim().max(240).optional(),
});

export const updateServiceSchema = createServiceSchema.partial();

export const createCustomerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required.').max(120),
  businessName: z.string().trim().max(160).optional().default(''),
  phone: z.string().trim().max(24).optional().default(''),
  alternatePhone: z.string().trim().max(24).optional().default(''),
  email: z.string().trim().toLowerCase().email('Invalid email.').max(160).optional().or(z.literal('')),
  address: z.string().trim().max(300).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
  creditLimitInPaise: z.number().int().min(0).max(1_000_000_000_00).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export const updateCustomerSchema = createCustomerSchema.partial();

export const receiptItemInputSchema = z.object({
  serviceId: objectIdSchema,
  quantity: z.union([z.number().positive(), z.string().trim().regex(/^\d+(\.\d{1,3})?$/)]),
  /** Optional ornament weight in grams (e.g. "12.500") */
  weightGrams: z
    .string()
    .trim()
    .regex(/^(\d+(\.\d{1,3})?)?$/, 'Weight must be a valid number with up to 3 decimals.')
    .optional()
    .default(''),
  /** Optional override price (requires RECEIPTS_PRICE_OVERRIDE permission + reason) */
  overridePriceInPaise: z.number().int().min(0).max(100_000_000_00).optional(),
  priceOverrideReason: z.string().trim().max(240).optional(),
  discount: discountSchema.optional().nullable(),
  taxRateBps: z.number().int().min(0).max(10000).optional(),
});

export const receiptPaymentInputSchema = z.object({
  amountInPaise: z.number().int().positive('Payment amount must be positive.'),
  paymentMethod: z.string().trim().min(1).max(40),
  transactionReference: z.string().trim().max(120).optional().default(''),
  receivedAt: z.string().datetime().optional(),
  notes: z.string().trim().max(240).optional().default(''),
});

export const createReceiptSchema = z.object({
  customerId: optionalObjectIdSchema,
  walkInCustomer: z
    .object({
      name: z.string().trim().min(1).max(120).default('Walk-in Customer'),
      address: z.string().trim().max(300).optional().default(''),
      phone: z.string().trim().max(24).optional().default(''),
      email: z.string().trim().max(160).optional().default(''),
    })
    .optional(),
  items: z.array(receiptItemInputSchema).min(1, 'Add at least one service item.').max(200),
  overallDiscount: discountSchema.optional().nullable(),
  payments: z.array(receiptPaymentInputSchema).max(10).optional().default([]),
  customerReference: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
  dueDate: z.string().optional().nullable(),
  saveAsDraft: z.boolean().optional().default(false),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const voidReceiptSchema = z.object({
  reason: z.string().trim().min(5, 'Please provide a clear void reason (min 5 characters).').max(400),
});

export const createPaymentSchema = z.object({
  customerId: objectIdSchema,
  amountInPaise: z.number().int().positive('Payment amount must be greater than zero.'),
  paymentMethod: z.string().trim().min(1, 'Payment method is required.').max(40),
  transactionReference: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(300).optional().default(''),
  receivedAt: z.string().optional(),
  allocations: z
    .array(
      z.object({
        receiptId: objectIdSchema,
        amountInPaise: z.number().int().positive(),
      }),
    )
    .optional()
    .default([]),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const refundOrReverseSchema = z.object({
  reason: z.string().trim().min(5, 'Reason must be at least 5 characters.').max(400),
  amountInPaise: z.number().int().positive().optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const creditAdjustmentSchema = z.object({
  receiptId: objectIdSchema,
  amountInPaise: z.number().int().positive('Adjustment amount must be positive.'),
  reason: z.string().trim().min(5, 'Reason is required.').max(400),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const openingBalanceSchema = z.object({
  customerId: objectIdSchema,
  amountInPaise: z.number().int().positive('Opening balance must be greater than zero.'),
  reason: z.string().trim().min(5, 'Reason is required.').max(400),
  transactionDate: z.string().optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const receiptFieldConfigSchema = z.object({
  showShopAddress: z.boolean().default(true),
  showShopPhone: z.boolean().default(true),
  showShopEmail: z.boolean().default(false),
  showGSTIN: z.boolean().default(false),
  showSalesperson: z.boolean().default(true),
  showCategoryName: z.boolean().default(false),
  showServiceCode: z.boolean().default(true),
  showBillingUnit: z.boolean().default(false),
  showCustomerAddress: z.boolean().default(true),
  showCustomerPhone: z.boolean().default(true),
  showSubtotal: z.boolean().default(false),
  showDiscount: z.boolean().default(true),
  showTax: z.boolean().default(true),
  showDueAmount: z.boolean().default(true),
  showPaymentStatus: z.boolean().default(true),
  showPaymentBreakdown: z.boolean().default(false),
  showLogo: z.boolean().default(true),
  showDuplicateLabel: z.boolean().default(true),
});

export const marketRatesSchema = z.object({
  kolkata24kPer10gInPaise: z.number().int().min(0).max(10_000_000_00).nullable().optional(),
  kolkata22kPer10gInPaise: z.number().int().min(0).max(10_000_000_00).nullable().optional(),
  publishedDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Published date must be in YYYY-MM-DD format.')
    .nullable()
    .optional(),
  sourceName: z.string().trim().max(100).optional().default(''),
  gstIncluded: z.boolean().optional().default(false),
});

export const updateSettingsSchema = z.object({
  shopName: z.string().trim().min(2).max(120).optional(),
  address: z.string().trim().max(300).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().max(160).optional(),
  optionalGSTIN: z.string().trim().max(30).optional(),
  currency: z.string().trim().min(3).max(5).optional(),
  timezone: z.string().trim().min(2).max(60).optional(),
  financialYearStartMonth: z.number().int().min(1).max(12).optional(),
  paperWidth: z.enum(PAPER_WIDTHS).optional(),
  receiptPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .min(1)
    .max(8)
    .regex(/^[A-Z0-9]+$/, 'Prefix must be alphanumeric uppercase.')
    .optional(),
  footerMessage: z.string().trim().max(240).optional(),
  taxConfiguration: taxConfigSchema.optional(),
  receiptFieldConfiguration: receiptFieldConfigSchema.partial().optional(),
  paymentMethods: z.array(z.string().trim().min(1).max(40)).min(1).max(12).optional(),
  allowEmployeeDiscounts: z.boolean().optional(),
  allowEmployeePriceOverrides: z.boolean().optional(),
  defaultDueDays: z.number().int().min(0).max(365).optional(),
  defaultDashboardPeriod: z.enum(DASHBOARD_PERIOD_PRESETS).optional(),
  maxCategoriesLimit: z.number().int().min(10).max(1000).optional(),
  marketRates: marketRatesSchema.optional(),
});

export const receiptListFilterSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  categoryId: optionalObjectIdSchema,
  serviceId: optionalObjectIdSchema,
  employeeId: optionalObjectIdSchema,
  customerId: optionalObjectIdSchema,
  paymentMethod: z.string().trim().max(40).optional(),
  paymentStatus: z.enum([PAYMENT_STATUS.PAID, PAYMENT_STATUS.PARTIALLY_PAID, PAYMENT_STATUS.UNPAID]).optional(),
  receiptStatus: z.enum([RECEIPT_STATUS.DRAFT, RECEIPT_STATUS.FINALIZED, RECEIPT_STATUS.VOID]).optional(),
  minAmountPaise: z.coerce.number().int().min(0).optional(),
  maxAmountPaise: z.coerce.number().int().min(0).optional(),
  sortBy: z.enum(['createdAt', 'finalizedAt', 'grandTotalInPaise', 'dueAmountInPaise', 'receiptNumber']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
