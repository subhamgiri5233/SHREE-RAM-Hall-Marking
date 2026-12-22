import { PAYMENT_STATUS, type PaymentStatus } from '../constants/permissions.js';

/**
 * AUTHORITATIVE FINANCIAL ARITHMETIC ENGINE
 *
 * Rules:
 * 1. All stored monetary values are integer PAISE (1 INR = 100 paise).
 * 2. Quantities support up to 3 decimal places and are scaled by QTY_SCALE (1000) into BigInt.
 * 3. Percentages (discount %, tax %) are represented in basis points (1% = 100 bps, 100% = 10000 bps).
 *    Or decimals scaled by PCT_SCALE (100) so 18.50% = 1850.
 * 4. Rounding rule: Round Half Away From Zero (standard commercial INR rounding to nearest paisa).
 * 5. No unrounded IEEE-754 floating-point math is ever used for authoritative calculations.
 */

export const QTY_SCALE = 1000n;
export const BPS_DIVISOR = 10000n;

export type DiscountType = 'FIXED' | 'PERCENT';

export interface DiscountInput {
  type: DiscountType;
  /** FIXED => integer paise; PERCENT => basis points (e.g. 500 = 5.00%, max 10000) */
  value: number;
}

export interface LineCalcInput {
  unitPriceInPaise: number;
  /** Quantity string or number with up to 3 decimal places (e.g. 2, 1.25, "0.5") */
  quantity: number | string;
  discount?: DiscountInput | null;
  /** Tax rate in basis points (e.g. 1800 = 18.00%) */
  taxRateBps?: number;
}

export interface LineCalcResult {
  quantityScaled: string;
  grossLineTotalInPaise: number;
  discountInPaise: number;
  taxableAmountInPaise: number;
  taxInPaise: number;
  lineTotalInPaise: number;
}

export interface ReceiptCalcInput {
  lines: LineCalcInput[];
  overallDiscount?: DiscountInput | null;
}

export interface ReceiptCalcResult {
  lines: LineCalcResult[];
  subtotalInPaise: number;
  itemDiscountTotalInPaise: number;
  overallDiscountInPaise: number;
  discountInPaise: number;
  taxInPaise: number;
  grandTotalInPaise: number;
}

/**
 * Round Half Away From Zero for integer division numerator / denominator (denominator > 0n).
 */
export function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new Error('Denominator must be positive');
  }
  const sign = numerator < 0n ? -1n : 1n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const quotient = absNum / denominator;
  const remainder = absNum % denominator;
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;
  return sign * rounded;
}

/**
 * Parse a decimal quantity into scaled BigInt (scale 1000, max 3 decimal places).
 */
export function parseQuantityToScaled(quantity: number | string): bigint {
  const str = typeof quantity === 'number' ? String(quantity) : quantity.trim();
  if (!/^\d+(\.\d{1,3})?$/.test(str)) {
    throw new Error(`Invalid quantity "${str}". Must be a positive number with up to 3 decimals.`);
  }
  const [intPart, fracPart = ''] = str.split('.');
  const paddedFrac = fracPart.padEnd(3, '0');
  const scaled = BigInt(intPart) * QTY_SCALE + BigInt(paddedFrac);
  if (scaled <= 0n) {
    throw new Error('Quantity must be greater than zero.');
  }
  return scaled;
}

/**
 * Convert integer INR string or decimal INR string (e.g., "88.50") to integer paise.
 */
export function rupeesToPaise(rupees: number | string): number {
  const str = typeof rupees === 'number' ? rupees.toFixed(2) : rupees.trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(str)) {
    throw new Error(`Invalid currency amount "${str}".`);
  }
  const negative = str.startsWith('-');
  const clean = negative ? str.slice(1) : str;
  const [intPart, fracPart = ''] = clean.split('.');
  const paise = BigInt(intPart) * 100n + BigInt(fracPart.padEnd(2, '0'));
  const result = negative ? -paise : paise;
  assertSafeInteger(result, 'rupeesToPaise');
  return Number(result);
}

/**
 * Convert percentage number/string (e.g., 18 or "18.5") to basis points (1800 or 1850).
 */
