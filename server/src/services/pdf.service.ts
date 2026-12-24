import puppeteer from 'puppeteer';
import {
  formatINR,
  formatQuantity,
  formatReceiptDate,
  type PaperWidth,
  type ReceiptDTO,
} from '@shree-ram/shared';
import { env } from '../config/env.js';
import { AppError } from '../errors/AppError.js';
import { escapeHtml } from '../utils/http.js';

const INLINE_SR_THERMAL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 110" width="90" height="55" style="display:block;margin:0 auto 4px auto;">
  <rect x="8" y="4" width="164" height="102" fill="#000"/>
  <polygon points="90,12 98,19 90,26 82,19" fill="none" stroke="#fff" stroke-width="2"/>
  <text x="76" y="84" font-family="Georgia,serif" font-size="68" font-weight="700" fill="#fff" text-anchor="middle">S</text>
  <text x="106" y="88" font-family="Georgia,serif" font-size="66" fill="#fff" text-anchor="middle">R</text>
</svg>`;

async function htmlToPdfBuffer(html: string, paperWidth: PaperWidth): Promise<Buffer> {
  let browser: Awaited<ReturnType<typeof puppeteer.launch>>;
  try {
    browser = await puppeteer.launch({
      headless: env.PUPPETEER_HEADLESS,
      ...(env.PUPPETEER_EXECUTABLE_PATH ? { executablePath: env.PUPPETEER_EXECUTABLE_PATH } : {}),
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-extensions',
      ],
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/Could not find Chrome|Failed to launch|ENOENT|executable/i.test(msg)) {
      throw new AppError(
        'Server-side PDF generation is unavailable on this host (Chromium is not installed). Please use the Print button and choose "Save as PDF".',
        503,
        'PDF_ENGINE_UNAVAILABLE',
      );
    }
    throw err;
  }

  try {
    const page = await browser.newPage();
    // Security: Block all external network requests / URL navigation during PDF rendering
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('data:') || url === 'about:blank') {
        req.continue();
      } else {
        req.abort();
      }
    });

    await page.setJavaScriptEnabled(false);
    await page.setContent(html, { waitUntil: 'domcontentloaded' });

    const pdfBytes =
      paperWidth === 'A4'
        ? await page.pdf({
            format: 'A4',
            printBackground: true,
            margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' },
          })
        : await page.pdf({
            width: paperWidth,
            height: '240mm',
            printBackground: true,
            margin: { top: '2mm', right: '2mm', bottom: '6mm', left: '2mm' },
          });

    return Buffer.from(pdfBytes);
  } finally {
    await browser.close();
  }
}

export async function renderReceiptPdf(
  receipt: ReceiptDTO,
  options: {
    paperWidth: PaperWidth;
    timeZone: string;
    duplicate?: boolean;
    payments?: Array<{ paymentNumber: string; paymentMethod: string; amountInPaise: number }>;
  },
): Promise<Buffer> {
  const cfg = receipt.shopSnapshot.receiptFieldConfiguration ?? ({} as Record<string, boolean>);
  const receiptDate = formatReceiptDate(
    receipt.finalizedAt ?? receipt.createdAt,
    options.timeZone,
  );
  const isA4 = options.paperWidth === 'A4';
  const baseFontSize = options.paperWidth === '58mm' ? '9px' : isA4 ? '12px' : '11px';

  const rowsHtml = receipt.items
    .map((item) => {
      const labelParts = [escapeHtml(cfg.showServiceCode ? item.serviceCodeSnapshot : item.serviceNameSnapshot)];
      if (cfg.showServiceCode && item.serviceNameSnapshot !== item.serviceCodeSnapshot) {
        labelParts.push(`<div style="font-size:0.85em;color:#333;">${escapeHtml(item.serviceNameSnapshot)}</div>`);
      }
      if (cfg.showCategoryName) {
        labelParts.push(`<div style="font-size:0.8em;color:#555;">[${escapeHtml(item.categoryNameSnapshot)}]</div>`);
      }
      if (item.weightGrams) {
        labelParts.push(`<div style="font-size:0.8em;color:#000;font-weight:600;">Wt: ${escapeHtml(item.weightGrams)} g</div>`);
      }
      const qtyLabel = `${escapeHtml(formatQuantity(item.quantity))}${cfg.showBillingUnit ? ` ${escapeHtml(item.billingUnitSnapshot)}` : ''}`;
      return `
        <tr>
          <td style="text-align:left;vertical-align:top;padding:3px 2px;word-break:break-word;">${labelParts.join('')}</td>
          <td style="text-align:right;vertical-align:top;padding:3px 2px;font-variant-numeric:tabular-nums;">${escapeHtml(formatINR(item.unitPriceInPaise, { symbol: false }))}</td>
          <td style="text-align:right;vertical-align:top;padding:3px 2px;font-variant-numeric:tabular-nums;">${qtyLabel}</td>
          <td style="text-align:right;vertical-align:top;padding:3px 2px;font-variant-numeric:tabular-nums;">${escapeHtml(formatINR(item.lineTotalInPaise, { symbol: false }))}</td>
        </tr>`;
    })
    .join('');

  const paymentsHtml =
    cfg.showPaymentBreakdown && options.payments && options.payments.length > 0
      ? `<div style="border-top:1px dashed #000;margin-top:6px;padding-top:4px;font-size:0.9em;">
          <div style="font-weight:700;margin-bottom:2px;">Payments Received</div>
          ${options.payments
            .map(
              (p) =>
                `<div style="display:flex;justify-content:space-between;"><span>${escapeHtml(p.paymentMethod)} (${escapeHtml(p.paymentNumber)})</span><span>${escapeHtml(formatINR(p.amountInPaise, { symbol: false }))}</span></div>`,
            )
            .join('')}
        </div>`
      : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(receipt.receiptNumber ?? 'Receipt')}</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: ${isA4 ? '10px' : '2px'};
    font-family: 'Helvetica Neue', Arial, sans-serif;
    font-size: ${baseFontSize};
    color: #000;
    background: #fff;
    line-height: 1.35;
  }
  .shop-name {
    font-family: Georgia, 'Times New Roman', serif;
    font-weight: 700;
    font-size: ${options.paperWidth === '58mm' ? '12px' : isA4 ? '20px' : '14px'};
    text-align: center;
    letter-spacing: 0.4px;
    margin: 2px 0;
  }
  .meta-row { display: flex; justify-content: space-between; margin-top: 6px; font-size: 0.95em; }
  .center { text-align: center; }
  .dashed { border-top: 1px dashed #000; margin: 4px 0; }
  .solid { border-top: 1.2px solid #000; margin: 4px 0; }
  table { width: 100%; table-layout: fixed; border-collapse: collapse; margin-top: 6px; }
  th { font-weight: 700; border-bottom: 1px dashed #000; padding: 3px 1px; }
  .total-row { display: flex; justify-content: space-between; padding: 1.5px 0; font-variant-numeric: tabular-nums; }
  .total-row.grand { font-weight: 700; font-size: 1.08em; }
  .footer { text-align: center; font-style: italic; margin-top: 10px; padding-bottom: 10px; font-size: 0.95em; }
</style>
</head>
<body>
  ${
    cfg.showLogo !== false
      ? /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(receipt.shopSnapshot.receiptLogo || '')
        ? `<img src="${escapeHtml(receipt.shopSnapshot.receiptLogo)}" alt="Logo" style="display:block;margin:0 auto 4px auto;max-height:56px;max-width:160px;object-fit:contain;filter:grayscale(1) contrast(2);" />`
        : INLINE_SR_THERMAL_SVG
      : ''
  }
  <div class="shop-name">${escapeHtml(receipt.shopSnapshot.shopName)}</div>
  ${cfg.showShopAddress && receipt.shopSnapshot.address ? `<div class="center" style="font-size:0.85em;">${escapeHtml(receipt.shopSnapshot.address)}</div>` : ''}
  ${cfg.showShopPhone && receipt.shopSnapshot.phone ? `<div class="center" style="font-size:0.85em;">Tel: ${escapeHtml(receipt.shopSnapshot.phone)}</div>` : ''}
  ${cfg.showShopEmail && receipt.shopSnapshot.email ? `<div class="center" style="font-size:0.85em;">${escapeHtml(receipt.shopSnapshot.email)}</div>` : ''}
  ${cfg.showGSTIN && receipt.shopSnapshot.optionalGSTIN ? `<div class="center" style="font-size:0.85em;">GSTIN: ${escapeHtml(receipt.shopSnapshot.optionalGSTIN)}</div>` : ''}
  ${options.duplicate && cfg.showDuplicateLabel === true ? `<div class="center" style="font-weight:700;font-size:0.85em;margin-top:4px;border:1px solid #000;padding:1px 4px;display:inline-block;">DUPLICATE COPY</div>` : ''}
  ${receipt.receiptStatus === 'VOID' ? `<div class="center" style="font-weight:700;font-size:1.1em;margin-top:4px;">*** VOIDED RECEIPT ***</div>` : ''}

  <div class="meta-row">
    <span>Date ${escapeHtml(receiptDate)}</span>
    ${cfg.showSalesperson !== false ? `<span>Sales: ${escapeHtml(receipt.salespersonSnapshot.name)}</span>` : '<span></span>'}
  </div>
  <div class="center" style="margin-top:3px;font-weight:600;">RCPT# ${escapeHtml(receipt.receiptNumber ?? 'DRAFT')}</div>
  <div class="center" style="margin:6px 0;font-weight:600;">Sales Receipt</div>

  <div style="margin-bottom:6px;">
    <div>Customer : ${escapeHtml(receipt.customerSnapshot.name)}</div>
    ${cfg.showCustomerAddress !== false ? `<div>Address : ${escapeHtml(receipt.customerSnapshot.address)}</div>` : ''}
    ${cfg.showCustomerPhone !== false ? `<div>Tel : ${escapeHtml(receipt.customerSnapshot.phone)}</div>` : ''}
  </div>

  <table>
    <thead>
      <tr>
        <th style="text-align:left;">Item</th>
        <th style="text-align:right;">Price</th>
        <th style="text-align:right;">Qty</th>
        <th style="text-align:right;">Total</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="solid"></div>
  ${cfg.showSubtotal ? `<div class="total-row"><span>Subtotal</span><span>${escapeHtml(formatINR(receipt.subtotalInPaise, { symbol: false }))}</span></div>` : ''}
  ${cfg.showDiscount !== false && receipt.discountInPaise > 0 ? `<div class="total-row"><span>Discount</span><span>-${escapeHtml(formatINR(receipt.discountInPaise, { symbol: false }))}</span></div>` : ''}
  ${cfg.showTax !== false && receipt.taxInPaise > 0 ? `<div class="total-row"><span>Tax</span><span>${escapeHtml(formatINR(receipt.taxInPaise, { symbol: false }))}</span></div>` : ''}
  <div class="total-row grand"><span>Grand Total</span><span>${escapeHtml(formatINR(receipt.grandTotalInPaise, { symbol: false }))}</span></div>
  <div class="total-row"><span>Paid Amount</span><span>${escapeHtml(formatINR(receipt.paidAmountInPaise, { symbol: false }))}</span></div>
  ${cfg.showDueAmount !== false && receipt.dueAmountInPaise > 0 ? `<div class="total-row" style="font-weight:600;"><span>Due Amount</span><span>${escapeHtml(formatINR(receipt.dueAmountInPaise, { symbol: false }))}</span></div>` : ''}
  ${cfg.showPaymentStatus !== false ? `<div class="total-row"><span>Status</span><span>${escapeHtml(receipt.paymentStatus.replace('_', ' '))}</span></div>` : ''}

  ${paymentsHtml}

  <div class="footer">${escapeHtml(receipt.shopSnapshot.footerMessage || 'Thank you for your business.')}</div>
</body>
</html>`;

  return htmlToPdfBuffer(html, options.paperWidth);
}

