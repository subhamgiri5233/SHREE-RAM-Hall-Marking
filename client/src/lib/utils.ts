import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { QueryClient } from '@tanstack/react-query';
import { formatINR } from '@shree-ram/shared';

const BUSINESS_QUERY_KEYS = [
  'receipts',
  'customers',
  'customer-ledger',
  'payments',
  'dues-summary',
  'dues-aging',
  'dues-list',
  'dashboard-overview',
  'dashboard-summary',
  'dashboard-sales-trend',
  'dashboard-category-sales',
  'dashboard-payment-overview',
  'dashboard-outstanding',
  'dashboard-recent',
] as const;

export function invalidateBusinessQueries(queryClient: QueryClient): void {
  for (const key of BUSINESS_QUERY_KEYS) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export { formatINR };

export function rupeesInputToPaise(val: string | number): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export function paiseToRupeesInput(paise: number): string {
  return (paise / 100).toFixed(2);
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function getCookieValue(name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function getApiErrorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  if (err && typeof err === 'object' && 'response' in err) {
    const resp = (err as { response?: { data?: { message?: string } } }).response;
    if (resp?.data?.message) return resp.data.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Local per-device horizontal calibration for mini thermal printers (-10mm to +10mm).
// Never alters stored receipts, PDFs, or accounting records.
const PRINT_OFFSET_KEY = 'srhm_print_offset_mm';

export function getPrintOffsetMm(): number {
  try {
    if (typeof window === 'undefined') return 0;
    const raw = Number(window.localStorage.getItem(PRINT_OFFSET_KEY));
    if (!Number.isFinite(raw)) return 0;
    return Math.max(-10, Math.min(10, raw));
  } catch {
    return 0;
  }
}

export function setPrintOffsetMm(mm: number): void {
  try {
    if (typeof window === 'undefined') return;
    const clamped = Math.max(-10, Math.min(10, Number.isFinite(mm) ? mm : 0));
    window.localStorage.setItem(PRINT_OFFSET_KEY, String(clamped));
  } catch {
    // Ignore storage access errors
  }
}

export function buildReceiptPrintPageStyle(): string {
  const offsetMm = getPrintOffsetMm();
  const offsetRule = offsetMm !== 0 ? ` transform: translateX(${offsetMm}mm) !important;` : '';
  return `@page { margin: 2mm; } html, body { width: 100% !important; margin: 0 !important; padding: 0 !important; background: #fff !important; text-align: center !important; } .printable-receipt { display: block !important; margin-left: auto !important; margin-right: auto !important; text-align: left !important; float: none !important; position: relative !important; border: none !important; box-shadow: none !important;${offsetRule} } .printable-receipt-watermark { overflow: hidden !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }`;
}
