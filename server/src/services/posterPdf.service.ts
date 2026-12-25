import PDFDocument from 'pdfkit';
import { hasBengali, pickPdfFont, registerBengaliFonts } from './pdfFonts.js';

export type PosterTheme = 'royal-gold' | 'emerald-gold' | 'alert-red' | 'clean-mono';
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
    pageTint: string;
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
    rowAltBg: string;
  }
> = {
  'royal-gold': {
    pageTint: '#FFFCF4',
    headerBg: '#0B1324',
    headerText: '#FFFFFF',
    headerSubText: '#E8C96D',
    accent: '#C6A75E',
    borderOuter: '#0F172A',
    borderInner: '#C6A75E',
    badgeBg: '#C6A75E',
    badgeText: '#0F172A',
    highlightBg: '#FDF6E3',
    highlightBorder: '#C6A75E',
    highlightText: '#0F172A',
    tableHeaderBg: '#0F172A',
    tableHeaderText: '#F5D76E',
    bodyText: '#1E293B',
    mutedText: '#64748B',
    footerBg: '#F8F4E8',
    rowAltBg: '#FBF8EE',
  },
  'emerald-gold': {
    pageTint: '#F6FBF8',
    headerBg: '#064E3B',
    headerText: '#FFFFFF',
    headerSubText: '#F5D76E',
    accent: '#C6A75E',
    borderOuter: '#064E3B',
    borderInner: '#C6A75E',
    badgeBg: '#C6A75E',
    badgeText: '#064E3B',
    highlightBg: '#ECFDF5',
    highlightBorder: '#059669',
    highlightText: '#064E3B',
    tableHeaderBg: '#064E3B',
    tableHeaderText: '#F5D76E',
    bodyText: '#1F2937',
    mutedText: '#4B5563',
    footerBg: '#EDF7F2',
    rowAltBg: '#F0FAF5',
  },
  'alert-red': {
    pageTint: '#FFFBFB',
    headerBg: '#7F1D1D',
    headerText: '#FFFFFF',
    headerSubText: '#FECACA',
    accent: '#DC2626',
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
    footerBg: '#FEF2F2',
    rowAltBg: '#FFF5F5',
  },
  'clean-mono': {
    pageTint: '#FFFFFF',
    headerBg: '#FFFFFF',
    headerText: '#000000',
    headerSubText: '#333333',
    accent: '#000000',
    borderOuter: '#000000',
    borderInner: '#444444',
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
    rowAltBg: '#F9FAFB',
  },
};

