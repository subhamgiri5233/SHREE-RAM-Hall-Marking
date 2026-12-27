import { forwardRef } from 'react';
import {
  formatDisplayDate,
  formatDisplayDateTime,
  formatINR,
  formatQuantity,
  type PaperWidth,
  type PaymentStatus,
  type ReceiptDTO,
} from '@shree-ram/shared';

export interface CombinedSummaryGroup {
  baseReceiptNumber: string;
  slips: Array<{ receipt: ReceiptDTO; subLabel: string }>;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  salespersonLabel: string;
  latestDate: string;
  totalInPaise: number;
  paidInPaise: number;
  dueInPaise: number;
  paymentStatus: PaymentStatus;
  customerTotalDueInPaise: number;
  customerUnpaidReceiptsCount: number;
}

interface CombinedSummaryTemplateProps {
  group: CombinedSummaryGroup;
  paperWidth?: PaperWidth;
  timeZone?: string;
  shop?: {
    shopName?: string;
    address?: string;
    phone?: string;
    email?: string;
    optionalGSTIN?: string;
    receiptLogo?: string;
    footerMessage?: string;
  };
}

/**
 * Monochrome Thermal / A4 Combined Summary Statement for a customer's
 * grouped same-day slips (.a, .b, ...), emphasizing total balance due.
 */
