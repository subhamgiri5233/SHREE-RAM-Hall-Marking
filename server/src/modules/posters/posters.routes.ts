import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, authenticate, validateBody } from '../../middleware/index.js';
import { getOrCreateShopSettings } from '../settings/settings.routes.js';
import { renderPosterPdf } from '../../services/posterPdf.service.js';

const posterPdfSchema = z.object({
  theme: z.enum(['royal-gold', 'emerald-gold', 'alert-red', 'clean-mono']).default('royal-gold'),
  paperSize: z.enum(['A4', 'A5']).default('A4'),
  badgeText: z.string().trim().min(1).max(40).default('IMPORTANT NOTICE'),
  headline: z.string().trim().min(2).max(120),
  highlightDate: z.string().trim().max(120).optional().default(''),
  bodyText: z.string().trim().max(1200).optional().default(''),
  tableHeading: z.string().trim().max(80).optional().default(''),
  rows: z
    .array(
      z.object({
        label: z.string().trim().max(80),
        previousValue: z.string().trim().max(40).optional().default(''),
        newValue: z.string().trim().max(40),
      }),
    )
    .max(15)
    .optional()
    .default([]),
  footerNote: z.string().trim().max(220).optional().default(''),
  shopName: z.string().trim().max(140).optional(),
  shopAddress: z.string().trim().max(260).optional(),
  shopPhone: z.string().trim().max(40).optional(),
});

const router = Router();
router.use(authenticate);

router.post(
  '/pdf',
  validateBody(posterPdfSchema),
  asyncHandler(async (req, res) => {
    const settings = await getOrCreateShopSettings();
    const body = req.body as z.infer<typeof posterPdfSchema>;

    const pdf = await renderPosterPdf({
      theme: body.theme,
      paperSize: body.paperSize,
      badgeText: body.badgeText,
      headline: body.headline,
      highlightDate: body.highlightDate,
      bodyText: body.bodyText,
      tableHeading: body.tableHeading,
      rows: body.rows,
      footerNote: body.footerNote,
      shopName: body.shopName?.trim() || settings.shopName,
      shopAddress: body.shopAddress !== undefined ? body.shopAddress.trim() : settings.address,
      shopPhone: body.shopPhone !== undefined ? body.shopPhone.trim() : settings.phone,
      logoDataUrl: settings.receiptLogo || settings.logo || '',
    });

    const slug = body.headline
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'notice';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="sree-ram-poster-${slug}.pdf"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.send(pdf);
  }),
);

export { router as postersRouter };
