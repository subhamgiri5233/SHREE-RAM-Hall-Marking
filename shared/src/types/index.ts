import type {
  DashboardPeriodPreset,
  PaperWidth,
  PaymentStatus,
  PaymentTransactionStatus,
  Permission,
  ReceiptStatus,
  UserRole,
} from '../constants/permissions.js';

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
  requestId?: string;
  meta?: PaginationMeta;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface UserDTO {
  id: string;
  name: string;
  username: string;
  email: string;
  phone: string;
  role: UserRole;
  permissions: Permission[];
  isActive: boolean;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface ReceiptFieldConfigDTO {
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
}

export interface TaxConfigDTO {
  enabled: boolean;
  label: string;
  rateBps: number;
}

export interface MarketRatesDTO {
  kolkata24kPer10gInPaise: number | null;
  kolkata22kPer10gInPaise: number | null;
  publishedDate: string | null; // YYYY-MM-DD
  sourceName: string;
  gstIncluded: boolean;
  updatedAt: string | null;
}

export interface ShopSettingsDTO {
  id: string;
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
  taxConfiguration: TaxConfigDTO;
  receiptFieldConfiguration: ReceiptFieldConfigDTO;
  paymentMethods: string[];
  allowEmployeeDiscounts: boolean;
  allowEmployeePriceOverrides: boolean;
  defaultDueDays: number;
  defaultDashboardPeriod: DashboardPeriodPreset;
  maxCategoriesLimit: number;
  marketRates?: MarketRatesDTO;
  updatedAt: string;
}

export interface CategoryDTO {
  id: string;
  name: string;
  code: string;
  description: string;
  parentCategoryId: string | null;
  parentCategoryName?: string | null;
  icon: string;
  color: string;
  displayOrder: number;
  isActive: boolean;
  archivedAt: string | null;
  serviceCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceDTO {
  id: string;
  name: string;
  code: string;
  categoryId: string;
  categoryName?: string;
  categoryColor?: string;
  description: string;
  priceInPaise: number;
  billingUnit: string;
  minimumQuantity: number;
  maximumQuantity: number | null;
  allowDecimalQuantity: boolean;
  taxConfiguration: TaxConfigDTO;
  isActive: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerDTO {
  id: string;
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
  totalBilledInPaise?: number;
  totalReceivedInPaise?: number;
  outstandingDueInPaise?: number;
  receiptCount?: number;
  lastPaymentAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReceiptItemDTO {
  serviceId: string;
  serviceNameSnapshot: string;
  serviceCodeSnapshot: string;
  categoryId: string;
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

export interface ReceiptDTO {
  id: string;
  receiptNumber: string | null;
  customerId: string | null;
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
    receiptFieldConfiguration: ReceiptFieldConfigDTO;
  };
  salespersonSnapshot: {
    id: string;
    name: string;
    username: string;
  };
  items: ReceiptItemDTO[];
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
  dueDate: string | null;
  customerReference: string;
  notes: string;
  finalizedAt: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  reprintCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentDTO {
  id: string;
  paymentNumber: string;
  customerId: string | null;
  customerName?: string;
  amountInPaise: number;
  paymentMethod: string;
  transactionReference: string;
  transactionStatus: PaymentTransactionStatus;
  notes: string;
  recordedBy: string;
  recordedByName?: string;
  receivedAt: string;
  allocations?: Array<{
    receiptId: string;
    receiptNumber: string | null;
    amountInPaise: number;
  }>;
  createdAt: string;
}

export interface DashboardSummaryDTO {
  period: {
    preset: DashboardPeriodPreset;
    label: string;
    startDate: string | null;
    endDate: string | null;
    timeZone: string;
  };
  totalSalesInPaise: number;
  totalReceivedInPaise: number;
  cohortCollectedInPaise: number;
  totalOutstandingDuesInPaise: number;
  allTimeOutstandingDuesInPaise: number;
  totalReceipts: number;
  totalCustomers: number;
  todaySalesInPaise: number;
  todayReceivedInPaise: number;
  todayNewOutstandingInPaise: number;
  paidReceiptsCount: number;
  partiallyPaidReceiptsCount: number;
  unpaidReceiptsCount: number;
  collectionPercentage: number;
}