export const CombinedSummaryTemplate = forwardRef<HTMLDivElement, CombinedSummaryTemplateProps>(
  ({ group, paperWidth = '80mm', timeZone = 'Asia/Kolkata', shop }, ref) => {
    const isA4 = paperWidth === 'A4';
    const is58 = paperWidth === '58mm';
    const widthClass = is58
      ? 'w-[220px] text-[10px]'
      : isA4
        ? 'w-full max-w-[680px] text-[12px] p-8'
        : 'w-[302px] text-[11px]';

    const logoSrc = shop?.receiptLogo || '/branding/sr-receipt-mono.svg';
    const otherDaysDuePaise = Math.max(0, group.customerTotalDueInPaise - group.dueInPaise);
    const hasOtherDaysDue = otherDaysDuePaise > 0;
    const customerAddress =
      group.customerAddress ||
      group.slips.find((s) => s.receipt.customerSnapshot?.address)?.receipt.customerSnapshot
        .address ||
      '';

    return (
      <div
        ref={ref}
        data-paper={paperWidth}
        className={`printable-receipt relative mx-auto border border-slate-200 bg-white p-4 font-sans text-black shadow-sm ${widthClass}`}
      >
        {/* Subtle centered SR logo watermark (thermal & A4 safe) */}
        <div
          aria-hidden="true"
          className="printable-receipt-watermark pointer-events-none absolute inset-0 z-0 flex select-none items-center justify-center overflow-hidden"
        >
          <img
            src={logoSrc}
            alt=""
            onError={(e) => {
              const img = e.currentTarget;
              if (!img.src.endsWith('/branding/sr-receipt-mono.svg')) {
                img.src = '/branding/sr-receipt-mono.svg';
              }
            }}
            className={
              is58
                ? 'h-auto w-28 object-contain opacity-[0.09] grayscale contrast-125'
                : isA4
                  ? 'h-auto w-72 object-contain opacity-[0.08] grayscale contrast-125'
                  : 'h-auto w-40 object-contain opacity-[0.09] grayscale contrast-125'
            }
          />
        </div>

        <div className="relative z-10">
          {/* Header Logo */}
          <div className="mb-1.5 flex justify-center">
            <img
              src={logoSrc}
              alt="SR Logo"
              onError={(e) => {
                const img = e.currentTarget;
                if (!img.src.endsWith('/branding/sr-receipt-mono.svg')) {
                  img.src = '/branding/sr-receipt-mono.svg';
                }
              }}
              className={
                is58
                  ? 'h-12 w-auto object-contain grayscale contrast-200'
                  : 'h-14 w-auto object-contain grayscale contrast-200'
              }
            />
          </div>

          <h2
            className={`text-center font-serif font-bold tracking-wide text-black ${
              is58 ? 'text-[12px]' : isA4 ? 'text-xl' : 'text-[14px]'
            }`}
          >
            {shop?.shopName || 'SREE RAM ASSAY AND HALLMARKING CENTRE'}
          </h2>
          {shop?.address && (
            <p className="text-center text-[0.85em] leading-tight text-black">{shop.address}</p>
          )}
          {shop?.phone && (
            <p className="text-center text-[0.85em] text-black">Tel: {shop.phone}</p>
          )}
          {shop?.optionalGSTIN && (
            <p className="text-center text-[0.85em] font-medium text-black">
              GSTIN: {shop.optionalGSTIN}
            </p>
          )}

          {/* Statement Title */}
          <div className="my-2.5 border-y border-black py-1 text-center">
            <div className="text-[1em] font-bold uppercase tracking-wider">
              Combined Summary Statement
            </div>
            <div className="text-[0.82em]">
              Ref: {group.baseReceiptNumber} ({group.slips.length} slips)
            </div>
          </div>

          {/* Customer & Date Info */}
          <div className="mb-2 space-y-0.5 break-words text-[0.92em]">
            <div className="flex justify-between gap-2">
              <span>Date: {formatDisplayDate(group.latestDate, timeZone)}</span>
              <span className="text-right">By: {group.salespersonLabel}</span>
            </div>
            <div className="font-semibold">Customer: {group.customerName}</div>
            {group.customerPhone && <div>Tel: {group.customerPhone}</div>}
            {customerAddress && <div>Address: {customerAddress}</div>}
          </div>

          {/* Slip-by-Slip Breakdown */}
          <div className="border-t border-dashed border-black pt-1.5">
            <div className="mb-1 flex justify-between text-[0.85em] font-bold uppercase">
              <span>Slip / Items</span>
              <span>Amt / Due</span>
            </div>

            <div className="space-y-2">
              {group.slips.map(({ receipt, subLabel }) => (
                <div
                  key={receipt.id}
                  className="border-b border-dotted border-black/60 pb-1.5 last:border-b-0"
                >
                  <div className="flex items-start justify-between gap-2 font-bold">
                    <div className="min-w-0">
                      <span>{subLabel}</span>
                      {receipt.receiptNumber &&
                        receipt.receiptNumber !== group.baseReceiptNumber && (
                          <span className="ml-1 text-[0.82em] font-normal">
                            ({receipt.receiptNumber})
                          </span>
                        )}
                      <div className="text-[0.8em] font-normal">
                        {formatDisplayDateTime(receipt.finalizedAt || receipt.createdAt, timeZone)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div>{formatINR(receipt.grandTotalInPaise)}</div>
                      <div className="text-[0.82em] font-normal">
                        Paid: {formatINR(receipt.paidAmountInPaise)}
                      </div>
                    </div>
                  </div>

                  {/* Compact item summary inside each slip */}
                  {receipt.items.length > 0 && (
                    <div className="mt-0.5 space-y-0.5 pl-1.5 text-[0.85em]">
                      {receipt.items.map((item, idx) => (
                        <div key={`${item.serviceId}-${idx}`} className="flex justify-between gap-2">
                          <span className="min-w-0 break-words">
                            • {item.serviceNameSnapshot} × {formatQuantity(item.quantity)}
                            {item.weightGrams ? ` (${item.weightGrams}g)` : ''}
                          </span>
                          <span className="shrink-0 tabular-nums">
                            {formatINR(item.lineTotalInPaise)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Per-slip status & due */}
                  <div className="mt-0.5 flex items-center justify-between text-[0.85em]">
                    <span className="font-medium uppercase">
                      {receipt.paymentStatus === 'PARTIALLY_PAID'
                        ? 'PARTIAL'
                        : receipt.paymentStatus}
                    </span>
                    <span className="font-bold tabular-nums">
                      {receipt.dueAmountInPaise > 0
                        ? `Due: ${formatINR(receipt.dueAmountInPaise)}`
                        : 'Paid'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Combined Totals */}
          <div className="mt-2 space-y-1 border-t border-black pt-1.5 text-[0.95em] tabular-nums">
            <div className="flex justify-between">
              <span>Combined Total ({group.slips.length} slips)</span>
              <span className="font-bold">{formatINR(group.totalInPaise)}</span>
            </div>
            <div className="flex justify-between">
              <span>Total Received</span>
              <span className="font-semibold">{formatINR(group.paidInPaise)}</span>
            </div>
            <div className="flex justify-between">
              <span>Status</span>
              <span className="font-bold uppercase">
                {group.paymentStatus === 'PARTIALLY_PAID' ? 'PARTIAL' : group.paymentStatus}
              </span>
            </div>
          </div>

          {/* Highlighted Due Summary Box */}
          <div className="mt-2.5 border-2 border-black px-2.5 py-2 text-center">
            <div className="text-[0.82em] font-bold uppercase tracking-wider">
              {group.dueInPaise > 0
                ? hasOtherDaysDue
                  ? 'Total Due (These Slips)'
                  : 'Total Balance Due'
                : 'These Slips Status'}
            </div>
            <div
              className={`font-bold tabular-nums ${
                is58 ? 'text-[16px]' : isA4 ? 'text-2xl' : 'text-[19px]'
              }`}
            >
              {group.dueInPaise > 0 ? formatINR(group.dueInPaise) : 'NIL (PAID)'}
            </div>

            {hasOtherDaysDue && (
              <div className="mt-1.5 space-y-0.5 border-t border-dashed border-black pt-1 text-[0.88em]">
                <div className="flex justify-between">
                  <span>Previous Days Due</span>
                  <span className="font-semibold tabular-nums">
                    {formatINR(otherDaysDuePaise)}
                  </span>
                </div>
                <div className="flex justify-between text-[1.08em] font-bold">
                  <span>Grand Total Due</span>
                  <span className="tabular-nums">
                    {formatINR(group.customerTotalDueInPaise)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="mt-3 space-y-0.5 border-t border-dashed border-black pt-1.5 text-center text-[0.82em]">
            <p className="font-medium">
              {shop?.footerMessage || 'Thank you for your business.'}
            </p>
            <p className="text-[0.9em]">
              Combined summary statement — individual slips remain valid.
            </p>
          </div>
        </div>
      </div>
    );
  },
);

CombinedSummaryTemplate.displayName = 'CombinedSummaryTemplate';
