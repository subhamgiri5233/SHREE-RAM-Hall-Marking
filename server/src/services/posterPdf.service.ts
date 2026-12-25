import PDFDocument from 'pdfkit';

export type PosterTheme = 'royal-gold' | 'alert-red' | 'clean-mono';
export type PosterPaperSize = 'A4' | 'A5';

export interface PosterDetailRow {
  label: string;
  previousValue?: string;
  newValue: string;
}

export interface PosterPdfPayload {
  theme: PosterTheme;
  paperSize: PosterPaperSize;
  badgeText: string;
  headline: string;
  highlightDate?: string;
  bodyText: string;
  tableHeading?: string;
  rows: PosterDetailRow[];
  footerNote?: string;
  shopName: string;
  shopAddress: string;
  shopPhone?: string;
  logoDataUrl?: string;
}

const THEME_PALETTES: Record<
  PosterTheme,
  {
    headerBg: string;
    headerText: string;
    headerSubText: string;
    accent: string;
    borderOuter: string;
    borderInner: string;
    badgeBg: string;
    badgeText: string;
    highlightBg: string;
    highlightBorder: string;
    highlightText: string;
    tableHeaderBg: string;
    tableHeaderText: string;
    bodyText: string;
    mutedText: string;
    footerBg: string;
  }
> = {
  'royal-gold': {
    headerBg: '#0F172A',
    headerText: '#FFFFFF',
    headerSubText: '#E5C365',
    accent: '#C6A75E',
    borderOuter: '#0F172A',
    borderInner: '#C6A75E',
    badgeBg: '#C6A75E',
    badgeText: '#0F172A',
    highlightBg: '#FDF8EB',
    highlightBorder: '#C6A75E',
    highlightText: '#0F172A',
    tableHeaderBg: '#0F172A',
    tableHeaderText: '#FFFFFF',
    bodyText: '#1E293B',
    mutedText: '#475569',
    footerBg: '#F8FAFC',
  },
  'alert-red': {
    headerBg: '#991B1B',
    headerText: '#FFFFFF',
    headerSubText: '#FEE2E2',
    accent: '#B91C1C',
    borderOuter: '#7F1D1D',
    borderInner: '#DC2626',
    badgeBg: '#B91C1C',
    badgeText: '#FFFFFF',
    highlightBg: '#FEF2F2',
    highlightBorder: '#DC2626',
    highlightText: '#7F1D1D',
    tableHeaderBg: '#7F1D1D',
    tableHeaderText: '#FFFFFF',
    bodyText: '#1F2937',
    mutedText: '#4B5563',
    footerBg: '#F9FAFB',
  },
  'clean-mono': {
    headerBg: '#FFFFFF',
    headerText: '#000000',
    headerSubText: '#222222',
    accent: '#000000',
    borderOuter: '#000000',
    borderInner: '#555555',
    badgeBg: '#000000',
    badgeText: '#FFFFFF',
    highlightBg: '#F3F4F6',
    highlightBorder: '#000000',
    highlightText: '#000000',
    tableHeaderBg: '#000000',
    tableHeaderText: '#FFFFFF',
    bodyText: '#111111',
    mutedText: '#374151',
    footerBg: '#F3F4F6',
  },
};

