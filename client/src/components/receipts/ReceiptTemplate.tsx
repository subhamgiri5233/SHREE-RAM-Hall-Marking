import { forwardRef } from 'react';
import {
  formatINR,
  formatQuantity,
  formatReceiptDate,
  type PaperWidth,
  type ReceiptDTO,
} from '@shree-ram/shared';

interface ReceiptTemplateProps {
  receipt: ReceiptDTO;
  paperWidth?: PaperWidth;
  timeZone?: string;
  isDuplicate?: boolean;
  payments?: Array<{ paymentNumber: string; paymentMethod: string; amountInPaise: number }>;
}

/**
 * Monochrome Thermal / A4 Receipt Template closely modeled after the
 * SHREE RAM HALL MARKING reference thermal receipt photograph.
 */
export const ReceiptTemplate = forwardRef<HTMLDivElement, ReceiptTemplateProps>(
  ({ receipt, paperWidth, timeZone = 'Asia/Kolkata', isDuplicate = false, payments = [] }, ref) => {
    const cfg = receipt.shopSnapshot?.receiptFieldConfiguration ?? ({} as Record<string, boolean>);
    const effectiveWidth = paperWidth || receipt.shopSnapshot?.paperWidth || '80mm';
    const isA4 = effectiveWidth === 'A4';
    const widthClass =
      effectiveWidth === '58mm'
        ? 'w-[220px] text-[10px]'
        : isA4
          ? 'w-full max-w-[680px] text-[12px] p-8'
          : 'w-[302px] text-[11px]';

    const receiptDate = formatReceiptDate(receipt.finalizedAt ?? receipt.createdAt, timeZone);

    return (
      <div
        ref={ref}
        data-paper={effectiveWidth}
        className={`printable-receipt relative mx-auto border border-slate-200 bg-white p-4 font-sans text-black shadow-sm ${widthClass}`}
      >
        {/* Subtle centered SR logo watermark (thermal & A4 safe) */}
        <div
          aria-hidden="true"
          className="printable-receipt-watermark pointer-events-none absolute inset-0 z-0 flex select-none items-center justify-center overflow-hidden"
        >
          <img
            src={receipt.shopSnapshot?.receiptLogo || '/branding/sr-receipt-mono.svg'}
            alt=""
            onError={(e) => {
              const img = e.currentTarget;
              if (!img.src.endsWith('/branding/sr-receipt-mono.svg')) {
                img.src = '/branding/sr-receipt-mono.svg';
              }
            }}
            className={
              effectiveWidth === '58mm'
                ? 'h-auto w-28 object-contain opacity-[0.09] grayscale contrast-125'
                : isA4
                  ? 'h-auto w-72 object-contain opacity-[0.08] grayscale contrast-125'
                  : 'h-auto w-40 object-contain opacity-[0.09] grayscale contrast-125'
            }
          />
        </div>

        <div className="relative z-10">
        {/* Monochrome Centered SR Logo */}
        {cfg.showLogo !== false && (
          <div className="mb-1.5 flex justify-center">
            <img
              src={receipt.shopSnapshot?.receiptLogo || '/branding/sr-receipt-mono.svg'}
              alt="SR Logo"
              onError={(e) => {
                const img = e.currentTarget;
                if (!img.src.endsWith('/branding/sr-receipt-mono.svg')) {
                  img.src = '/branding/sr-receipt-mono.svg';
                }
              }}
              className={effectiveWidth === '58mm' ? 'h-12 w-auto object-contain grayscale contrast-200' : 'h-14 w-auto object-contain grayscale contrast-200'}
            />
          </div>
        )}

        {/* Business Name */}
        <h2
          className={`text-center font-serif font-bold tracking-wide text-black ${
            effectiveWidth === '58mm' ? 'text-[12px]' : isA4 ? 'text-xl' : 'text-[14px]'
          }`}
        >
          {receipt.shopSnapshot?.shopName || 'SREE RAM ASSAY AND HALLMARKING CENTRE'}
        </h2>

        {cfg.showShopAddress && receipt.shopSnapshot?.address && (
          <p className="text-center text-[0.85em] leading-tight text-black">
            {receipt.shopSnapshot.address}
          </p>
        )}
        {cfg.showShopPhone && receipt.shopSnapshot?.phone && (
          <p className="text-center text-[0.85em] text-black">Tel: {receipt.shopSnapshot.phone}</p>
        )}
        {cfg.showShopEmail && receipt.shopSnapshot?.email && (
          <p className="text-center text-[0.85em] text-black">{receipt.shopSnapshot.email}</p>
        )}
        {cfg.showGSTIN && receipt.shopSnapshot?.optionalGSTIN && (
          <p className="text-center text-[0.85em] font-medium text-black">
            GSTIN: {receipt.shopSnapshot.optionalGSTIN}
          </p>
        )}

        {isDuplicate && cfg.showDuplicateLabel === true && (
          <div className="mt-1.5 flex justify-center">
            <span className="border border-black px-2 py-0.5 text-[0.8em] font-bold uppercase tracking-wider">
              Duplicate Copy
            </span>
          </div>
        )}

        {receipt.receiptStatus === 'VOID' && (
          <div className="mt-1.5 border-y border-black py-0.5 text-center text-[0.95em] font-bold uppercase tracking-wider">
            *** VOIDED RECEIPT ***
          </div>
        )}
        {receipt.receiptStatus === 'DRAFT' && (
          <div className="mt-1.5 border border-dashed border-black py-0.5 text-center text-[0.85em] font-semibold uppercase">
            Draft Preview — Not Finalized
          </div>
        )}

        {/* Date & Salesperson row (matches reference photo) */}
        <div className="mt-3 flex items-start justify-between gap-2 text-[0.95em]">
          <span>Date {receiptDate}</span>
          {cfg.showSalesperson !== false && (
            <span className="text-right">
              Sales : {receipt.salespersonSnapshot?.name || ''}
            </span>
          )}
        </div>

        <p className="mt-1 text-center font-semibold tracking-tight">
          RCPT# {receipt.receiptNumber || 'DRAFT'}
        </p>

        <p className="my-2 text-center font-medium">Sales Receipt</p>

        {/* Customer block */}
        <div className="mb-2.5 space-y-0.5 break-words text-[0.95em]">
          <div>Customer : {receipt.customerSnapshot?.name || ''}</div>
          {cfg.showCustomerAddress !== false && (
            <div>Address : {receipt.customerSnapshot?.address || ''}</div>
          )}
          {cfg.showCustomerPhone !== false && (
            <div>Tel : {receipt.customerSnapshot?.phone || ''}</div>
          )}
        </div>

        {/* Item table */}
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-dashed border-black">
              <th className="py-1 pr-1 text-left font-medium">Item</th>
              <th className="py-1 px-1 text-right font-medium">Price</th>
              <th className="py-1 px-1 text-right font-medium">Qty</th>
              <th className="py-1 pl-1 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {receipt.items.map((item, idx) => (
              <tr key={`${item.serviceId}-${idx}`} className="align-top">
                <td className="break-words py-1 pr-1 text-left">
                  <div className="font-medium">
                    {cfg.showServiceCode ? item.serviceCodeSnapshot : item.serviceNameSnapshot}
                  </div>
                  {cfg.showServiceCode && item.serviceNameSnapshot !== item.serviceCodeSnapshot && (
                    <div className="text-[0.82em]">{item.serviceNameSnapshot}</div>
                  )}
                  {cfg.showCategoryName && (
                    <div className="text-[0.78em] italic">[{item.categoryNameSnapshot}]</div>
                  )}
                  {item.weightGrams && (
                    <div className="text-[0.82em] font-medium">Wt: {item.weightGrams}g</div>
                  )}
                </td>
                <td className="whitespace-nowrap py-1 px-1 text-right tabular-nums">
                  {formatINR(item.unitPriceInPaise, { symbol: false })}
                </td>
                <td className="whitespace-nowrap py-1 px-1 text-right tabular-nums">
                  {formatQuantity(item.quantity)}
                  {cfg.showBillingUnit ? ` ${item.billingUnitSnapshot}` : ''}
                </td>
                <td className="whitespace-nowrap py-1 pl-1 text-right tabular-nums">
                  {formatINR(item.lineTotalInPaise, { symbol: false })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals */}
        <div className="mt-1.5 border-t border-black pt-1.5 text-[0.95em] tabular-nums">
          {cfg.showSubtotal && (
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatINR(receipt.subtotalInPaise, { symbol: false })}</span>
            </div>
          )}
          {cfg.showDiscount !== false && receipt.discountInPaise > 0 && (
            <div className="flex justify-between">
              <span>Discount</span>
              <span>-{formatINR(receipt.discountInPaise, { symbol: false })}</span>
            </div>
          )}
          {cfg.showTax !== false && receipt.taxInPaise > 0 && (
            <div className="flex justify-between">
              <span>Tax</span>
              <span>{formatINR(receipt.taxInPaise, { symbol: false })}</span>
            </div>
          )}
          <div className="flex justify-between text-[1.06em] font-semibold">
            <span>Grand Total</span>
            <span>{formatINR(receipt.grandTotalInPaise, { symbol: false })}</span>
          </div>
          <div className="flex justify-between">
            <span>Paid Amount</span>
            <span>{formatINR(receipt.paidAmountInPaise, { symbol: false })}</span>
          </div>
          {cfg.showDueAmount !== false && receipt.dueAmountInPaise > 0 && (
            <div className="flex justify-between font-semibold">
              <span>Due Amount</span>
              <span>{formatINR(receipt.dueAmountInPaise, { symbol: false })}</span>
            </div>
          )}
          {cfg.showPaymentStatus !== false && (
            <div className="mt-0.5 flex justify-between text-[0.9em]">
              <span>Status</span>
              <span className="font-medium">{receipt.paymentStatus.replace('_', ' ')}</span>
            </div>
          )}
        </div>

        {cfg.showPaymentBreakdown && payments.length > 0 && (
          <div className="mt-2 border-t border-dashed border-black pt-1.5 text-[0.85em]">
            <div className="mb-0.5 font-semibold">Payment Transactions</div>
            {payments.map((p) => (
              <div key={p.paymentNumber} className="flex justify-between tabular-nums">
                <span>
                  {p.paymentMethod} ({p.paymentNumber})
                </span>
                <span>{formatINR(p.amountInPaise, { symbol: false })}</span>
              </div>
            ))}
          </div>
        )}

        {/* Footer message */}
        <p className="mt-4 text-center italic">
          {receipt.shopSnapshot?.footerMessage || 'Thank you for your business.'}
        </p>
        </div>
      </div>
    );
  },
);
ReceiptTemplate.displayName = 'ReceiptTemplate';