function sanitizePdfText(raw: string | undefined, bengaliMode: boolean): string {
  if (!raw) return '';
  if (bengaliMode) {
    // Noto Sans Bengali natively supports Bengali script, ₹, •, –, —, and Latin glyphs.
    return raw.replace(/→/g, ' -> ');
  }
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

function drawCornerOrnament(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  dx: number,
  dy: number,
  size: number,
  color: string,
): void {
  doc.save().lineWidth(1.4).strokeColor(color);
  doc.moveTo(x, y + dy * size).lineTo(x + dx * size, y + dy * size).lineTo(x + dx * size, y).stroke();
  // Small corner diamond dot
  const cx = x + dx * (size * 0.42);
  const cy = y + dy * (size * 0.42);
  const d = size * 0.22;
  doc
    .fillColor(color)
    .moveTo(cx, cy - d)
    .lineTo(cx + d, cy)
    .lineTo(cx, cy + d)
    .lineTo(cx - d, cy)
    .closePath()
    .fill();
  doc.restore();
}

export async function renderPosterPdf(payload: PosterPdfPayload): Promise<Buffer> {
  const isA5 = payload.paperSize === 'A5';
  const pageW = isA5 ? 419.53 : 595.28;
  const pageH = isA5 ? 595.28 : 841.89;
  const scale = isA5 ? 0.72 : 1;

  const palette = THEME_PALETTES[payload.theme] ?? THEME_PALETTES['royal-gold'];
  const outerPad = Math.round(18 * scale);
  const innerPad = Math.round(25 * scale);
  const contentX = outerPad + Math.round(34 * scale);
  const contentW = pageW - contentX * 2;

  const doc = new PDFDocument({
    size: [pageW, pageH],
    margins: { top: outerPad, bottom: outerPad, left: outerPad, right: outerPad },
    autoFirstPage: true,
    info: {
      Title: sanitizePdfText(payload.headline, false) || 'Notice Poster',
      Author: sanitizePdfText(payload.shopName, false) || 'SREE RAM ASSAY AND HALLMARKING CENTRE',
    },
  });

  const bengaliReady = registerBengaliFonts(doc);
  const useFont = (
    text: string | undefined,
    variant: 'regular' | 'bold' | 'serif-bold' | 'serif-italic',
  ) => pickPdfFont(text, bengaliReady, variant);
  const clean = (text: string | undefined) =>
    sanitizePdfText(text, bengaliReady && hasBengali(text));

  // Outer white sheet + warm inner canvas tint
  doc.rect(0, 0, pageW, pageH).fill('#FFFFFF');
  doc
    .rect(innerPad, innerPad, pageW - innerPad * 2, pageH - innerPad * 2)
    .fill(palette.pageTint);

  // Ornamental double border frame
  doc
    .save()
    .lineWidth(payload.theme === 'clean-mono' ? 2.5 * scale : 3.2 * scale)
    .strokeColor(palette.borderOuter)
    .rect(outerPad, outerPad, pageW - outerPad * 2, pageH - outerPad * 2)
    .stroke()
    .lineWidth(1.2 * scale)
    .strokeColor(palette.borderInner)
    .rect(innerPad, innerPad, pageW - innerPad * 2, pageH - innerPad * 2)
    .stroke()
    .restore();

  // Header Banner
  const headerTop = innerPad;
  const headerH = Math.round(152 * scale);
  doc.rect(innerPad, headerTop, pageW - innerPad * 2, headerH).fill(palette.headerBg);

  if (payload.theme === 'clean-mono') {
    doc
      .save()
      .lineWidth(2 * scale)
      .strokeColor('#000000')
      .moveTo(innerPad, headerTop + headerH)
      .lineTo(pageW - innerPad, headerTop + headerH)
      .stroke()
      .restore();
  } else {
    doc
      .rect(innerPad, headerTop + headerH - 5 * scale, pageW - innerPad * 2, 5 * scale)
      .fill(palette.accent);
    doc
      .save()
      .lineWidth(0.75 * scale)
      .strokeColor(palette.accent)
      .moveTo(innerPad, headerTop + headerH - 9 * scale)
      .lineTo(pageW - innerPad, headerTop + headerH - 9 * scale)
      .stroke()
      .restore();
  }

  let curY = headerTop + Math.round(16 * scale);

  // Framed crest logo plaque
  const logoBuf = decodeLogoBuffer(payload.logoDataUrl);
  if (logoBuf) {
    try {
      const boxW = Math.round(86 * scale);
      const boxH = Math.round(52 * scale);
      const boxX = (pageW - boxW) / 2;
      if (payload.theme !== 'clean-mono') {
        doc
          .save()
          .roundedRect(boxX, curY, boxW, boxH, 7 * scale)
          .fillAndStroke('#FFFFFF', palette.accent)
          .lineWidth(1.5 * scale)
          .restore();
      }
      doc.image(logoBuf, boxX + 6 * scale, curY + 4 * scale, {
        fit: [boxW - 12 * scale, boxH - 8 * scale],
        align: 'center',
        valign: 'center',
      });
      curY += boxH + Math.round(12 * scale);
    } catch {
      curY += Math.round(14 * scale);
    }
  } else {
    curY += Math.round(22 * scale);
  }

  doc
    .font(useFont(payload.shopName, 'serif-bold'))
    .fontSize(Math.round(18 * scale))
    .fillColor(palette.headerText)
    .text(clean(payload.shopName).toUpperCase(), contentX, curY, {
      width: contentW,
      align: 'center',
      lineGap: 2,
    });

  curY = doc.y + Math.round(4 * scale);
  if (payload.shopAddress.trim()) {
    doc
      .font(useFont(payload.shopAddress, 'regular'))
      .fontSize(Math.round(8.5 * scale))
      .fillColor(palette.headerSubText)
      .text(clean(payload.shopAddress), contentX, curY, {
        width: contentW,
        align: 'center',
        lineGap: 1.5,
      });
  }

  // Ornamental corner accents inside body region
  const bodyTop = headerTop + headerH;
  const footerH = Math.round(88 * scale);
  const footerTop = pageH - innerPad - footerH;
  const cornerSize = Math.round(18 * scale);
  const cPad = Math.round(10 * scale);
  drawCornerOrnament(doc, innerPad + cPad, bodyTop + cPad, 1, 1, cornerSize, palette.accent);
  drawCornerOrnament(doc, pageW - innerPad - cPad, bodyTop + cPad, -1, 1, cornerSize, palette.accent);
  drawCornerOrnament(doc, innerPad + cPad, footerTop - cPad, 1, -1, cornerSize, palette.accent);
  drawCornerOrnament(doc, pageW - innerPad - cPad, footerTop - cPad, -1, -1, cornerSize, palette.accent);

  let y = bodyTop + Math.round(28 * scale);

  // Category Pill Badge
  const badgeText = clean(payload.badgeText || 'NOTICE').toUpperCase();
  doc.font(useFont(badgeText, 'bold')).fontSize(Math.round(10 * scale));
  const pillW = Math.min(contentW, doc.widthOfString(badgeText) + Math.round(42 * scale));
  const pillH = Math.round(26 * scale);
  const pillX = (pageW - pillW) / 2;
  doc.roundedRect(pillX, y, pillW, pillH, pillH / 2).fill(palette.badgeBg);
  doc
    .fillColor(palette.badgeText)
    .text(badgeText, pillX, y + Math.round(7.5 * scale), {
      width: pillW,
      align: 'center',
    });
  y += pillH + Math.round(20 * scale);

  // Hero Serif Headline (luxury print aesthetic)
  const cleanHeadline = clean(payload.headline.trim() || 'Important Notice');
  const headlineSize =
    cleanHeadline.length > 55 ? 21 : cleanHeadline.length > 35 ? 26 : 30;
  doc
    .font(useFont(cleanHeadline, 'serif-bold'))
    .fontSize(Math.round(headlineSize * scale))
    .fillColor(palette.borderOuter)
    .text(cleanHeadline, contentX, y, {
      width: contentW,
      align: 'center',
      lineGap: 4 * scale,
    });
  y = doc.y + Math.round(12 * scale);

  // Ornamental Diamond Divider: ──── ◆ ────
  const midX = pageW / 2;
  const halfLine = Math.round(68 * scale);
  const dSize = Math.round(5 * scale);
  doc
    .save()
    .lineWidth(1.2 * scale)
    .strokeColor(palette.accent)
    .moveTo(midX - halfLine, y)
    .lineTo(midX - dSize - 6 * scale, y)
    .stroke()
    .moveTo(midX + dSize + 6 * scale, y)
    .lineTo(midX + halfLine, y)
    .stroke()
    .fillColor(palette.accent)
    .moveTo(midX, y - dSize)
    .lineTo(midX + dSize, y)
    .lineTo(midX, y + dSize)
    .lineTo(midX - dSize, y)
    .closePath()
    .fill()
    .restore();
  y += Math.round(20 * scale);

  // Highlight Date / Effective Banner
  if (payload.highlightDate && payload.highlightDate.trim()) {
    const dateText = clean(payload.highlightDate.trim());
    const boxH = Math.round(44 * scale);
    doc
      .save()
      .roundedRect(contentX, y, contentW, boxH, 7 * scale)
      .fillAndStroke(palette.highlightBg, palette.highlightBorder)
      .lineWidth(1.6 * scale)
      .restore();
    doc
      .font(useFont(dateText, 'bold'))
      .fontSize(Math.round(13 * scale))
      .fillColor(palette.highlightText)
      .text(dateText, contentX + 12 * scale, y + Math.round(14 * scale), {
        width: contentW - 24 * scale,
        align: 'center',
      });
    y += boxH + Math.round(22 * scale);
  }

  // Body Message
  if (payload.bodyText.trim()) {
    const bodyClean = clean(payload.bodyText.trim());
    doc
      .font(useFont(bodyClean, 'regular'))
      .fontSize(Math.round(12.5 * scale))
      .fillColor(palette.bodyText)
      .text(bodyClean, contentX, y, {
        width: contentW,
        align: 'center',
        lineGap: 5 * scale,
      });
    y = doc.y + Math.round(24 * scale);
  }

  // Rate / Detail Table
  const validRows = (payload.rows ?? []).filter(
    (r) => r.label.trim() && r.newValue.trim(),
  );
  const maxContentY = footerTop - Math.round(22 * scale);

  if (validRows.length > 0 && y + Math.round(52 * scale) < maxContentY) {
    if (payload.tableHeading?.trim()) {
      const headingClean = clean(payload.tableHeading.trim());
      doc
        .font(useFont(headingClean, 'bold'))
        .fontSize(Math.round(10.5 * scale))
        .fillColor(palette.borderOuter)
        .text(hasBengali(headingClean) ? headingClean : headingClean.toUpperCase(), contentX, y, {
          width: contentW,
          align: 'center',
          ...(hasBengali(headingClean) ? {} : { characterSpacing: 1.5 }),
        });
      y = doc.y + Math.round(10 * scale);
    }

    const hasPrevCol = validRows.some((r) => Boolean(r.previousValue?.trim()));
    const rowH = Math.round(32 * scale);
    const headerRowH = Math.round(30 * scale);

    doc.roundedRect(contentX, y, contentW, headerRowH, 4 * scale).fill(palette.tableHeaderBg);
    doc
      .font('Helvetica-Bold')
      .fontSize(Math.round(10 * scale))
      .fillColor(palette.tableHeaderText);

    if (hasPrevCol) {
      const col1W = contentW * 0.48;
      const col2W = contentW * 0.26;
      const col3W = contentW * 0.26;
      doc.text('ITEM / SERVICE', contentX + 14 * scale, y + Math.round(9.5 * scale), { width: col1W - 14 * scale });
      doc.text('OLD RATE', contentX + col1W, y + Math.round(9.5 * scale), { width: col2W, align: 'center' });
      doc.text('NEW RATE', contentX + col1W + col2W, y + Math.round(9.5 * scale), { width: col3W - 14 * scale, align: 'right' });
    } else {
      const col1W = contentW * 0.52;
      const col2W = contentW * 0.48;
      doc.text('DETAIL', contentX + 14 * scale, y + Math.round(9.5 * scale), { width: col1W - 14 * scale });
      doc.text('INFORMATION', contentX + col1W, y + Math.round(9.5 * scale), { width: col2W - 14 * scale, align: 'right' });
    }
    y += headerRowH;

    validRows.forEach((row, idx) => {
      if (y + rowH > maxContentY) return;
      doc
        .rect(contentX, y, contentW, rowH)
        .fill(idx % 2 === 0 ? '#FFFFFF' : palette.rowAltBg);
      doc
        .save()
        .lineWidth(0.6)
        .strokeColor('#CBD5E1')
        .rect(contentX, y, contentW, rowH)
        .stroke()
        .restore();

      const textY = y + Math.round(10 * scale);
      const rowLabel = clean(row.label);
      const rowPrev = clean(row.previousValue || '-');
      const rowNew = clean(row.newValue);
      if (hasPrevCol) {
        const col1W = contentW * 0.48;
        const col2W = contentW * 0.26;
        const col3W = contentW * 0.26;
        doc
          .font(useFont(rowLabel, 'bold'))
          .fontSize(Math.round(11 * scale))
          .fillColor(palette.bodyText)
          .text(rowLabel, contentX + 14 * scale, textY, { width: col1W - 16 * scale, ellipsis: true });
        doc
          .font(useFont(rowPrev, 'regular'))
          .fontSize(Math.round(11 * scale))
          .fillColor(palette.mutedText)
          .text(rowPrev, contentX + col1W, textY, { width: col2W, align: 'center', strike: Boolean(row.previousValue?.trim()) });
        doc
          .font(useFont(rowNew, 'bold'))
          .fontSize(Math.round(11.5 * scale))
          .fillColor(palette.accent)
          .text(rowNew, contentX + col1W + col2W, textY, { width: col3W - 14 * scale, align: 'right' });
      } else {
        const col1W = contentW * 0.52;
        const col2W = contentW * 0.48;
        doc
          .font(useFont(rowLabel, 'bold'))
          .fontSize(Math.round(11 * scale))
          .fillColor(palette.bodyText)
          .text(rowLabel, contentX + 14 * scale, textY, { width: col1W - 16 * scale, ellipsis: true });
        doc
          .font(useFont(rowNew, 'bold'))
          .fontSize(Math.round(11 * scale))
          .fillColor(palette.accent)
          .text(rowNew, contentX + col1W, textY, { width: col2W - 14 * scale, align: 'right' });
      }
      y += rowH;
    });
  }

  // Ornamental Footer Bar
  doc.rect(innerPad + 0.5, footerTop, pageW - (innerPad + 0.5) * 2, footerH - 0.5).fill(palette.footerBg);
  doc
    .save()
    .lineWidth(2 * scale)
    .strokeColor(palette.accent)
    .moveTo(innerPad, footerTop)
    .lineTo(pageW - innerPad, footerTop)
    .stroke()
    .restore();

  const footerNote =
    clean(payload.footerNote?.trim()) ||
    'Thank you for your continued trust and cooperation.';
  doc
    .font(useFont(footerNote, 'serif-italic'))
    .fontSize(Math.round(12 * scale))
    .fillColor(palette.borderOuter)
    .text(footerNote, contentX, footerTop + Math.round(16 * scale), {
      width: contentW,
      align: 'center',
    });

  let contactLine = clean(payload.shopAddress);
  if (payload.shopPhone?.trim()) {
    contactLine = `${contactLine ? `${contactLine}  |  ` : ''}Ph: ${clean(payload.shopPhone.trim())}`;
  }
  doc
    .font(useFont(contactLine, 'regular'))
    .fontSize(Math.round(8.5 * scale))
    .fillColor(palette.mutedText)
    .text(contactLine, contentX, doc.y + Math.round(8 * scale), {
      width: contentW,
      align: 'center',
      lineGap: 2,
    });

  doc
    .font(useFont(payload.shopName, 'bold'))
    .fontSize(Math.round(9.5 * scale))
    .fillColor(palette.borderOuter)
    .text(clean(payload.shopName).toUpperCase(), contentX, pageH - innerPad - Math.round(19 * scale), {
      width: contentW,
      align: 'center',
      ...(hasBengali(payload.shopName) ? {} : { characterSpacing: 1 }),
    });

  return collectPdfBuffer(doc);
}
