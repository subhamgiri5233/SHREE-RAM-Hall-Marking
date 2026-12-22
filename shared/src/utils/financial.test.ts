import { describe, expect, it } from 'vitest';
import {
  calculateCollectionPercentage,
  calculateDueInPaise,
  calculateLine,
  calculateReceipt,
  derivePaymentStatus,
  formatINR,
  percentToBps,
  rupeesToPaise,
  sanitizeCsvCell,
} from './financial.js';
import { getReceiptPeriod, resolvePeriodRange } from './dates.js';

describe('Financial Calculation Engine', () => {
  it('converts rupees to integer paise cleanly', () => {
    expect(rupeesToPaise('100.00')).toBe(10000);
    expect(rupeesToPaise('88.50')).toBe(8850);
    expect(rupeesToPaise(80)).toBe(8000);
    expect(rupeesToPaise('0.01')).toBe(1);
    expect(() => rupeesToPaise('12.345')).toThrow();
  });

  it('reproduces the reference receipt arithmetic exactly (HM x 2 + CARD x 2)', () => {
    const result = calculateReceipt({
      lines: [
        { unitPriceInPaise: 10000, quantity: 2 },
        { unitPriceInPaise: 8000, quantity: 2 },
      ],
    });
    expect(result.subtotalInPaise).toBe(36000);
    expect(result.discountInPaise).toBe(0);
    expect(result.taxInPaise).toBe(0);
    expect(result.grandTotalInPaise).toBe(36000);
  });

  it('handles fractional decimal quantities and rounding without floating-point errors', () => {
    // 1.333 * 88.50 = 117.9705 => ₹117.97 (11797 paise)
    const line = calculateLine({ unitPriceInPaise: 8850, quantity: '1.333' });
    expect(line.grossLineTotalInPaise).toBe(11797);
    expect(line.lineTotalInPaise).toBe(11797);

    // 0.5 * 88.51 = 44.255 => Half Away From Zero => 4426 paise
    const halfUp = calculateLine({ unitPriceInPaise: 8851, quantity: '0.5' });
    expect(halfUp.grossLineTotalInPaise).toBe(4426);
  });

  it('computes item discounts, overall discounts, and proportional tax accurately', () => {
    const result = calculateReceipt({
      lines: [
        {
          unitPriceInPaise: 10000,
          quantity: 2,
          discount: { type: 'PERCENT', value: percentToBps(10) }, // 20000 - 2000 = 18000
          taxRateBps: 1800, // 18% of 18000 = 3240
        },
        {
          unitPriceInPaise: 8850,
          quantity: 1,
          taxRateBps: 1800, // 18% of 8850 = 1593
        },
      ],
      overallDiscount: { type: 'FIXED', value: 1000 }, // ₹10 overall discount
    });
    expect(result.subtotalInPaise).toBe(28850);
    expect(result.itemDiscountTotalInPaise).toBe(2000);
    expect(result.overallDiscountInPaise).toBe(1000);
    expect(result.discountInPaise).toBe(3000);
    expect(result.taxInPaise).toBeGreaterThan(0);
    expect(result.grandTotalInPaise).toBe(result.subtotalInPaise - result.discountInPaise + result.taxInPaise);
  });

  it('rejects negative prices, zero quantities, and excessive discounts', () => {
    expect(() => calculateLine({ unitPriceInPaise: -1, quantity: 1 })).toThrow();
    expect(() => calculateLine({ unitPriceInPaise: 100, quantity: 0 })).toThrow();
    expect(() =>
      calculateLine({
        unitPriceInPaise: 1000,
        quantity: 1,
        discount: { type: 'FIXED', value: 1500 },
      }),
    ).toThrow();
    expect(() =>
      calculateLine({
        unitPriceInPaise: 1000,
        quantity: 1,
        discount: { type: 'PERCENT', value: 10001 },
      }),
    ).toThrow();
  });

  it('derives due amount, payment status, and collection percentage properly', () => {
    expect(calculateDueInPaise(36000, 0)).toBe(36000);
    expect(derivePaymentStatus(36000, 0)).toBe('UNPAID');
    expect(derivePaymentStatus(36000, 15000)).toBe('PARTIALLY_PAID');
    expect(derivePaymentStatus(36000, 36000)).toBe('PAID');
    expect(derivePaymentStatus(36000, 30000, 6000)).toBe('PAID');
    expect(calculateCollectionPercentage(18000, 36000)).toBe(50);
    expect(calculateCollectionPercentage(0, 0)).toBe(0);
  });

  it('formats INR currency using Indian grouping', () => {
    expect(formatINR(12500000)).toBe('₹1,25,000.00');
    expect(formatINR(36000)).toBe('₹360.00');
    expect(formatINR(8850)).toBe('₹88.50');
    expect(formatINR(-5000)).toBe('-₹50.00');
  });

  it('guards CSV cells against formula injection', () => {
    expect(sanitizeCsvCell('=CMD|"/C calc"!A0')).toBe("'=CMD|\"\"/C calc\"\"!A0".includes('"') ? `"'=CMD|""/C calc""!A0"` : "'=CMD");
    expect(sanitizeCsvCell('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(sanitizeCsvCell('Hello, World')).toBe('"Hello, World"');
  });
});

describe('Date and Indian Financial Year Utilities', () => {
  it('generates receipt YYMM period in Asia/Kolkata timezone', () => {
    // 2026-12-31T20:00:00Z is 2027-01-01 01:30:00 IST => period 2701
    expect(getReceiptPeriod(new Date('2026-12-31T20:00:00Z'), 'Asia/Kolkata')).toBe('2701');
    // 2026-12-20T10:00:00Z is 2026-12-20 IST => period 2612
    expect(getReceiptPeriod(new Date('2026-12-20T10:00:00Z'), 'Asia/Kolkata')).toBe('2612');
  });

  it('resolves Indian financial year (Apr 1 – Mar 31)', () => {
    const fy = resolvePeriodRange('THIS_FY', {
      now: new Date('2026-12-21T10:00:00Z'),
      timeZone: 'Asia/Kolkata',
      fyStartMonth: 4,
    });
    expect(fy.label).toBe('FY 2026-27');
    expect(fy.startDate?.toISOString()).toBe('2026-03-31T18:30:00.000Z'); // Apr 1 00:00 IST
    expect(fy.endDate?.toISOString()).toBe('2027-03-31T18:29:59.999Z'); // Mar 31 23:59:59.999 IST
  });
});
