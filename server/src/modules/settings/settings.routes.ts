import multer from 'multer';
import { Router } from 'express';
import { PERMISSIONS, USER_ROLES, updateSettingsSchema } from '@shree-ram/shared';
import { ShopSettingsModel, type IShopSettings } from '../../database/models/index.js';
import { BadRequestError, ForbiddenError } from '../../errors/AppError.js';
import {
  asyncHandler,
  authenticate,
  requirePermission,
  validateBody,
} from '../../middleware/index.js';
import { detectSafeImageMime } from '../../utils/http.js';
import { recordAudit } from '../../services/audit.service.js';

const MAX_LOGO_BYTES = 1024 * 1024; // 1 MiB safe limit for logos persisted in MongoDB

// In-memory cache cuts 6+ redundant Atlas round-trips per dashboard/billing request
let cachedSettings: IShopSettings | null = null;
let cachedSettingsAt = 0;
const SETTINGS_CACHE_TTL_MS = 30_000;

export function invalidateSettingsCache(): void {
  cachedSettings = null;
  cachedSettingsAt = 0;
}

export async function getOrCreateShopSettings(): Promise<IShopSettings> {
  if (cachedSettings && Date.now() - cachedSettingsAt < SETTINGS_CACHE_TTL_MS) {
    return cachedSettings;
  }
  let settings = await ShopSettingsModel.findOne({ singletonKey: 'DEFAULT' });
  if (!settings) {
    settings = await ShopSettingsModel.create({ singletonKey: 'DEFAULT' });
  }
  cachedSettings = settings;
  cachedSettingsAt = Date.now();
  return settings;
}

export function toPublicMarketRates(s: IShopSettings) {
  const mr = s.marketRates;
  return {
    kolkata24kPer10gInPaise: mr?.kolkata24kPer10gInPaise ?? null,
    kolkata22kPer10gInPaise: mr?.kolkata22kPer10gInPaise ?? null,
    publishedDate: mr?.publishedDate ?? null,
    sourceName: mr?.sourceName ?? '',
    gstIncluded: Boolean(mr?.gstIncluded),
    updatedAt: mr?.updatedAt ? new Date(mr.updatedAt).toISOString() : null,
  };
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
    marketRates: toPublicMarketRates(s),
    updatedAt: s.updatedAt.toISOString(),
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_LOGO_BYTES },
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
        marketRates: toPublicMarketRates(s),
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
    const { receiptFieldConfiguration, taxConfiguration, marketRates, ...rest } = req.body;

    // Strictly owner-only authorization for published Kolkata gold rates
    if (marketRates !== undefined && req.user!.role !== USER_ROLES.OWNER) {
      throw new ForbiddenError('Only owners are authorized to update published Kolkata gold rates.');
    }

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
    if (marketRates) {
      const prev = toPublicMarketRates(s);
      s.marketRates = {
        kolkata24kPer10gInPaise:
          marketRates.kolkata24kPer10gInPaise !== undefined
            ? marketRates.kolkata24kPer10gInPaise
            : prev.kolkata24kPer10gInPaise,
        kolkata22kPer10gInPaise:
          marketRates.kolkata22kPer10gInPaise !== undefined
            ? marketRates.kolkata22kPer10gInPaise
            : prev.kolkata22kPer10gInPaise,
        publishedDate:
          marketRates.publishedDate !== undefined
            ? marketRates.publishedDate
            : prev.publishedDate,
        sourceName:
          marketRates.sourceName !== undefined ? marketRates.sourceName : prev.sourceName,
        gstIncluded:
          marketRates.gstIncluded !== undefined ? marketRates.gstIncluded : prev.gstIncluded,
        updatedAt: new Date(),
      };
      s.markModified('marketRates');
    }
    await s.save();
    cachedSettings = s;
    cachedSettingsAt = Date.now();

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

    // Persist validated logo directly in MongoDB as a base64 data URI.
    // This works reliably across ephemeral cloud hosts (e.g., Render Free Tier),
    // separate frontend/backend domains, thermal printing, and sandboxed PDF rendering.
    const dataUrl = `data:${detectedMime};base64,${file.buffer.toString('base64')}`;
    const s = await getOrCreateShopSettings();
    s[target] = dataUrl;
    await s.save();
    cachedSettings = s;
    cachedSettingsAt = Date.now();

    await recordAudit({
      userId: req.user!.id,
      userSnapshot: req.user!.username,
      action: 'SETTINGS_LOGO_UPLOADED',
      entityType: 'ShopSettings',
      entityId: String(s._id),
      changes: { target, mime: detectedMime, size: file.size, storage: 'mongodb-data-uri' },
      requestId: req.requestId,
    });

    res.json({
      success: true,
      data: { target, url: dataUrl, settings: toSettingsDTO(s) },
      requestId: req.requestId,
    });
  }),
);

export const settingsRouter = router;
