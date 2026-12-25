import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BENGALI_REGEX = /[\u0980-\u09FF]/;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveFontFile(filename: string): string | null {
  const candidates = [
    path.resolve(__dirname, '../../assets/fonts', filename),
    path.resolve(process.cwd(), 'server/assets/fonts', filename),
    path.resolve(process.cwd(), 'assets/fonts', filename),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const REGULAR_PATH = resolveFontFile('NotoSansBengali-Regular.ttf');
const BOLD_PATH = resolveFontFile('NotoSansBengali-Bold.ttf');

export function hasBengali(text: string | undefined | null): boolean {
  return Boolean(text && BENGALI_REGEX.test(text));
}

export function registerBengaliFonts(doc: PDFKit.PDFDocument): boolean {
  if (!REGULAR_PATH || !BOLD_PATH) return false;
  try {
    doc.registerFont('Bengali', REGULAR_PATH);
    doc.registerFont('Bengali-Bold', BOLD_PATH);
    return true;
  } catch {
    return false;
  }
}

export function pickPdfFont(
  text: string | undefined | null,
  bengaliReady: boolean,
  variant: 'regular' | 'bold' | 'serif-bold' | 'serif-italic',
): string {
  if (bengaliReady && hasBengali(text)) {
    return variant === 'bold' || variant === 'serif-bold' ? 'Bengali-Bold' : 'Bengali';
  }
  switch (variant) {
    case 'bold':
      return 'Helvetica-Bold';
    case 'serif-bold':
      return 'Times-Bold';
    case 'serif-italic':
      return 'Times-BoldItalic';
    default:
      return 'Helvetica';
  }
}
