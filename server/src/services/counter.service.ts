import type { ClientSession } from 'mongoose';
import { getReceiptPeriod } from '@shree-ram/shared';
import { CounterModel } from '../database/models/index.js';

export async function nextSequence(
  counterType: string,
  period: string,
  session?: ClientSession,
): Promise<number> {
  const doc = await CounterModel.findOneAndUpdate(
    { counterType, period },
    { $inc: { sequence: 1 } },
    { new: true, upsert: true, session, setDefaultsOnInsert: true },
  );
  return doc.sequence;
}

/**
 * Generates receipt number in format: {PREFIX}{YYMM}-{NNNN}
 * Sequence resets every month in the configured business timezone and expands past 4 digits automatically.
 */
export async function generateReceiptNumber(
  prefix: string,
  timeZone: string,
  session?: ClientSession,
  date: Date = new Date(),
): Promise<string> {
  const cleanPrefix = (prefix || 'REC').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'REC';
  const period = getReceiptPeriod(date, timeZone);
  const seq = await nextSequence(`RECEIPT_${cleanPrefix}`, period, session);
  const padded = String(seq).padStart(4, '0');
  return `${cleanPrefix}${period}-${padded}`;
}

export async function generatePaymentNumber(
  timeZone: string,
  session?: ClientSession,
  date: Date = new Date(),
): Promise<string> {
  const period = getReceiptPeriod(date, timeZone);
  const seq = await nextSequence('PAYMENT', period, session);
  return `PAY${period}-${String(seq).padStart(4, '0')}`;
}

export async function generatePaymentNumbers(
  count: number,
  timeZone: string,
  session?: ClientSession,
  date: Date = new Date(),
): Promise<string[]> {
  if (count <= 0) return [];
  const period = getReceiptPeriod(date, timeZone);
  const doc = await CounterModel.findOneAndUpdate(
    { counterType: 'PAYMENT', period },
    { $inc: { sequence: count } },
    { new: true, upsert: true, session, setDefaultsOnInsert: true },
  );
  const start = doc.sequence - count + 1;
  return Array.from({ length: count }, (_, idx) => `PAY${period}-${String(start + idx).padStart(4, '0')}`);
}

export async function generateCustomerCode(session?: ClientSession): Promise<string> {
  const seq = await nextSequence('CUSTOMER', 'GLOBAL', session);
  return `CUST-${String(seq).padStart(4, '0')}`;
}