export async function renderPaymentReceiptPdf(data: {
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  paymentNumber: string;
  receivedAt: Date;
  timeZone: string;
  customerName: string;
  customerPhone: string;
  paymentMethod: string;
  transactionReference: string;
  amountInPaise: number;
  recordedByName: string;
  allocations: Array<{ receiptNumber: string; amountInPaise: number }>;
}): Promise<Buffer> {
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" /><title>${escapeHtml(data.paymentNumber)}</title>
<style>
  body { font-family: Arial, sans-serif; font-size: 11px; color: #000; margin: 0; padding: 6px; }
  .title { font-family: Georgia, serif; font-weight: 700; text-align: center; font-size: 14px; }
  .row { display: flex; justify-content: space-between; margin: 3px 0; font-variant-numeric: tabular-nums; }
  .solid { border-top: 1px solid #000; margin: 6px 0; }
</style></head>
<body>
  ${INLINE_SR_THERMAL_SVG}
  <div class="title">${escapeHtml(data.shopName)}</div>
  ${data.shopAddress ? `<div style="text-align:center;font-size:9px;">${escapeHtml(data.shopAddress)}</div>` : ''}
  <div style="text-align:center;font-weight:700;margin:6px 0;">PAYMENT RECEIPT</div>
  <div class="row"><span>Payment #</span><span>${escapeHtml(data.paymentNumber)}</span></div>
  <div class="row"><span>Date</span><span>${escapeHtml(formatReceiptDate(data.receivedAt, data.timeZone))}</span></div>
  <div class="row"><span>Customer</span><span>${escapeHtml(data.customerName)}</span></div>
  ${data.customerPhone ? `<div class="row"><span>Phone</span><span>${escapeHtml(data.customerPhone)}</span></div>` : ''}
  <div class="row"><span>Method</span><span>${escapeHtml(data.paymentMethod)}</span></div>
  ${data.transactionReference ? `<div class="row"><span>Ref #</span><span>${escapeHtml(data.transactionReference)}</span></div>` : ''}
  <div class="solid"></div>
  ${data.allocations.map((a) => `<div class="row"><span>Against ${escapeHtml(a.receiptNumber)}</span><span>${escapeHtml(formatINR(a.amountInPaise, { symbol: false }))}</span></div>`).join('')}
  <div class="solid"></div>
  <div class="row" style="font-weight:700;font-size:12px;"><span>Amount Paid</span><span>${escapeHtml(formatINR(data.amountInPaise))}</span></div>
  <div class="row"><span>Received By</span><span>${escapeHtml(data.recordedByName)}</span></div>
  <div style="text-align:center;font-style:italic;margin-top:12px;">Thank you for your payment.</div>
</body></html>`;

  return htmlToPdfBuffer(html, '80mm');
}