function sanitizePdfText(raw: string | undefined): string {
  if (!raw) return '';
  // Standard PDF Helvetica lacks U+20B9 (₹) and arrow glyphs; normalize cleanly so nothing renders as boxes.
  return raw
    .replace(/₹/g, 'Rs. ')
    .replace(/→/g, 'to')
    .replace(/[•·]/g, '|')
    .replace(/[–—]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"');
}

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

export async function renderPosterPdf(payload: PosterPdfPayload): Promise<Buffer> {
  const isA5 = payload.paperSize === 'A5';
  const pageW = isA5 ? 419.53 : 595.28;
  const pageH = isA5 ? 595.28 : 841.89;
  const scale = isA5 ? 0.72 : 1;

  const palette = THEME_PALETTES[payload.theme] ?? THEME_PALETTES['royal-gold'];
  const outerPad = Math.round(22 * scale);
  const innerPad = Math.round(28 * scale);
  const contentX = outerPad + Math.round(28 * scale);
  const contentW = pageW - contentX * 2;

  const doc = new PDFDocument({
    size: [pageW, pageH],
    margins: { top: outerPad, bottom: outerPad, left: outerPad, right: outerPad },
    autoFirstPage: true,
    info: {
      Title: sanitizePdfText(payload.headline) || 'Notice Poster',
      Author: sanitizePdfText(payload.shopName) || 'SREE RAM ASSAY AND HALLMARKING CENTRE',
    },
  });

  // White full-page canvas
  doc.rect(0, 0, pageW, pageH).fill('#FFFFFF');

  // Ornamental double border frame
  doc
    .save()
    .lineWidth(payload.theme === 'clean-mono' ? 2.5 * scale : 3 * scale)
    .strokeColor(palette.borderOuter)
    .rect(outerPad, outerPad, pageW - outerPad * 2, pageH - outerPad * 2)
    .stroke()
    .lineWidth(1 * scale)
    .strokeColor(palette.borderInner)
    .rect(innerPad, innerPad, pageW - innerPad * 2, pageH - innerPad * 2)
    .stroke()
    .restore();

  // Header Banner
  const headerTop = innerPad;
  const headerH = Math.round(138 * scale);
  doc
    .rect(innerPad, headerTop, pageW - innerPad * 2, headerH)
    .fill(palette.headerBg);

  if (payload.theme === 'clean-mono') {
    doc
      .save()
      .lineWidth(1.5 * scale)
      .strokeColor('#000000')
      .moveTo(innerPad, headerTop + headerH)
      .lineTo(pageW - innerPad, headerTop + headerH)
      .stroke()
      .restore();
  } else {
    doc
      .rect(innerPad, headerTop + headerH - 4 * scale, pageW - innerPad * 2, 4 * scale)
      .fill(palette.accent);
  }

  let curY = headerTop + Math.round(14 * scale);

  // Logo inside a crisp white rounded plaque when banner is dark
  const logoBuf = decodeLogoBuffer(payload.logoDataUrl);
  if (logoBuf) {
    try {
      const boxW = Math.round(78 * scale);
      const boxH = Math.round(48 * scale);
      const boxX = (pageW - boxW) / 2;
      if (payload.theme !== 'clean-mono') {
        doc.roundedRect(boxX, curY, boxW, boxH, 6 * scale).fill('#FFFFFF');
      }
      doc.image(logoBuf, boxX + 6 * scale, curY + 4 * scale, {
        fit: [boxW - 12 * scale, boxH - 8 * scale],
        align: 'center',
        valign: 'center',
      });
      curY += boxH + Math.round(10 * scale);
    } catch {
      curY += Math.round(12 * scale);
    }
  } else {
    curY += Math.round(20 * scale);
  }

  doc
    .font('Helvetica-Bold')
    .fontSize(Math.round(16 * scale))
    .fillColor(palette.headerText)
    .text(sanitizePdfText(payload.shopName).toUpperCase(), contentX, curY, {
      width: contentW,
      align: 'center',
      lineGap: 2,
    });

  curY = doc.y + Math.round(4 * scale);
  if (payload.shopAddress.trim()) {
    doc
      .font('Helvetica')
      .fontSize(Math.round(8.5 * scale))
      .fillColor(palette.headerSubText)
      .text(sanitizePdfText(payload.shopAddress), contentX, curY, {
        width: contentW,
        align: 'center',
        lineGap: 1.5,
      });
  }

  // Body area starts cleanly below banner
  let y = headerTop + headerH + Math.round(26 * scale);

  // Category Pill Badge
  const badgeText = sanitizePdfText(payload.badgeText || 'NOTICE').toUpperCase();
  doc.font('Helvetica-Bold').fontSize(Math.round(10.5 * scale));
  const pillW = Math.min(contentW, doc.widthOfString(badgeText) + Math.round(36 * scale));
  const pillH = Math.round(26 * scale);
  const pillX = (pageW - pillW) / 2;
  doc.roundedRect(pillX, y, pillW, pillH, pillH / 2).fill(palette.badgeBg);
  doc
    .fillColor(palette.badgeText)
    .text(badgeText, pillX, y + Math.round(7.5 * scale), {
      width: pillW,
      align: 'center',
    });
  y += pillH + Math.round(22 * scale);

  // Hero Headline (auto-scaled so long titles fit cleanly)
  const cleanHeadline = sanitizePdfText(payload.headline.trim() || 'Important Notice');
  const headlineSize =
    cleanHeadline.length > 55 ? 20 : cleanHeadline.length > 35 ? 24 : 28;
  doc
    .font('Helvetica-Bold')
    .fontSize(Math.round(headlineSize * scale))
    .fillColor(palette.borderOuter)
    .text(cleanHeadline, contentX, y, {
      width: contentW,
      align: 'center',
      lineGap: 4 * scale,
    });
  y = doc.y + Math.round(14 * scale);

  // Subtle decorative accent rule under headline
  const ruleW = Math.round(120 * scale);
  doc
    .rect((pageW - ruleW) / 2, y, ruleW, Math.max(2, 3 * scale))
    .fill(palette.accent);
  y += Math.round(22 * scale);

  // Optional Highlight Date / Effective Banner
  if (payload.highlightDate && payload.highlightDate.trim()) {
    const dateText = sanitizePdfText(payload.highlightDate.trim());
    const boxH = Math.round(44 * scale);
    doc
      .save()
      .roundedRect(contentX, y, contentW, boxH, 6 * scale)
      .fillAndStroke(palette.highlightBg, palette.highlightBorder)
      .lineWidth(1.5 * scale)
      .restore();
    doc
      .font('Helvetica-Bold')
      .fontSize(Math.round(13.5 * scale))
      .fillColor(palette.highlightText)
      .text(dateText, contentX + 12 * scale, y + Math.round(14 * scale), {
        width: contentW - 24 * scale,
        align: 'center',
      });
    y += boxH + Math.round(22 * scale);
  }

  // Main Body Message
  if (payload.bodyText.trim()) {
    doc
      .font('Helvetica')
      .fontSize(Math.round(12.5 * scale))
      .fillColor(palette.bodyText)
      .text(sanitizePdfText(payload.bodyText.trim()), contentX, y, {
        width: contentW,
        align: 'center',
        lineGap: 5 * scale,
      });
    y = doc.y + Math.round(24 * scale);
  }

  // Optional Structured Rate / Info Table
  const validRows = (payload.rows ?? []).filter(
    (r) => r.label.trim() && r.newValue.trim(),
  );
  const footerH = Math.round(86 * scale);
  const maxContentY = pageH - innerPad - footerH - Math.round(16 * scale);

  if (validRows.length > 0 && y + Math.round(52 * scale) < maxContentY) {
    if (payload.tableHeading?.trim()) {
      doc
        .font('Helvetica-Bold')
        .fontSize(Math.round(11 * scale))
        .fillColor(palette.borderOuter)
        .text(sanitizePdfText(payload.tableHeading.trim()).toUpperCase(), contentX, y, {
          width: contentW,
          align: 'center',
        });
      y = doc.y + Math.round(10 * scale);
    }

    const hasPrevCol = validRows.some((r) => Boolean(r.previousValue?.trim()));
    const rowH = Math.round(30 * scale);
    const headerRowH = Math.round(28 * scale);

    doc.rect(contentX, y, contentW, headerRowH).fill(palette.tableHeaderBg);
    doc.font('Helvetica-Bold').fontSize(Math.round(10.5 * scale)).fillColor(palette.tableHeaderText);

    if (hasPrevCol) {
      const col1W = contentW * 0.5;
      const col2W = contentW * 0.25;
      const col3W = contentW * 0.25;
      doc.text('ITEM / SERVICE', contentX + 12 * scale, y + Math.round(8.5 * scale), { width: col1W - 12 * scale });
      doc.text('OLD RATE', contentX + col1W, y + Math.round(8.5 * scale), { width: col2W, align: 'center' });
      doc.text('NEW RATE', contentX + col1W + col2W, y + Math.round(8.5 * scale), { width: col3W - 12 * scale, align: 'right' });
    } else {
      const col1W = contentW * 0.6;
      const col2W = contentW * 0.4;
      doc.text('DETAIL', contentX + 12 * scale, y + Math.round(8.5 * scale), { width: col1W - 12 * scale });
      doc.text('INFORMATION', contentX + col1W, y + Math.round(8.5 * scale), { width: col2W - 12 * scale, align: 'right' });
    }
    y += headerRowH;

    validRows.forEach((row, idx) => {
      if (y + rowH > maxContentY) return;
      doc
        .rect(contentX, y, contentW, rowH)
        .fill(idx % 2 === 0 ? '#FFFFFF' : palette.footerBg);
      doc
        .save()
        .lineWidth(0.5)
        .strokeColor('#CBD5E1')
        .rect(contentX, y, contentW, rowH)
        .stroke()
        .restore();

      const textY = y + Math.round(9 * scale);
      if (hasPrevCol) {
        const col1W = contentW * 0.5;
        const col2W = contentW * 0.25;
        const col3W = contentW * 0.25;
        doc
          .font('Helvetica-Bold')
          .fontSize(Math.round(11 * scale))
          .fillColor(palette.bodyText)
          .text(sanitizePdfText(row.label), contentX + 12 * scale, textY, { width: col1W - 16 * scale, ellipsis: true });
        doc
          .font('Helvetica')
          .fontSize(Math.round(11 * scale))
          .fillColor(palette.mutedText)
          .text(sanitizePdfText(row.previousValue || '-'), contentX + col1W, textY, { width: col2W, align: 'center' });
        doc
          .font('Helvetica-Bold')
          .fontSize(Math.round(11.5 * scale))
          .fillColor(palette.accent)
          .text(sanitizePdfText(row.newValue), contentX + col1W + col2W, textY, { width: col3W - 12 * scale, align: 'right' });
      } else {
        const col1W = contentW * 0.6;
        const col2W = contentW * 0.4;
        doc
          .font('Helvetica-Bold')
          .fontSize(Math.round(11 * scale))
          .fillColor(palette.bodyText)
          .text(sanitizePdfText(row.label), contentX + 12 * scale, textY, { width: col1W - 16 * scale, ellipsis: true });
        doc
          .font('Helvetica-Bold')
          .fontSize(Math.round(11 * scale))
          .fillColor(palette.accent)
          .text(sanitizePdfText(row.newValue), contentX + col1W, textY, { width: col2W - 12 * scale, align: 'right' });
      }
      y += rowH;
    });
  }

  // Footer Bar anchored cleanly at bottom inside inner border
  const footerTop = pageH - innerPad - footerH;
  doc.rect(innerPad + 0.5, footerTop, pageW - (innerPad + 0.5) * 2, footerH - 0.5).fill(palette.footerBg);
  doc
    .save()
    .lineWidth(1.5 * scale)
    .strokeColor(palette.accent)
    .moveTo(innerPad, footerTop)
    .lineTo(pageW - innerPad, footerTop)
    .stroke()
    .restore();

  const footerNote =
    sanitizePdfText(payload.footerNote?.trim()) ||
    'Thank you for your continued trust and cooperation.';
  doc
    .font('Helvetica-BoldOblique')
    .fontSize(Math.round(10.5 * scale))
    .fillColor(palette.borderOuter)
    .text(footerNote, contentX, footerTop + Math.round(16 * scale), {
      width: contentW,
      align: 'center',
    });

  let contactLine = sanitizePdfText(payload.shopAddress);
  if (payload.shopPhone?.trim()) {
    contactLine = `${contactLine ? `${contactLine}  |  ` : ''}Ph: ${sanitizePdfText(payload.shopPhone.trim())}`;
  }
  doc
    .font('Helvetica')
    .fontSize(Math.round(8.5 * scale))
    .fillColor(palette.mutedText)
    .text(contactLine, contentX, doc.y + Math.round(8 * scale), {
      width: contentW,
      align: 'center',
      lineGap: 2,
    });

  doc
    .font('Helvetica-Bold')
    .fontSize(Math.round(9 * scale))
    .fillColor(palette.borderOuter)
    .text(sanitizePdfText(payload.shopName), contentX, pageH - innerPad - Math.round(18 * scale), {
      width: contentW,
      align: 'center',
    });

  return collectPdfBuffer(doc);
}
