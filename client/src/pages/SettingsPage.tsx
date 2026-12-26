import { useEffect, useState } from 'react';
import { Save, Upload } from 'lucide-react';
import { toast } from 'sonner';
import {
  formatDisplayDateTime,
  type PaperWidth,
  type ReceiptDTO,
  type ReceiptFieldConfigDTO,
} from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { api } from '@/lib/api';
import {
  getApiErrorMessage,
  getPrintOffsetMm,
  paiseToRupeesInput,
  rupeesInputToPaise,
  setPrintOffsetMm,
} from '@/lib/utils';
import { Button, Card, Input, Label, PageHeader, Select } from '@/components/ui';
import { ReceiptTemplate } from '@/components/receipts/ReceiptTemplate';

const SAMPLE_RECEIPT_BASE: Omit<ReceiptDTO, 'shopSnapshot'> = {
  id: 'sample',
  receiptNumber: 'REC2612-0016',
  customerId: null,
  customerSnapshot: { name: 'BJ Jewellers', address: 'Main Bazaar', phone: '9876543210' },
  salespersonSnapshot: { id: '1', name: 'Owner', username: 'owner' },
  items: [
    {
      serviceId: '1',
      serviceNameSnapshot: 'Hallmarking (HM)',
      serviceCodeSnapshot: 'HM',
      categoryId: '1',
      categoryNameSnapshot: 'Hallmarking',
      billingUnitSnapshot: 'Piece',
      quantity: '2',
      unitPriceInPaise: 10000,
      originalPriceInPaise: 10000,
      priceOverridden: false,
      discountInPaise: 0,
      taxRateBps: 0,
      taxInPaise: 0,
      grossLineTotalInPaise: 20000,
      lineTotalInPaise: 20000,
    },
    {
      serviceId: '2',
      serviceNameSnapshot: 'Hallmark Card',
      serviceCodeSnapshot: 'CARD',
      categoryId: '2',
      categoryNameSnapshot: 'Hallmark Card',
      billingUnitSnapshot: 'Card',
      quantity: '2',
      unitPriceInPaise: 8000,
      originalPriceInPaise: 8000,
      priceOverridden: false,
      discountInPaise: 0,
      taxRateBps: 0,
      taxInPaise: 0,
      grossLineTotalInPaise: 16000,
      lineTotalInPaise: 16000,
    },
  ],
  subtotalInPaise: 36000,
  itemDiscountTotalInPaise: 0,
  overallDiscountInPaise: 0,
  discountInPaise: 0,
  taxInPaise: 0,
  grandTotalInPaise: 36000,
  paidAmountInPaise: 0,
  creditAdjustmentInPaise: 0,
  dueAmountInPaise: 36000,
  paymentStatus: 'UNPAID',
  receiptStatus: 'FINALIZED',
  dueDate: null,
  customerReference: '',
  notes: '',
  finalizedAt: new Date().toISOString(),
  voidedAt: null,
  voidReason: null,
  reprintCount: 0,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const FIELD_TOGGLES: Array<{ key: keyof ReceiptFieldConfigDTO; label: string }> = [
  { key: 'showLogo', label: 'Show SR logo' },
  { key: 'showShopAddress', label: 'Shop address' },
  { key: 'showShopPhone', label: 'Shop phone' },
  { key: 'showShopEmail', label: 'Shop email' },
  { key: 'showGSTIN', label: 'GSTIN' },
  { key: 'showSalesperson', label: 'Salesperson name' },
  { key: 'showServiceCode', label: 'Service code (HM/CARD)' },
  { key: 'showCategoryName', label: 'Category name' },
  { key: 'showBillingUnit', label: 'Billing unit' },
  { key: 'showCustomerAddress', label: 'Customer address' },
  { key: 'showCustomerPhone', label: 'Customer phone' },
  { key: 'showSubtotal', label: 'Subtotal line' },
  { key: 'showDiscount', label: 'Discount line' },
  { key: 'showTax', label: 'Tax line' },
  { key: 'showDueAmount', label: 'Due amount' },
  { key: 'showPaymentStatus', label: 'Payment status' },
];

export function SettingsPage() {
  const { settings, isOwner, refreshSettings } = useAuth();
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [printOffsetMm, setPrintOffsetMmState] = useState<string>(() => String(getPrintOffsetMm()));

  const toRupeeOpt = (paise?: number | null) =>
    typeof paise === 'number' && paise > 0 ? paiseToRupeesInput(paise) : '';

  const [form, setForm] = useState({
    shopName: settings?.shopName ?? 'SREE RAM ASSAY AND HALLMARKING CENTRE',
    address: settings?.address ?? 'Kakdwip Purba Bajar, Baidyanath Market, South 24 Parganas, Kakdwip, West Bengal - 743347',
    phone: settings?.phone ?? '',
    email: settings?.email ?? '',
    optionalGSTIN: settings?.optionalGSTIN ?? '',
    receiptPrefix: settings?.receiptPrefix ?? 'REC',
    paperWidth: (settings?.paperWidth ?? '80mm') as PaperWidth,
    footerMessage: settings?.footerMessage ?? 'Thank you for your business.',
    timezone: settings?.timezone ?? 'Asia/Kolkata',
    defaultDueDays: settings?.defaultDueDays ?? 0,
    allowEmployeeDiscounts: settings?.allowEmployeeDiscounts ?? false,
    allowEmployeePriceOverrides: settings?.allowEmployeePriceOverrides ?? false,
    receiptLogo: settings?.receiptLogo ?? '/branding/sr-receipt-mono.svg',
    paymentMethodsText: (settings?.paymentMethods ?? ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'OTHER']).join(', '),
    fields: settings?.receiptFieldConfiguration ?? ({} as ReceiptFieldConfigDTO),
    kolkata24kRupees: toRupeeOpt(settings?.marketRates?.kolkata24kPer10gInPaise),
    kolkata22kRupees: toRupeeOpt(settings?.marketRates?.kolkata22kPer10gInPaise),
    marketPublishedDate: settings?.marketRates?.publishedDate ?? '',
    marketSourceName: settings?.marketRates?.sourceName ?? '',
    marketGstIncluded: Boolean(settings?.marketRates?.gstIncluded),
  });

  useEffect(() => {
    if (!settings) return;
    setForm({
      shopName: settings.shopName,
      address: settings.address,
      phone: settings.phone,
      email: settings.email,
      optionalGSTIN: settings.optionalGSTIN,
      receiptPrefix: settings.receiptPrefix,
      paperWidth: settings.paperWidth,
      footerMessage: settings.footerMessage,
      timezone: settings.timezone,
      defaultDueDays: settings.defaultDueDays,
      allowEmployeeDiscounts: settings.allowEmployeeDiscounts,
      allowEmployeePriceOverrides: settings.allowEmployeePriceOverrides,
      receiptLogo: settings.receiptLogo,
      paymentMethodsText: settings.paymentMethods.join(', '),
      fields: settings.receiptFieldConfiguration,
      kolkata24kRupees: toRupeeOpt(settings.marketRates?.kolkata24kPer10gInPaise),
      kolkata22kRupees: toRupeeOpt(settings.marketRates?.kolkata22kPer10gInPaise),
      marketPublishedDate: settings.marketRates?.publishedDate ?? '',
      marketSourceName: settings.marketRates?.sourceName ?? '',
      marketGstIncluded: Boolean(settings.marketRates?.gstIncluded),
    });
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const paymentMethods = form.paymentMethodsText
        .split(',')
        .map((m) => m.trim().toUpperCase())
        .filter(Boolean);

      await api.patch('/settings', {
        shopName: form.shopName,
        address: form.address,
        phone: form.phone,
        email: form.email,
        optionalGSTIN: form.optionalGSTIN,
        receiptPrefix: form.receiptPrefix.toUpperCase(),
        paperWidth: form.paperWidth,
        footerMessage: form.footerMessage,
        timezone: form.timezone,
        defaultDueDays: Number(form.defaultDueDays) || 0,
        allowEmployeeDiscounts: form.allowEmployeeDiscounts,
        allowEmployeePriceOverrides: form.allowEmployeePriceOverrides,
        paymentMethods: paymentMethods.length > 0 ? paymentMethods : ['CASH'],
        receiptFieldConfiguration: form.fields,
        ...(isOwner
          ? {
              marketRates: {
                kolkata24kPer10gInPaise:
                  form.kolkata24kRupees.trim() !== '' && rupeesInputToPaise(form.kolkata24kRupees) > 0
                    ? rupeesInputToPaise(form.kolkata24kRupees)
                    : null,
                kolkata22kPer10gInPaise:
                  form.kolkata22kRupees.trim() !== '' && rupeesInputToPaise(form.kolkata22kRupees) > 0
                    ? rupeesInputToPaise(form.kolkata22kRupees)
                    : null,
                publishedDate: form.marketPublishedDate.trim() || null,
                sourceName: form.marketSourceName.trim(),
                gstIncluded: form.marketGstIncluded,
              },
            }
          : {}),
      });
      await refreshSettings();
      toast.success('Shop settings saved.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (file: File, target: 'logo' | 'receipt') => {
    if (file.size > 1024 * 1024) {
      toast.error('Logo image must be 1 MB or smaller.');
      return;
    }
    const fd = new FormData();
    fd.append('logo', file);
    fd.append('target', target);
    setUploadingLogo(true);
    try {
      const res = await api.post('/settings/logo', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (target === 'receipt') {
        setForm((prev) => ({ ...prev, receiptLogo: res.data.data.url }));
      }
      await refreshSettings();
      toast.success('Logo uploaded and validated.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setUploadingLogo(false);
    }
  };

  const livePreviewReceipt: ReceiptDTO = {
    ...SAMPLE_RECEIPT_BASE,
    shopSnapshot: {
      shopName: form.shopName,
      address: form.address,
      phone: form.phone,
      email: form.email,
      optionalGSTIN: form.optionalGSTIN,
      receiptLogo: form.receiptLogo,
      footerMessage: form.footerMessage,
      paperWidth: form.paperWidth,
      receiptFieldConfiguration: form.fields,
    },
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Shop Settings & Receipt Customization"
        subtitle="Configure branding, thermal printer width, visible receipt fields, numbering prefix, and permissions."
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <form onSubmit={handleSave} className="space-y-4 xl:col-span-3">
          <Card className="space-y-3 p-4">
            <h2 className="text-sm font-semibold">Business Profile &amp; Branding</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label>Business Name</Label>
                <Input
                  value={form.shopName}
                  onChange={(e) => setForm({ ...form, shopName: e.target.value })}
                />
              </div>
              <div>
                <Label>Phone Number</Label>
                <Input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
              <div>
                <Label>Email</Label>
                <Input
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
              <div>
                <Label>Optional GSTIN</Label>
                <Input
                  value={form.optionalGSTIN}
                  onChange={(e) => setForm({ ...form, optionalGSTIN: e.target.value })}
                />
              </div>
            </div>
            <div>
              <Label>Shop Address</Label>
              <Input
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />
            </div>

            <div className="rounded-lg border border-dashed border-slate-300 p-3 dark:border-slate-700">
              <div className="mb-1 text-xs font-medium">Upload Custom Thermal Receipt Logo (PNG / JPEG / WEBP)</div>
              <p className="mb-2 text-[11px] text-slate-500">
                Only upload official certification marks if your center holds valid authorization.
              </p>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
                <Upload className="h-3.5 w-3.5" /> {uploadingLogo ? 'Uploading...' : 'Choose Receipt Logo'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  disabled={uploadingLogo}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleLogoUpload(file, 'receipt');
                  }}
                />
              </label>
            </div>
          </Card>

          <Card className="space-y-3 p-4">
            <h2 className="text-sm font-semibold">Numbering, Printer &amp; Defaults</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <Label>Receipt Prefix (future receipts)</Label>
                <Input
                  value={form.receiptPrefix}
                  onChange={(e) => setForm({ ...form, receiptPrefix: e.target.value.toUpperCase() })}
                />
              </div>
              <div>
                <Label>Default Paper Width</Label>
                <Select
                  value={form.paperWidth}
                  onChange={(e) => setForm({ ...form, paperWidth: e.target.value as PaperWidth })}
                >
                  <option value="58mm">58mm Thermal</option>
                  <option value="80mm">80mm Thermal</option>
                  <option value="A4">A4</option>
                </Select>
              </div>
              <div>
                <Label>Default Due Days</Label>
                <Input
                  type="number"
                  min={0}
                  max={365}
                  value={form.defaultDueDays}
                  onChange={(e) => setForm({ ...form, defaultDueDays: Number(e.target.value) })}
                />
              </div>
            </div>
            <div>
              <Label>Payment Methods (comma-separated)</Label>
              <Input
                value={form.paymentMethodsText}
                onChange={(e) => setForm({ ...form, paymentMethodsText: e.target.value })}
              />
            </div>
            <div>
              <Label>Receipt Footer Message</Label>
              <Input
                value={form.footerMessage}
                onChange={(e) => setForm({ ...form, footerMessage: e.target.value })}
              />
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Thermal Printer Horizontal Calibration (this device only)
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Fine-tune left/right shift (-10 to +10 mm) if your printer driver aligns slightly off-center. Default is 0 mm.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={-10}
                    max={10}
                    step={0.5}
                    value={printOffsetMm}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPrintOffsetMmState(val);
                      const num = Number(val);
                      if (Number.isFinite(num)) setPrintOffsetMm(num);
                    }}
                    className="h-8 w-20 text-right tabular-nums"
                  />
                  <span className="text-xs text-slate-500">mm</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setPrintOffsetMmState('0');
                      setPrintOffsetMm(0);
                      toast.success('Printer offset reset to 0 mm.');
                    }}
                  >
                    Reset
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.allowEmployeeDiscounts}
                  onChange={(e) => setForm({ ...form, allowEmployeeDiscounts: e.target.checked })}
                />
                Allow employees to apply discounts
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.allowEmployeePriceOverrides}
                  onChange={(e) => setForm({ ...form, allowEmployeePriceOverrides: e.target.checked })}
                />
                Allow employees to override prices (with reason)
              </label>
            </div>
          </Card>

          {isOwner && (
            <Card className="space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">
                    Published Kolkata Gold Rates (Daily Reference)
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Manually published reference rates displayed on the login page only. Never
                    affects billing prices, receipts, or accounting calculations.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      kolkata24kRupees: '',
                      kolkata22kRupees: '',
                      marketPublishedDate: '',
                      marketSourceName: '',
                      marketGstIncluded: false,
                    }))
                  }
                >
                  Clear Rates
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label>Kolkata 24K Gold (₹ / 10g)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Optional — enter published rate"
                    value={form.kolkata24kRupees}
                    onChange={(e) => setForm({ ...form, kolkata24kRupees: e.target.value })}
                    className="tabular-nums"
                  />
                </div>
                <div>
                  <Label>Kolkata 22K Gold (₹ / 10g)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Optional — enter published rate"
                    value={form.kolkata22kRupees}
                    onChange={(e) => setForm({ ...form, kolkata22kRupees: e.target.value })}
                    className="tabular-nums"
                  />
                </div>
                <div>
                  <Label>Published Rate Date</Label>
                  <Input
                    type="date"
                    value={form.marketPublishedDate}
                    onChange={(e) => setForm({ ...form, marketPublishedDate: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Source Name</Label>
                  <Input
                    maxLength={100}
                    placeholder="e.g., Kolkata Bullion Market / Association"
                    value={form.marketSourceName}
                    onChange={(e) => setForm({ ...form, marketSourceName: e.target.value })}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                    <input
                      type="radio"
                      name="marketGst"
                      checked={!form.marketGstIncluded}
                      onChange={() => setForm({ ...form, marketGstIncluded: false })}
                    />
                    GST Excluded
                  </label>
                  <label className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                    <input
                      type="radio"
                      name="marketGst"
                      checked={form.marketGstIncluded}
                      onChange={() => setForm({ ...form, marketGstIncluded: true })}
                    />
                    GST Included
                  </label>
                </div>
                {settings?.marketRates?.updatedAt && (
                  <span className="text-[11px] text-slate-500">
                    Last updated: {formatDisplayDateTime(settings.marketRates.updatedAt)}
                  </span>
                )}
              </div>
            </Card>
          )}

          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold">Visible Receipt Fields</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {FIELD_TOGGLES.map((t) => (
                <label key={t.key} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={Boolean(form.fields?.[t.key])}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        fields: { ...form.fields, [t.key]: e.target.checked },
                      })
                    }
                  />
                  {t.label}
                </label>
              ))}
            </div>
          </Card>

          <Button type="submit" size="lg" isLoading={saving} className="w-full sm:w-auto">
            <Save className="h-4 w-4" /> Save Settings
          </Button>
        </form>

        {/* Live Thermal Receipt Preview */}
        <div className="xl:col-span-2">
          <div className="sticky top-20">
            <Card className="p-4">
              <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Live Receipt Preview ({form.paperWidth})
              </div>
              <div className="overflow-x-auto">
                <ReceiptTemplate
                  receipt={livePreviewReceipt}
                  paperWidth={form.paperWidth}
                  timeZone={form.timezone}
                />
              </div>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
