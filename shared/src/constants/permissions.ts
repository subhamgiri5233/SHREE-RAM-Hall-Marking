export const USER_ROLES = {
  OWNER: 'OWNER',
  EMPLOYEE: 'EMPLOYEE',
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

export const PERMISSIONS = {
  DASHBOARD_VIEW: 'dashboard:view',
  DASHBOARD_FINANCIALS_VIEW: 'dashboard:financials:view',

  RECEIPTS_CREATE: 'receipts:create',
  RECEIPTS_VIEW_OWN: 'receipts:view:own',
  RECEIPTS_VIEW_ALL: 'receipts:view:all',
  RECEIPTS_PRINT: 'receipts:print',
  RECEIPTS_EDIT_DRAFT: 'receipts:edit:draft',
  RECEIPTS_VOID: 'receipts:void',
  RECEIPTS_DISCOUNT_APPLY: 'receipts:discount:apply',
  RECEIPTS_PRICE_OVERRIDE: 'receipts:price:override',

  CUSTOMERS_VIEW: 'customers:view',
  CUSTOMERS_CREATE: 'customers:create',
  CUSTOMERS_UPDATE: 'customers:update',
  CUSTOMERS_LEDGER_VIEW: 'customers:ledger:view',
  CUSTOMERS_OPENING_BALANCE: 'customers:opening-balance:create',

  CATEGORIES_VIEW: 'categories:view',
  CATEGORIES_MANAGE: 'categories:manage',

  SERVICES_VIEW: 'services:view',
  SERVICES_MANAGE: 'services:manage',

  PAYMENTS_VIEW: 'payments:view',
  PAYMENTS_RECORD: 'payments:record',
  PAYMENTS_REFUND: 'payments:refund',
  PAYMENTS_REVERSE: 'payments:reverse',
  PAYMENTS_ADJUST: 'payments:adjust',

  DUES_VIEW: 'dues:view',
  REPORTS_VIEW: 'reports:view',
  REPORTS_EXPORT: 'reports:export',

  USERS_MANAGE: 'users:manage',
  SETTINGS_VIEW: 'settings:view',
  SETTINGS_MANAGE: 'settings:manage',
  AUDIT_VIEW: 'audit:view',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS: Permission[] = Object.values(PERMISSIONS);

export const DEFAULT_EMPLOYEE_PERMISSIONS: Permission[] = [
  PERMISSIONS.DASHBOARD_VIEW,
  PERMISSIONS.RECEIPTS_CREATE,
  PERMISSIONS.RECEIPTS_VIEW_OWN,
  PERMISSIONS.RECEIPTS_VIEW_ALL,
  PERMISSIONS.RECEIPTS_PRINT,
  PERMISSIONS.RECEIPTS_EDIT_DRAFT,
  PERMISSIONS.CUSTOMERS_VIEW,
  PERMISSIONS.CUSTOMERS_CREATE,
  PERMISSIONS.CATEGORIES_VIEW,
  PERMISSIONS.SERVICES_VIEW,
  PERMISSIONS.PAYMENTS_VIEW,
  PERMISSIONS.PAYMENTS_RECORD,
  PERMISSIONS.DUES_VIEW,
];

export const PAYMENT_STATUS = {
  PAID: 'PAID',
  PARTIALLY_PAID: 'PARTIALLY_PAID',
  UNPAID: 'UNPAID',
} as const;

export type PaymentStatus = (typeof PAYMENT_STATUS)[keyof typeof PAYMENT_STATUS];

export const RECEIPT_STATUS = {
  DRAFT: 'DRAFT',
  FINALIZED: 'FINALIZED',
  VOID: 'VOID',
} as const;

export type ReceiptStatus = (typeof RECEIPT_STATUS)[keyof typeof RECEIPT_STATUS];

export const PAYMENT_TRANSACTION_STATUS = {
  SUCCESS: 'SUCCESS',
  REFUNDED: 'REFUNDED',
  REVERSED: 'REVERSED',
} as const;

export type PaymentTransactionStatus =
  (typeof PAYMENT_TRANSACTION_STATUS)[keyof typeof PAYMENT_TRANSACTION_STATUS];

export const ADJUSTMENT_TYPES = {
  CREDIT_ADJUSTMENT: 'CREDIT_ADJUSTMENT',
  REFUND: 'REFUND',
  REVERSAL: 'REVERSAL',
  OPENING_BALANCE: 'OPENING_BALANCE',
} as const;

export type AdjustmentType = (typeof ADJUSTMENT_TYPES)[keyof typeof ADJUSTMENT_TYPES];

export const LEDGER_TRANSACTION_TYPES = {
  SALE: 'SALE',
  PAYMENT: 'PAYMENT',
  CREDIT_ADJUSTMENT: 'CREDIT_ADJUSTMENT',
  REFUND: 'REFUND',
  REVERSAL: 'REVERSAL',
  OPENING_BALANCE: 'OPENING_BALANCE',
} as const;

export type LedgerTransactionType =
  (typeof LEDGER_TRANSACTION_TYPES)[keyof typeof LEDGER_TRANSACTION_TYPES];

export const DEFAULT_PAYMENT_METHODS = [
  'CASH',
  'UPI',
  'CARD',
  'BANK_TRANSFER',
  'OTHER',
] as const;

export const DEFAULT_BILLING_UNITS = [
  'Piece',
  'Item',
  'Gram',
  'Kilogram',
  'Certificate',
  'Card',
  'Service',
] as const;

export const PAPER_WIDTHS = ['58mm', '80mm', 'A4'] as const;
export type PaperWidth = (typeof PAPER_WIDTHS)[number];

export const DASHBOARD_PERIOD_PRESETS = [
  'TODAY',
  'YESTERDAY',
  'THIS_WEEK',
  'THIS_MONTH',
  'LAST_MONTH',
  'THIS_FY',
  'ALL_TIME',
  'CUSTOM',
] as const;

export type DashboardPeriodPreset = (typeof DASHBOARD_PERIOD_PRESETS)[number];

export const PERMISSION_GROUPS: Array<{ label: string; permissions: Array<{ key: Permission; label: string }> }> = [
  {
    label: 'Dashboard & Reports',
    permissions: [
      { key: PERMISSIONS.DASHBOARD_VIEW, label: 'View dashboard overview' },
      { key: PERMISSIONS.DASHBOARD_FINANCIALS_VIEW, label: 'View executive financial totals' },
      { key: PERMISSIONS.REPORTS_VIEW, label: 'View business reports' },
      { key: PERMISSIONS.REPORTS_EXPORT, label: 'Export CSV/PDF reports' },
    ],
  },
  {
    label: 'Billing & Receipts',
    permissions: [
      { key: PERMISSIONS.RECEIPTS_CREATE, label: 'Create receipts' },
      { key: PERMISSIONS.RECEIPTS_VIEW_OWN, label: 'View own receipts' },
      { key: PERMISSIONS.RECEIPTS_VIEW_ALL, label: 'View all receipts' },
      { key: PERMISSIONS.RECEIPTS_PRINT, label: 'Print & download receipts' },
      { key: PERMISSIONS.RECEIPTS_EDIT_DRAFT, label: 'Edit draft receipts' },
      { key: PERMISSIONS.RECEIPTS_DISCOUNT_APPLY, label: 'Apply discounts' },
      { key: PERMISSIONS.RECEIPTS_PRICE_OVERRIDE, label: 'Override service prices' },
      { key: PERMISSIONS.RECEIPTS_VOID, label: 'Void finalized receipts' },
    ],
  },
  {
    label: 'Customers',
    permissions: [
      { key: PERMISSIONS.CUSTOMERS_VIEW, label: 'View & search customers' },
      { key: PERMISSIONS.CUSTOMERS_CREATE, label: 'Create customers' },
      { key: PERMISSIONS.CUSTOMERS_UPDATE, label: 'Edit customer profiles' },
      { key: PERMISSIONS.CUSTOMERS_LEDGER_VIEW, label: 'View customer financial ledger' },
      { key: PERMISSIONS.CUSTOMERS_OPENING_BALANCE, label: 'Post opening balances' },
    ],
  },
  {
    label: 'Catalog',
    permissions: [
      { key: PERMISSIONS.CATEGORIES_VIEW, label: 'View categories' },
      { key: PERMISSIONS.CATEGORIES_MANAGE, label: 'Create & manage categories' },
      { key: PERMISSIONS.SERVICES_VIEW, label: 'View services' },
      { key: PERMISSIONS.SERVICES_MANAGE, label: 'Manage services & pricing' },
    ],
  },
  {
    label: 'Payments & Dues',
    permissions: [
      { key: PERMISSIONS.PAYMENTS_VIEW, label: 'View payment history' },
      { key: PERMISSIONS.PAYMENTS_RECORD, label: 'Record payments' },
      { key: PERMISSIONS.PAYMENTS_REFUND, label: 'Authorize refunds' },
      { key: PERMISSIONS.PAYMENTS_REVERSE, label: 'Reverse payments' },
      { key: PERMISSIONS.PAYMENTS_ADJUST, label: 'Authorize credit adjustments' },
      { key: PERMISSIONS.DUES_VIEW, label: 'View outstanding dues' },
    ],
  },
  {
    label: 'Administration',
    permissions: [
      { key: PERMISSIONS.USERS_MANAGE, label: 'Manage employees & permissions' },
      { key: PERMISSIONS.SETTINGS_VIEW, label: 'View shop settings' },
      { key: PERMISSIONS.SETTINGS_MANAGE, label: 'Modify shop settings & branding' },
      { key: PERMISSIONS.AUDIT_VIEW, label: 'View security audit logs' },
    ],
  },
];
