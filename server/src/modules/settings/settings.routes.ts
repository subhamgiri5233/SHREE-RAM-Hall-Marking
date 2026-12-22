import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import multer from 'multer';
import { Router } from 'express';
import { PERMISSIONS, updateSettingsSchema } from '@shree-ram/shared';
import { ShopSettingsModel, type IShopSettings } from '../../database/models/index.js';
import { env } from '../../config/env.js';
import { BadRequestError } from '../../errors/AppError.js';
import {
  asyncHandler,
  authenticate,
  requirePermission,
  validateBody,
} from '../../middleware/index.js';
import { detectSafeImageMime } from '../../utils/http.js';
import { recordAudit } from '../../services/audit.service.js';

export async function getOrCreateShopSettings(): Promise<IShopSettings> {
  let settings = await ShopSettingsModel.findOne({ singletonKey: 'DEFAULT' });
  if (!settings) {
    settings = await ShopSettingsModel.create({ singletonKey: 'DEFAULT' });
  }
  return settings;
}

export function toSettingsDTO(s: IShopSettings) {
  return {
    id: String(s._id),
    shopName: s.shopName,
    logo: s.logo,
    receiptLogo: s.receiptLogo,
    address: s.address,
    phone: s.phone,
    email: s.email,
    optionalGSTIN: s.optionalGSTIN,
    currency: s.currency,
    timezone: s.timezone,
    financialYearStartMonth: s.financialYearStartMonth,
    paperWidth: s.paperWidth,
    receiptPrefix: s.receiptPrefix,
    footerMessage: s.footerMessage,
    taxConfiguration: s.taxConfiguration,
    receiptFieldConfiguration: s.receiptFieldConfiguration,
    paymentMethods: s.paymentMethods,
    allowEmployeeDiscounts: s.allowEmployeeDiscounts,
    allowEmployeePriceOverrides: s.allowEmployeePriceOverrides,
    defaultDueDays: s.defaultDueDays,
    defaultDashboardPeriod: s.defaultDashboardPeriod,
    maxCategoriesLimit: s.maxCategoriesLimit,
    updatedAt: s.updatedAt.toISOString(),
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_SIZE_BYTES },
});

const router = Router();

// Public safe branding info for Login screen
router.get(
  '/public',
  asyncHandler(async (req, res) => {
    const s = await getOrCreateShopSettings();
    res.json({
      success: true,
      data: {
        shopName: s.shopName,
        logo: s.logo,
        receiptLogo: s.receiptLogo,
        currency: s.currency,
        timezone: s.timezone,
      },
      requestId: req.requestId,
    });
  }),
);

router.get(
  '/',
  authenticate,
  asyncHandler(async (req, res) => {
    const s = await getOrCreateShopSettings();
    res.json({
      success: true,
      data: toSettingsDTO(s),
      requestId: req.requestId,
    });
  }),
);

router.patch(
  '/',
  authenticate,
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateBody(updateSettingsSchema),
  asyncHandler(async (req, res) => {
    const s = await getOrCreateShopSettings();
    const { receiptFieldConfiguration, taxConfiguration, ...rest } = req.body;

    Object.assign(s, rest);
    if (taxConfiguration) {
      s.taxConfiguration = { ...s.taxConfiguration, ...taxConfiguration };
    }
    if (receiptFieldConfiguration) {
      s.receiptFieldConfiguration = {
        ...s.receiptFieldConfiguration,
        ...receiptFieldConfiguration,
      };
    }
    await s.save();

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'SETTINGS_UPDATED',
      entityType: 'ShopSettings',
      entityId: String(s._id),
      changes: req.body,
      requestId: req.requestId,
    });

    res.json({ success: true, data: toSettingsDTO(s), requestId: req.requestId });
  }),
);

router.post(
  '/logo',
  authenticate,
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  upload.single('logo'),
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) throw new BadRequestError('Please upload a PNG, JPEG, or WEBP image file.');
    const target = req.body?.target === 'receipt' ? 'receiptLogo' : 'logo';

    const detectedMime = detectSafeImageMime(file.buffer);
    if (!detectedMime) {
      throw new BadRequestError(
        'Invalid image file content. Only genuine PNG, JPEG, and WEBP raster images are accepted.',
      );
    }

    const extMap: Record<string, string> = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
    };
    const ext = extMap[detectedMime];
    const filename = `${target}-${crypto.randomUUID()}.${ext}`;
    const uploadsRoot = path.resolve(process.cwd(), env.UPLOAD_DIR);
    await fs.mkdir(uploadsRoot, { recursive: true });
    await fs.writeFile(path.join(uploadsRoot, filename), file.buffer);

    const publicUrl = `/uploads/${filename}`;
    const s = await getOrCreateShopSettings();
    s[target] = publicUrl;
    await s.save();

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'SETTINGS_LOGO_UPLOADED',
      entityType: 'ShopSettings',
      entityId: String(s._id),
      changes: { target, mime: detectedMime, size: file.size },
      requestId: req.requestId,
    });

    res.json({
      success: true,
      data: { target, url: publicUrl, settings: toSettingsDTO(s) },
      requestId: req.requestId,
    });
  }),
);

export const settingsRouter = router;