export function percentToBps(percent: number | string): number {
  const str = typeof percent === 'number' ? String(percent) : percent.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    throw new Error(`Invalid percentage "${str}". Max 2 decimal places allowed.`);
  }
  const [intPart, fracPart = ''] = str.split('.');
  const bps = Number(BigInt(intPart) * 100n + BigInt(fracPart.padEnd(2, '0')));
  if (bps < 0 || bps > 10000) {
    throw new Error('Percentage must be between 0 and 100.');
  }
  return bps;
}

function assertSafeInteger(val: bigint, context: string): void {
  if (val > BigInt(Number.MAX_SAFE_INTEGER) || val < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error(`Monetary overflow in ${context}`);
  }
}

export function assertNonNegativePaise(amount: number, fieldName: string): void {
  if (!Number.isInteger(amount) || amount < 0) {
    throw new Error(`${fieldName} must be a non-negative integer in paise.`);
  }
}

export function calculateDiscountInPaise(baseInPaise: bigint, discount?: DiscountInput | null): bigint {
  if (!discount || discount.value === 0) return 0n;
  if (!Number.isInteger(discount.value) || discount.value < 0) {
    throw new Error('Discount value must be a non-negative integer.');
  }
  if (discount.type === 'FIXED') {
    const disc = BigInt(discount.value);
    if (disc > baseInPaise) {
      throw new Error('Discount cannot exceed the taxable/gross amount.');
    }
    return disc;
  }
  if (discount.type === 'PERCENT') {
    if (discount.value > 10000) {
      throw new Error('Percentage discount cannot exceed 100%.');
    }
    return divRoundHalfUp(baseInPaise * BigInt(discount.value), BPS_DIVISOR);
  }
  throw new Error('Invalid discount type.');
}

export function calculateLine(input: LineCalcInput): LineCalcResult {
  assertNonNegativePaise(input.unitPriceInPaise, 'unitPriceInPaise');
  const qtyScaled = parseQuantityToScaled(input.quantity);
  const price = BigInt(input.unitPriceInPaise);

  // Gross line total = unitPrice * qty / QTY_SCALE, rounded half away from zero
  const gross = divRoundHalfUp(price * qtyScaled, QTY_SCALE);
  const discount = calculateDiscountInPaise(gross, input.discount);
  const taxable = gross - discount;

  const taxBps = input.taxRateBps ?? 0;
  if (!Number.isInteger(taxBps) || taxBps < 0 || taxBps > 10000) {
    throw new Error('taxRateBps must be an integer between 0 and 10000.');
  }
  const tax = taxBps > 0 ? divRoundHalfUp(taxable * BigInt(taxBps), BPS_DIVISOR) : 0n;
  const lineTotal = taxable + tax;

  assertSafeInteger(gross, 'grossLineTotalInPaise');
  assertSafeInteger(discount, 'discountInPaise');
  assertSafeInteger(taxable, 'taxableAmountInPaise');
  assertSafeInteger(tax, 'taxInPaise');
  assertSafeInteger(lineTotal, 'lineTotalInPaise');

  return {
    quantityScaled: qtyScaled.toString(),
    grossLineTotalInPaise: Number(gross),
    discountInPaise: Number(discount),
    taxableAmountInPaise: Number(taxable),
    taxInPaise: Number(tax),
    lineTotalInPaise: Number(lineTotal),
  };
}

/**
 * Calculate receipt totals from line items and optional overall discount.
 * When an overall discount is applied on top of taxable lines with tax,
 * it is deducted proportionally from the pre-tax subtotal so tax remains exact.
 * If no lines have tax, overall discount is deducted straight from subtotal.
 */
