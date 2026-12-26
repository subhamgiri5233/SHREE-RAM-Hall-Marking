import PDFDocument from 'pdfkit';
import {
  formatINR,
  formatQuantity,
  formatReceiptDate,
  type PaperWidth,
  type ReceiptDTO,
} from '@shree-ram/shared';
import { pickPdfFont, registerBengaliFonts } from './pdfFonts.js';

const MM_TO_PT = 2.8346456693;

function decodeLogoBuffer(dataUrl?: string): Buffer | null {
  if (!dataUrl) return null;
  const match = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  try {
    return Buffer.from(match[2], 'base64');
  } catch {
    return null;
  }
}

function collectPdfBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

function drawHorizontalLine(
  doc: PDFKit.PDFDocument,
  x1: number,
  x2: number,
  y: number,
  dashed = false,
): void {
  doc.save();
  doc.lineWidth(0.75).strokeColor('#000000');
  if (dashed) {
    doc.dash(2.5, { space: 2 });
  }
  doc.moveTo(x1, y).lineTo(x2, y).stroke();
  doc.restore();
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
  const isA4 = options.paperWidth === 'A4';
  const pageWidth = isA4 ? 595.28 : (options.paperWidth === '58mm' ? 58 : 80) * MM_TO_PT;
  const marginX = isA4 ? 42 : options.paperWidth === '58mm' ? 8 : 11;
  const marginTop = isA4 ? 36 : 12;
  const contentWidth = pageWidth - marginX * 2;
  const baseFontSize = isA4 ? 10 : options.paperWidth === '58mm' ? 7.5 : 8.5;

  // Generous dynamic height estimate for thermal rolls (trimmed tightly via page size)
  const itemsHeight = receipt.items.reduce(
    (sum, item) => sum + 16 + (item.weightGrams ? 9 : 0) + (item.serviceNameSnapshot !== item.serviceCodeSnapshot ? 9 : 0),
    0,
  );
  const paymentsHeight =
    cfg.showPaymentBreakdown && options.payments?.length
      ? 20 + options.payments.length * 12
      : 0;
  const pageHeight = isA4
    ? 841.89
    : Math.max(320, 265 + itemsHeight + paymentsHeight);

  const doc = new PDFDocument({
    size: [pageWidth, pageHeight],
    margins: { top: marginTop, bottom: 16, left: marginX, right: marginX },
    autoFirstPage: true,
    info: {
      Title: receipt.receiptNumber ?? 'Sales Receipt',
      Author: receipt.shopSnapshot.shopName || 'SREE RAM ASSAY AND HALLMARKING CENTRE',
    },
  });

  const left = marginX;
  const right = pageWidth - marginX;
  let y = marginTop;
  const bengaliReady = registerBengaliFonts(doc);
  const fReg = (t?: string) => pickPdfFont(t, bengaliReady, 'regular');
  const fBold = (t?: string) => pickPdfFont(t, bengaliReady, 'bold');
  const fSerif = (t?: string) => pickPdfFont(t, bengaliReady, 'serif-bold');

  // 0. Subtle centered watermark behind receipt content (keeps text crisp and readable)
  const logoBuf = decodeLogoBuffer(receipt.shopSnapshot.receiptLogo);
  doc.save();
  if (logoBuf) {
    try {
      const wmSize = isA4 ? 260 : options.paperWidth === '58mm' ? 92 : 128;
      doc.opacity(0.08);
      doc.image(logoBuf, (pageWidth - wmSize) / 2, (pageHeight - wmSize) / 2, {
        fit: [wmSize, wmSize],
        align: 'center',
        valign: 'center',
      });
    } catch {
      // Skip invalid watermark image gracefully
    }
  } else {
    const wmFontSize = isA4 ? 120 : options.paperWidth === '58mm' ? 42 : 58;
    doc.opacity(0.06).font('Times-Bold').fontSize(wmFontSize).fillColor('#000000');
    doc.text('SR', left, (pageHeight - wmFontSize) / 2, {
      width: contentWidth,
      align: 'center',
      lineBreak: false,
    });
  }
  doc.restore();
  doc.x = left;
  doc.y = marginTop;

  // 1. Centered Logo (uses validated PNG/JPEG base64 data URI from MongoDB if present)
  if (cfg.showLogo !== false) {
    if (logoBuf) {
      try {
        const logoH = isA4 ? 54 : options.paperWidth === '58mm' ? 34 : 42;
        const logoW = isA4 ? 110 : options.paperWidth === '58mm' ? 68 : 84;
        const logoX = (pageWidth - logoW) / 2;
        doc.image(logoBuf, logoX, y, { fit: [logoW, logoH], align: 'center', valign: 'center' });
        y += logoH + 5;
      } catch {
        // Skip invalid image gracefully without failing PDF download
      }
    } else {
      doc.font('Times-Bold').fontSize(isA4 ? 18 : 13).fillColor('#000000');
      doc.text('SR', left, y, { width: contentWidth, align: 'center' });
      y = doc.y + 2;
    }
  }

  // 2. Shop Name & Address
  doc
    .font(fSerif(receipt.shopSnapshot.shopName))
    .fontSize(isA4 ? 16 : options.paperWidth === '58mm' ? 9.5 : 11)
    .fillColor('#000000')
    .text(receipt.shopSnapshot.shopName || 'SREE RAM ASSAY AND HALLMARKING CENTRE', left, y, {
      width: contentWidth,
      align: 'center',
    });
  y = doc.y + 1;

  const subStyle = (t?: string) =>
    doc.font(fReg(t)).fontSize(baseFontSize - 1).fillColor('#000000');

  if (cfg.showShopAddress && receipt.shopSnapshot.address) {
    subStyle(receipt.shopSnapshot.address).text(receipt.shopSnapshot.address, left, y, {
      width: contentWidth,
      align: 'center',
    });
    y = doc.y + 1;
  }
  if (cfg.showShopPhone && receipt.shopSnapshot.phone) {
    subStyle().text(`Tel: ${receipt.shopSnapshot.phone}`, left, y, {
      width: contentWidth,
      align: 'center',
    });
    y = doc.y + 1;
  }
  if (cfg.showShopEmail && receipt.shopSnapshot.email) {
    subStyle().text(receipt.shopSnapshot.email, left, y, {
      width: contentWidth,
      align: 'center',
    });
    y = doc.y + 1;
  }
  if (cfg.showGSTIN && receipt.shopSnapshot.optionalGSTIN) {
    subStyle().text(`GSTIN: ${receipt.shopSnapshot.optionalGSTIN}`, left, y, {
      width: contentWidth,
      align: 'center',
    });
    y = doc.y + 1;
  }

  if (options.duplicate && cfg.showDuplicateLabel === true) {
    y += 3;
    doc.font('Helvetica-Bold').fontSize(baseFontSize - 0.5).text('DUPLICATE COPY', left, y, {
      width: contentWidth,
      align: 'center',
    });
    y = doc.y + 1;
  }

  if (receipt.receiptStatus === 'VOID') {
    y += 3;
    doc.font('Helvetica-Bold').fontSize(baseFontSize + 1).text('*** VOIDED RECEIPT ***', left, y, {
      width: contentWidth,
      align: 'center',
    });
    y = doc.y + 2;
  }

  // 3. Date & Salesperson row
  y += 6;
  const receiptDate = formatReceiptDate(receipt.finalizedAt ?? receipt.createdAt, options.timeZone);
  doc.font('Helvetica').fontSize(baseFontSize);
  doc.text(`Date ${receiptDate}`, left, y, { width: contentWidth * 0.52, align: 'left', lineBreak: false });
  if (cfg.showSalesperson !== false) {
    const spText = `Sales: ${receipt.salespersonSnapshot.name}`;
    doc.font(fReg(spText)).text(spText, left + contentWidth * 0.48, y, {
      width: contentWidth * 0.52,
      align: 'right',
      lineBreak: false,
    });
  }
  y += baseFontSize + 5;

  // 4. Receipt # & Heading
  doc
    .font('Helvetica-Bold')
    .fontSize(baseFontSize)
    .text(`RCPT# ${receipt.receiptNumber ?? 'DRAFT'}`, left, y, {
      width: contentWidth,
      align: 'center',
    });
  y = doc.y + 4;
  doc.font('Helvetica').fontSize(baseFontSize).text('Sales Receipt', left, y, {
    width: contentWidth,
    align: 'center',
  });
  y = doc.y + 6;

  // 5. Customer block
  const custLine = `Customer : ${receipt.customerSnapshot.name || ''}`;
  doc.font(fReg(custLine)).fontSize(baseFontSize);
  doc.text(custLine, left, y, { width: contentWidth });
  y = doc.y + 1;
  if (cfg.showCustomerAddress !== false) {
    const addrLine = `Address : ${receipt.customerSnapshot.address || ''}`;
    doc.font(fReg(addrLine)).text(addrLine, left, y, { width: contentWidth });
    y = doc.y + 1;
  }
  if (cfg.showCustomerPhone !== false) {
    doc.text(`Tel : ${receipt.customerSnapshot.phone || ''}`, left, y, { width: contentWidth });
    y = doc.y + 1;
  }
  y += 6;

  // 6. Item Table (fixed proportional columns)
  const colItemW = contentWidth * 0.39;
  const colPriceW = contentWidth * 0.22;
  const colQtyW = contentWidth * 0.13;
  const colTotalW = contentWidth * 0.26;
  const colPriceX = left + colItemW;
  const colQtyX = colPriceX + colPriceW;
  const colTotalX = colQtyX + colQtyW;

  doc.font('Helvetica-Bold').fontSize(baseFontSize);
  doc.text('Item', left, y, { width: colItemW, lineBreak: false });
  doc.text('Price', colPriceX, y, { width: colPriceW, align: 'right', lineBreak: false });
  doc.text('Qty', colQtyX, y, { width: colQtyW, align: 'right', lineBreak: false });
  doc.text('Total', colTotalX, y, { width: colTotalW, align: 'right', lineBreak: false });
  y += baseFontSize + 4;
  drawHorizontalLine(doc, left, right, y, true);
  y += 4;

  for (const item of receipt.items) {
    const rowTop = y;
    const primaryLabel = cfg.showServiceCode ? item.serviceCodeSnapshot : item.serviceNameSnapshot;
    doc.font(fBold(primaryLabel)).fontSize(baseFontSize);
    doc.text(primaryLabel, left, y, { width: colItemW - 2 });
    let itemBottom = doc.y;

    if (cfg.showServiceCode && item.serviceNameSnapshot !== item.serviceCodeSnapshot) {
      doc.font(fReg(item.serviceNameSnapshot)).fontSize(baseFontSize - 1);
      doc.text(item.serviceNameSnapshot, left, itemBottom, { width: colItemW - 2 });
      itemBottom = doc.y;
    }
    if (cfg.showCategoryName && item.categoryNameSnapshot) {
      doc.font('Helvetica-Oblique').fontSize(baseFontSize - 1.2);
      doc.text(`[${item.categoryNameSnapshot}]`, left, itemBottom, { width: colItemW - 2 });
      itemBottom = doc.y;
    }
    if (item.weightGrams) {
      doc.font('Helvetica-Bold').fontSize(baseFontSize - 1);
      doc.text(`Wt: ${item.weightGrams} g`, left, itemBottom, { width: colItemW - 2 });
      itemBottom = doc.y;
    }

    doc.font('Helvetica').fontSize(baseFontSize);
    doc.text(formatINR(item.unitPriceInPaise, { symbol: false }), colPriceX, rowTop, {
      width: colPriceW,
      align: 'right',
      lineBreak: false,
    });
    const qtyLabel = `${formatQuantity(item.quantity)}${cfg.showBillingUnit ? ` ${item.billingUnitSnapshot}` : ''}`;
    doc.text(qtyLabel, colQtyX, rowTop, {
      width: colQtyW,
      align: 'right',
      lineBreak: false,
    });
    doc.text(formatINR(item.lineTotalInPaise, { symbol: false }), colTotalX, rowTop, {
      width: colTotalW,
      align: 'right',
      lineBreak: false,
    });

    y = Math.max(itemBottom, rowTop + baseFontSize + 2) + 4;
  }

  // 7. Totals
  drawHorizontalLine(doc, left, right, y, false);
  y += 5;

  const drawTotalRow = (label: string, value: string, bold = false, sizeOffset = 0) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(baseFontSize + sizeOffset);
    doc.text(label, left, y, { width: contentWidth * 0.6, lineBreak: false });
    doc.text(value, left + contentWidth * 0.55, y, {
      width: contentWidth * 0.45,
      align: 'right',
      lineBreak: false,
    });
    y += baseFontSize + sizeOffset + 4;
  };

  if (cfg.showSubtotal) {
    drawTotalRow('Subtotal', formatINR(receipt.subtotalInPaise, { symbol: false }));
  }
  if (cfg.showDiscount !== false && receipt.discountInPaise > 0) {
    drawTotalRow('Discount', `-${formatINR(receipt.discountInPaise, { symbol: false })}`);
  }
  if (cfg.showTax !== false && receipt.taxInPaise > 0) {
    drawTotalRow('Tax', formatINR(receipt.taxInPaise, { symbol: false }));
  }
  drawTotalRow('Grand Total', formatINR(receipt.grandTotalInPaise, { symbol: false }), true, 0.8);
  drawTotalRow('Paid Amount', formatINR(receipt.paidAmountInPaise, { symbol: false }));
  if (cfg.showDueAmount !== false && receipt.dueAmountInPaise > 0) {
    drawTotalRow('Due Amount', formatINR(receipt.dueAmountInPaise, { symbol: false }), true);
  }
  if (cfg.showPaymentStatus !== false) {
    drawTotalRow('Status', receipt.paymentStatus.replace('_', ' '));
  }

  // 8. Payment Breakdown (optional)
  if (cfg.showPaymentBreakdown && options.payments && options.payments.length > 0) {
    y += 2;
    drawHorizontalLine(doc, left, right, y, true);
    y += 4;
    doc.font('Helvetica-Bold').fontSize(baseFontSize - 0.5).text('Payments Received', left, y);
    y = doc.y + 2;
    for (const p of options.payments) {
      drawTotalRow(`${p.paymentMethod} (${p.paymentNumber})`, formatINR(p.amountInPaise, { symbol: false }), false, -0.5);
    }
  }

  // 9. Footer
  y += 10;
  doc
    .font('Helvetica-Oblique')
    .fontSize(baseFontSize)
    .text(receipt.shopSnapshot.footerMessage || 'Thank you for your business.', left, y, {
      width: contentWidth,
      align: 'center',
    });

  return collectPdfBuffer(doc);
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
  const pageWidth = 80 * MM_TO_PT;
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2;
  const pageHeight = Math.max(260, 220 + data.allocations.length * 14);

  const doc = new PDFDocument({
    size: [pageWidth, pageHeight],
    margins: { top: 14, bottom: 16, left: marginX, right: marginX },
    autoFirstPage: true,
    info: { Title: data.paymentNumber, Author: data.shopName },
  });

  const left = marginX;
  const right = pageWidth - marginX;
  let y = 14;

  doc.font('Times-Bold').fontSize(11).text(data.shopName, left, y, { width: contentWidth, align: 'center' });
  y = doc.y + 2;
  if (data.shopAddress) {
    doc.font('Helvetica').fontSize(7.5).text(data.shopAddress, left, y, { width: contentWidth, align: 'center' });
    y = doc.y + 2;
  }
  doc.font('Helvetica-Bold').fontSize(9).text('PAYMENT RECEIPT', left, y + 4, { width: contentWidth, align: 'center' });
  y = doc.y + 6;

  const row = (label: string, val: string, bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
    doc.text(label, left, y, { width: contentWidth * 0.55, lineBreak: false });
    doc.text(val, left + contentWidth * 0.45, y, { width: contentWidth * 0.55, align: 'right', lineBreak: false });
    y += 13;
  };

  row('Payment #', data.paymentNumber);
  row('Date', formatReceiptDate(data.receivedAt, data.timeZone));
  row('Customer', data.customerName);
  if (data.customerPhone) row('Phone', data.customerPhone);
  row('Method', data.paymentMethod);
  if (data.transactionReference) row('Ref #', data.transactionReference);
  drawHorizontalLine(doc, left, right, y, false);
  y += 5;
  for (const a of data.allocations) {
    row(`Against ${a.receiptNumber}`, formatINR(a.amountInPaise, { symbol: false }));
  }
  drawHorizontalLine(doc, left, right, y, false);
  y += 5;
  row('Amount Paid', formatINR(data.amountInPaise), true);
  row('Received By', data.recordedByName);

  y += 10;
  doc.font('Helvetica-Oblique').fontSize(8.5).text('Thank you for your payment.', left, y, {
    width: contentWidth,
    align: 'center',
  });

  return collectPdfBuffer(doc);
}
