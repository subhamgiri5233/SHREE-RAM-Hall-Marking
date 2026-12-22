/**
 * Optional seed script for example categories & reference services (HM, CARD, HUID).
 * Run only after creating an Owner account via `npm run create-owner`.
 * All seeded items are fully editable/archivable by the shop owner.
 */
import { USER_ROLES } from '@shree-ram/shared';
import { connectDatabase, disconnectDatabase } from '../src/database/connection.js';
import { env } from '../src/config/env.js';
import {
  CategoryModel,
  ServiceModel,
  ServicePriceHistoryModel,
  UserModel,
} from '../src/database/models/index.js';
import { getOrCreateShopSettings } from '../src/modules/settings/settings.routes.js';

const INITIAL_CATEGORIES = [
  { name: 'Hallmarking', code: 'HM', color: '#0F172A', icon: 'Award', displayOrder: 1, description: 'Gold and jewellery hallmarking services' },
  { name: 'Hallmark Card', code: 'CARD', color: '#C6A75E', icon: 'CreditCard', displayOrder: 2, description: 'Hallmark certificate and purity cards' },
  { name: 'HUID', code: 'HUID', color: '#1E293B', icon: 'QrCode', displayOrder: 3, description: 'Unique identification marking charges' },
  { name: 'Gold Testing', code: 'GOLD_TEST', color: '#D97706', icon: 'FlaskConical', displayOrder: 4, description: 'XRF & fire assay gold purity testing' },
  { name: 'Silver Testing', code: 'SILVER_TEST', color: '#64748B', icon: 'Sparkles', displayOrder: 5, description: 'Silver purity testing services' },
  { name: 'Jewellery Services', code: 'JEWELLERY', color: '#0F766E', icon: 'Gem', displayOrder: 6, description: 'Additional jewellery verification services' },
  { name: 'Other Services', code: 'OTHER', color: '#475569', icon: 'Layers', displayOrder: 7, description: 'Miscellaneous configurable services' },
];

const INITIAL_SERVICES = [
  { name: 'Hallmarking (HM)', code: 'HM', categoryCode: 'HM', priceInPaise: 10000, billingUnit: 'Piece', description: 'Standard hallmarking charge' },
  { name: 'Hallmark Card', code: 'CARD', categoryCode: 'CARD', priceInPaise: 8000, billingUnit: 'Card', description: 'Printed hallmark authenticity card' },
  { name: 'HUID Registration', code: 'HUID', categoryCode: 'HUID', priceInPaise: 8850, billingUnit: 'Piece', description: 'HUID marking and registration charge' },
];

async function main() {
  await connectDatabase(env.MONGO_URI);
  try {
    const owner = await UserModel.findOne({ role: USER_ROLES.OWNER }).lean();
    if (!owner) {
      console.error('Please run `npm run create-owner` before running optional seed.');
      process.exit(1);
    }

    await getOrCreateShopSettings();

    const categoryMap = new Map<string, string>();
    for (const c of INITIAL_CATEGORIES) {
      let doc = await CategoryModel.findOne({ code: c.code });
      if (!doc) {
        doc = await CategoryModel.create({ ...c, isActive: true, createdBy: owner._id });
        console.log(`Created category: ${c.name} (${c.code})`);
      }
      categoryMap.set(c.code, String(doc._id));
    }

    for (const s of INITIAL_SERVICES) {
      const catId = categoryMap.get(s.categoryCode);
      if (!catId) continue;
      const existing = await ServiceModel.findOne({ code: s.code });
      if (!existing) {
        const created = await ServiceModel.create({
          name: s.name,
          code: s.code,
          categoryId: catId,
          priceInPaise: s.priceInPaise,
          billingUnit: s.billingUnit,
          description: s.description,
          allowDecimalQuantity: false,
          isActive: true,
          createdBy: owner._id,
        });
        await ServicePriceHistoryModel.create({
          serviceId: created._id,
          previousPriceInPaise: 0,
          newPriceInPaise: s.priceInPaise,
          reason: 'Optional initial seed price',
          changedBy: owner._id,
        });
        console.log(`Created service: ${s.name} (${s.code}) — ₹${(s.priceInPaise / 100).toFixed(2)}`);
      }
    }

    console.log('\nOptional seed complete.');
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