export function calculateReceipt(input: ReceiptCalcInput): ReceiptCalcResult {
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new Error('Receipt must contain at least one item.');
  }

  const lines = input.lines.map(calculateLine);
  let subtotal = 0n;
  let itemDiscounts = 0n;
  let totalTaxableAfterItemDisc = 0n;
  let totalTaxBeforeOverall = 0n;

  for (const line of lines) {
    subtotal += BigInt(line.grossLineTotalInPaise);
    itemDiscounts += BigInt(line.discountInPaise);
    totalTaxableAfterItemDisc += BigInt(line.taxableAmountInPaise);
    totalTaxBeforeOverall += BigInt(line.taxInPaise);
  }

  const overallDiscount = calculateDiscountInPaise(totalTaxableAfterItemDisc, input.overallDiscount);

  let finalTax = totalTaxBeforeOverall;
  if (overallDiscount > 0n && totalTaxableAfterItemDisc > 0n && totalTaxBeforeOverall > 0n) {
    // Recompute tax proportionally to remaining taxable base
    finalTax = divRoundHalfUp(
      totalTaxBeforeOverall * (totalTaxableAfterItemDisc - overallDiscount),
      totalTaxableAfterItemDisc,
    );
  }

  const totalDiscount = itemDiscounts + overallDiscount;
  const grandTotal = subtotal - totalDiscount + finalTax;

  assertSafeInteger(subtotal, 'subtotalInPaise');
  assertSafeInteger(totalDiscount, 'discountInPaise');
  assertSafeInteger(finalTax, 'taxInPaise');
  assertSafeInteger(grandTotal, 'grandTotalInPaise');

  return {
    lines,
    subtotalInPaise: Number(subtotal),
    itemDiscountTotalInPaise: Number(itemDiscounts),
    overallDiscountInPaise: Number(overallDiscount),
    discountInPaise: Number(totalDiscount),
    taxInPaise: Number(finalTax),
    grandTotalInPaise: Number(grandTotal),
  };
}

export function calculateDueInPaise(
  grandTotalInPaise: number,
  paidAmountInPaise: number,
  creditAdjustmentInPaise = 0,
): number {
  assertNonNegativePaise(grandTotalInPaise, 'grandTotalInPaise');
  assertNonNegativePaise(paidAmountInPaise, 'paidAmountInPaise');
  assertNonNegativePaise(creditAdjustmentInPaise, 'creditAdjustmentInPaise');
  const due = grandTotalInPaise - paidAmountInPaise - creditAdjustmentInPaise;
  return due < 0 ? 0 : due;
}

export function derivePaymentStatus(
  grandTotalInPaise: number,
  paidAmountInPaise: number,
  creditAdjustmentInPaise = 0,
): PaymentStatus {
  const due = calculateDueInPaise(grandTotalInPaise, paidAmountInPaise, creditAdjustmentInPaise);
  if (due === 0 && (grandTotalInPaise === 0 || paidAmountInPaise + creditAdjustmentInPaise >= grandTotalInPaise)) {
    return PAYMENT_STATUS.PAID;
  }
  if (paidAmountInPaise > 0 || creditAdjustmentInPaise > 0) {
    return PAYMENT_STATUS.PARTIALLY_PAID;
  }
  return PAYMENT_STATUS.UNPAID;
}

export function calculateCollectionPercentage(collectedInPaise: number, billedInPaise: number): number {
  if (!Number.isFinite(billedInPaise) || billedInPaise <= 0) return 0;
  if (!Number.isFinite(collectedInPaise) || collectedInPaise <= 0) return 0;
  const pctTimes100 = divRoundHalfUp(BigInt(Math.round(collectedInPaise)) * 10000n, BigInt(Math.round(billedInPaise)));
  return Number(pctTimes100) / 100;
}

/**
 * Format integer paise into Indian numbering system, e.g., ₹1,25,000.00
 */
export function formatINR(paise: number, options?: { symbol?: boolean; decimals?: number }): string {
  const symbol = options?.symbol ?? true;
  const decimals = options?.decimals ?? 2;
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const negative = safe < 0;
  const absPaise = Math.abs(safe);
  const rupees = Math.floor(absPaise / 100);
  const frac = String(absPaise % 100).padStart(2, '0');

  const formattedInt = rupees.toLocaleString('en-IN');
  const numStr = decimals === 0 ? formattedInt : `${formattedInt}.${frac.slice(0, decimals)}`;
  const prefix = negative ? '-' : '';
  return symbol ? `${prefix}₹${numStr}` : `${prefix}${numStr}`;
}

/**
 * Format quantity without unnecessary trailing zeroes (e.g. 2.000 -> "2", 1.250 -> "1.25").
 */
export function formatQuantity(quantity: number | string): string {
  const num = typeof quantity === 'string' ? Number(quantity) : quantity;
  if (!Number.isFinite(num)) return String(quantity);
  return Number(num.toFixed(3)).toString();
}

/**
 * Prevent spreadsheet formula injection (OWASP CSV Injection defense).
 */
export function sanitizeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const needsFormulaGuard = /^[=+\-@\t\r]/.test(str);
  const safe = needsFormulaGuard ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
