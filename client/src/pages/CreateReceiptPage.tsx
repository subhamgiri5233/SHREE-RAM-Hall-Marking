import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useReactToPrint } from 'react-to-print';
import {
  Download,
  Eye,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  calculateReceipt,
  derivePaymentStatus,
  formatINR,
  percentToBps,
  PERMISSIONS,
  type CategoryDTO,
  type CustomerDTO,
  type PaperWidth,
  type ReceiptDTO,
  type ServiceDTO,
} from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { api } from '@/lib/api';
import {
  createIdempotencyKey,
  getApiErrorMessage,
  paiseToRupeesInput,
  rupeesInputToPaise,
  triggerBlobDownload,
} from '@/lib/utils';
import {
  Button,
  Card,
  Input,
  Label,
  Modal,
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
} from '@/components/ui';
import { ReceiptTemplate } from '@/components/receipts/ReceiptTemplate';

interface DraftLine {
  uid: string;
  categoryId: string;
  serviceId: string;
  quantity: string;
  overridePriceRupees: string;
  priceOverrideReason: string;
  discountType: 'FIXED' | 'PERCENT';
  discountInput: string;
}

interface PaymentLine {
  uid: string;
  paymentMethod: string;
  amountRupees: string;
  transactionReference: string;
}

export function CreateReceiptPage() {
  const { settings, user, can, isOwner } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const printRef = useRef<HTMLDivElement>(null);

  const duplicateFrom = (location.state as { duplicateFrom?: ReceiptDTO } | null)?.duplicateFrom;

  const canDiscount =
    isOwner || can(PERMISSIONS.RECEIPTS_DISCOUNT_APPLY) || Boolean(settings?.allowEmployeeDiscounts);
  const canOverride =
    isOwner ||
    can(PERMISSIONS.RECEIPTS_PRICE_OVERRIDE) ||
    Boolean(settings?.allowEmployeePriceOverrides);

  const [customerMode, setCustomerMode] = useState<'existing' | 'walkin'>('walkin');
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerDTO | null>(null);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInAddress, setWalkInAddress] = useState('');
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [newCust, setNewCust] = useState({ name: '', phone: '', address: '', businessName: '' });

  const [customerReference, setCustomerReference] = useState('');
  const [notes, setNotes] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [overallDiscountType, setOverallDiscountType] = useState<'FIXED' | 'PERCENT'>('FIXED');
  const [overallDiscountInput, setOverallDiscountInput] = useState('');

  const [lines, setLines] = useState<DraftLine[]>([
    {
      uid: crypto.randomUUID(),
      categoryId: '',
      serviceId: '',
      quantity: '1',
      overridePriceRupees: '',
      priceOverrideReason: '',
      discountType: 'FIXED',
      discountInput: '',
    },
  ]);

  const [payments, setPayments] = useState<PaymentLine[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => createIdempotencyKey());
  const [previewOpen, setPreviewOpen] = useState(false);
  const [savedReceipt, setSavedReceipt] = useState<ReceiptDTO | null>(null);
  const [paperWidth, setPaperWidth] = useState<PaperWidth>(settings?.paperWidth ?? '80mm');

  const { data: categories = [] } = useQuery({
    queryKey: ['categories-active'],
    queryFn: async () => (await api.get('/categories?status=active')).data.data as CategoryDTO[],
  });

  const { data: services = [] } = useQuery({
    queryKey: ['services-active'],
    queryFn: async () => (await api.get('/services?status=active')).data.data as ServiceDTO[],
  });

  const { data: customers = [] } = useQuery({
    queryKey: ['customers-search', customerSearch],
    queryFn: async () =>
      (await api.get(`/customers?limit=20&search=${encodeURIComponent(customerSearch)}`)).data
        .data as CustomerDTO[],
  });

  // Hydrate duplicate draft once
  useEffect(() => {
    if (!duplicateFrom) return;
    setWalkInName(duplicateFrom.customerSnapshot.name);
    setWalkInPhone(duplicateFrom.customerSnapshot.phone);
    setWalkInAddress(duplicateFrom.customerSnapshot.address);
    setLines(
      duplicateFrom.items.map((item) => ({
        uid: crypto.randomUUID(),
        categoryId: item.categoryId,
        serviceId: item.serviceId,
        quantity: item.quantity,
        overridePriceRupees: '',
        priceOverrideReason: '',
        discountType: 'FIXED',
        discountInput: '',
      })),
    );
    setIsDirty(true);
  }, [duplicateFrom]);

  // Warn before unloading tab with unsaved billing items
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!isDirty || savedReceipt) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty, savedReceipt]);

  const serviceById = useMemo(
    () => new Map(services.map((s) => [s.id, s])),
    [services],
  );

  const previewCalc = useMemo(() => {
    const validLines = lines
      .map((l) => {
        const svc = serviceById.get(l.serviceId);
        if (!svc) return null;
        const unitPrice =
          canOverride && l.overridePriceRupees.trim() !== ''
            ? rupeesInputToPaise(l.overridePriceRupees)
            : svc.priceInPaise;
        const discVal = l.discountInput.trim()
          ? l.discountType === 'FIXED'
            ? rupeesInputToPaise(l.discountInput)
            : percentToBps(l.discountInput)
          : 0;
        const taxBps = svc.taxConfiguration?.enabled
          ? svc.taxConfiguration.rateBps
          : settings?.taxConfiguration?.enabled
            ? settings.taxConfiguration.rateBps
            : 0;
        return {
          svc,
          line: l,
          unitPrice,
          calcInput: {
            unitPriceInPaise: unitPrice,
            quantity: l.quantity || '1',
            discount: discVal > 0 ? { type: l.discountType, value: discVal } : null,
            taxRateBps: taxBps,
          },
        };
      })
      .filter(Boolean) as Array<{
      svc: ServiceDTO;
      line: DraftLine;
      unitPrice: number;
      calcInput: any;
    }>;

    if (validLines.length === 0) return { validLines: [], result: null, error: null };

    try {
      const ovVal = overallDiscountInput.trim()
        ? overallDiscountType === 'FIXED'
          ? rupeesInputToPaise(overallDiscountInput)
          : percentToBps(overallDiscountInput)
        : 0;
      const result = calculateReceipt({
        lines: validLines.map((v) => v.calcInput),
        overallDiscount: ovVal > 0 ? { type: overallDiscountType, value: ovVal } : null,
      });
      return { validLines, result, error: null };
    } catch (err) {
      return { validLines, result: null, error: err instanceof Error ? err.message : 'Invalid calculation' };
    }
  }, [lines, serviceById, overallDiscountInput, overallDiscountType, settings, canOverride]);

  const totalPaidPaise = payments.reduce((sum, p) => sum + rupeesInputToPaise(p.amountRupees), 0);
  const grandTotalPaise = previewCalc.result?.grandTotalInPaise ?? 0;
  const currentDuePaise = Math.max(0, grandTotalPaise - totalPaidPaise);
  const previousDuePaise = selectedCustomer?.outstandingDueInPaise ?? 0;
  const totalCustomerOutstandingAfter = previousDuePaise + currentDuePaise;
  const paymentStatus = derivePaymentStatus(grandTotalPaise, Math.min(totalPaidPaise, grandTotalPaise));

  const previewReceiptDTO: ReceiptDTO = useMemo(() => {
    if (savedReceipt) return savedReceipt;
    return {
      id: 'preview',
      receiptNumber: 'PREVIEW',
      customerId: selectedCustomer?.id ?? null,
      customerSnapshot: selectedCustomer
        ? {
            customerCode: selectedCustomer.customerCode,
            name: selectedCustomer.name,
            businessName: selectedCustomer.businessName,
            address: selectedCustomer.address,
            phone: selectedCustomer.phone,
            email: selectedCustomer.email,
          }
        : {
            name: walkInName || 'Walk-in Customer',
            address: walkInAddress,
            phone: walkInPhone,
          },
      shopSnapshot: {
        shopName: settings?.shopName || 'SHREE RAM HALL MARKING',
        address: settings?.address || '',
        phone: settings?.phone || '',
        email: settings?.email || '',
        optionalGSTIN: settings?.optionalGSTIN || '',
        receiptLogo: settings?.receiptLogo || '/branding/sr-receipt-mono.svg',
        footerMessage: settings?.footerMessage || 'Thank you for your business.',
        paperWidth,
        receiptFieldConfiguration: settings?.receiptFieldConfiguration ?? ({} as any),
      },
      salespersonSnapshot: {
        id: user?.id ?? '',
        name: user?.name ?? '',
        username: user?.username ?? '',
      },
      items: previewCalc.validLines.map((v, idx) => ({
        serviceId: v.svc.id,
        serviceNameSnapshot: v.svc.name,
        serviceCodeSnapshot: v.svc.code,
        categoryId: v.svc.categoryId,
        categoryNameSnapshot: v.svc.categoryName || '',
        billingUnitSnapshot: v.svc.billingUnit,
        quantity: v.line.quantity,
        unitPriceInPaise: v.unitPrice,
        originalPriceInPaise: v.svc.priceInPaise,
        priceOverridden: v.unitPrice !== v.svc.priceInPaise,
        discountInPaise: previewCalc.result?.lines[idx]?.discountInPaise ?? 0,
        taxRateBps: v.calcInput.taxRateBps ?? 0,
        taxInPaise: previewCalc.result?.lines[idx]?.taxInPaise ?? 0,
        grossLineTotalInPaise: previewCalc.result?.lines[idx]?.grossLineTotalInPaise ?? 0,
        lineTotalInPaise: previewCalc.result?.lines[idx]?.lineTotalInPaise ?? 0,
      })),
      subtotalInPaise: previewCalc.result?.subtotalInPaise ?? 0,
      itemDiscountTotalInPaise: previewCalc.result?.itemDiscountTotalInPaise ?? 0,
      overallDiscountInPaise: previewCalc.result?.overallDiscountInPaise ?? 0,
      discountInPaise: previewCalc.result?.discountInPaise ?? 0,
      taxInPaise: previewCalc.result?.taxInPaise ?? 0,
      grandTotalInPaise: grandTotalPaise,
      paidAmountInPaise: totalPaidPaise,
      creditAdjustmentInPaise: 0,
      dueAmountInPaise: currentDuePaise,
      paymentStatus,
      receiptStatus: 'DRAFT',
      dueDate: dueDate || null,
      customerReference,
      notes,
      finalizedAt: null,
      voidedAt: null,
      voidReason: null,
      reprintCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }, [
    savedReceipt,
    selectedCustomer,
    walkInName,
    walkInAddress,
    walkInPhone,
    settings,
    paperWidth,
    user,
    previewCalc,
    grandTotalPaise,
    totalPaidPaise,
    currentDuePaise,
    paymentStatus,
    dueDate,
    customerReference,
    notes,
  ]);

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: savedReceipt?.receiptNumber || 'Shree-Ram-Receipt',
  });

  const addRow = () => {
    setLines((prev) => [
      ...prev,
      {
        uid: crypto.randomUUID(),
        categoryId: prev[prev.length - 1]?.categoryId || '',
        serviceId: '',
        quantity: '1',
        overridePriceRupees: '',
        priceOverrideReason: '',
        discountType: 'FIXED',
        discountInput: '',
      },
    ]);
    setIsDirty(true);
  };

  const resetForm = () => {
    setSelectedCustomer(null);
    setWalkInName('');
    setWalkInPhone('');
    setWalkInAddress('');
    setCustomerReference('');
    setNotes('');
    setDueDate('');
    setOverallDiscountInput('');
    setPayments([]);
    setSavedReceipt(null);
    setLines([
      {
        uid: crypto.randomUUID(),
        categoryId: '',
        serviceId: '',
        quantity: '1',
        overridePriceRupees: '',
        priceOverrideReason: '',
        discountType: 'FIXED',
        discountInput: '',
      },
    ]);
    setIdempotencyKey(createIdempotencyKey());
    setIsDirty(false);
  };

  const handleQuickCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.post('/customers', newCust);
      setSelectedCustomer(res.data.data);
      setCustomerMode('existing');
      setQuickCustOpen(false);
      setNewCust({ name: '', phone: '', address: '', businessName: '' });
      toast.success('Customer created and selected.');
      queryClient.invalidateQueries({ queryKey: ['customers-search'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const submitReceipt = async (options: {
    saveAsDraft: boolean;
    afterAction?: 'print' | 'pdf';
  }) => {
    if (previewCalc.validLines.length === 0) {
      toast.error('Add at least one valid service item.');
      return;
    }
    if (previewCalc.error) {
      toast.error(previewCalc.error);
      return;
    }
    if (!options.saveAsDraft && totalPaidPaise > grandTotalPaise) {
      toast.error('Paid amount cannot exceed the receipt grand total.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        customerId: customerMode === 'existing' ? selectedCustomer?.id ?? null : null,
        walkInCustomer:
          customerMode === 'walkin'
            ? {
                name: walkInName.trim() || 'Walk-in Customer',
                phone: walkInPhone.trim(),
                address: walkInAddress.trim(),
              }
            : undefined,
        items: previewCalc.validLines.map((v) => ({
          serviceId: v.svc.id,
          quantity: v.line.quantity,
          ...(canOverride && v.line.overridePriceRupees.trim() !== ''
            ? {
                overridePriceInPaise: rupeesInputToPaise(v.line.overridePriceRupees),
                priceOverrideReason: v.line.priceOverrideReason.trim(),
              }
            : {}),
          ...(canDiscount && v.line.discountInput.trim()
            ? {
                discount: {
                  type: v.line.discountType,
                  value:
                    v.line.discountType === 'FIXED'
                      ? rupeesInputToPaise(v.line.discountInput)
                      : percentToBps(v.line.discountInput),
                },
              }
            : {}),
        })),
        overallDiscount:
          canDiscount && overallDiscountInput.trim()
            ? {
                type: overallDiscountType,
                value:
                  overallDiscountType === 'FIXED'
                    ? rupeesInputToPaise(overallDiscountInput)
                    : percentToBps(overallDiscountInput),
              }
            : null,
        payments: options.saveAsDraft
          ? []
          : payments
              .filter((p) => rupeesInputToPaise(p.amountRupees) > 0)
              .map((p) => ({
                paymentMethod: p.paymentMethod,
                amountInPaise: rupeesInputToPaise(p.amountRupees),
                transactionReference: p.transactionReference.trim(),
              })),
        customerReference: customerReference.trim(),
        notes: notes.trim(),
        dueDate: dueDate || null,
        saveAsDraft: options.saveAsDraft,
        idempotencyKey,
      };

      const res = await api.post('/receipts', payload, {
        headers: { 'Idempotency-Key': idempotencyKey },
      });
      const created = res.data.data as ReceiptDTO;
      setSavedReceipt(created);
      setIsDirty(false);
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      queryClient.invalidateQueries({ queryKey: ['receipts'] });

      toast.success(
        options.saveAsDraft
          ? 'Draft receipt saved.'
          : `Receipt ${created.receiptNumber} finalized!`,
      );

      if (options.afterAction === 'print' && !options.saveAsDraft) {
        setTimeout(() => handlePrint(), 150);
      } else if (options.afterAction === 'pdf' && !options.saveAsDraft) {
        const pdfRes = await api.get(`/receipts/${created.id}/pdf?paperWidth=${paperWidth}`, {
          responseType: 'blob',
        });
        triggerBlobDownload(pdfRes.data, `${created.receiptNumber || 'receipt'}.pdf`);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Create Sales Receipt"
        subtitle="Fast billing workspace — prices & totals are always verified by the server."
        actions={
          <>
            <Select
              value={paperWidth}
              onChange={(e) => setPaperWidth(e.target.value as PaperWidth)}
              className="w-28"
            >
              <option value="58mm">58mm</option>
              <option value="80mm">80mm</option>
              <option value="A4">A4</option>
            </Select>
            <Button variant="secondary" onClick={() => setPreviewOpen(true)}>
              <Eye className="h-4 w-4" /> Preview
            </Button>
            <Button variant="ghost" onClick={resetForm}>
              <RotateCcw className="h-4 w-4" /> Reset
            </Button>
          </>
        }
      />

      {savedReceipt && (
        <Card className="border-l-4 border-l-[#16A34A] bg-green-50/70 p-4 dark:bg-green-950/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-green-800 dark:text-green-300">
                {savedReceipt.receiptStatus === 'DRAFT'
                  ? 'Draft receipt saved successfully'
                  : `Receipt ${savedReceipt.receiptNumber} finalized`}
              </p>
              <p className="text-xs text-green-700/80 dark:text-green-400">
                Grand Total: {formatINR(savedReceipt.grandTotalInPaise)} · Paid:{' '}
                {formatINR(savedReceipt.paidAmountInPaise)} · Due:{' '}
                {formatINR(savedReceipt.dueAmountInPaise)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {savedReceipt.receiptStatus === 'FINALIZED' && (
                <>
                  <Button size="sm" onClick={() => handlePrint()}>
                    <Printer className="h-3.5 w-3.5" /> Print
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      const pdfRes = await api.get(
                        `/receipts/${savedReceipt.id}/pdf?paperWidth=${paperWidth}`,
                        { responseType: 'blob' },
                      );
                      triggerBlobDownload(pdfRes.data, `${savedReceipt.receiptNumber}.pdf`);
                    }}
                  >
                    <Download className="h-3.5 w-3.5" /> PDF
                  </Button>
                </>
              )}
              <Button size="sm" variant="gold" onClick={resetForm}>
                <Plus className="h-3.5 w-3.5" /> New Receipt
              </Button>
              <Button size="sm" variant="ghost" onClick={() => navigate('/receipts')}>
                History
              </Button>
            </div>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        {/* Left 2 Columns: Customer + Items */}
        <div className="space-y-4 xl:col-span-2">
          {/* Customer Section */}
          <Card className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                1. Customer Information
              </h2>
              <div className="flex items-center gap-2">
                <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerMode('walkin');
                      setSelectedCustomer(null);
                    }}
                    className={`rounded-md px-3 py-1 text-xs font-medium ${
                      customerMode === 'walkin'
                        ? 'bg-[#0F172A] text-white dark:bg-[#C6A75E] dark:text-[#0F172A]'
                        : 'text-slate-500'
                    }`}
                  >
                    Walk-in
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomerMode('existing')}
                    className={`rounded-md px-3 py-1 text-xs font-medium ${
                      customerMode === 'existing'
                        ? 'bg-[#0F172A] text-white dark:bg-[#C6A75E] dark:text-[#0F172A]'
                        : 'text-slate-500'
                    }`}
                  >
                    Existing Customer
                  </button>
                </div>
                <Button size="sm" variant="secondary" onClick={() => setQuickCustOpen(true)}>
                  <UserPlus className="h-3.5 w-3.5" /> Quick Add
                </Button>
              </div>
            </div>

            {customerMode === 'walkin' ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <Label>Customer Name</Label>
                  <Input
                    value={walkInName}
                    onChange={(e) => {
                      setWalkInName(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="Walk-in Customer"
                  />
                </div>
                <div>
                  <Label>Mobile (optional)</Label>
                  <Input
                    value={walkInPhone}
                    onChange={(e) => setWalkInPhone(e.target.value)}
                    placeholder="10-digit phone"
                  />
                </div>
                <div>
                  <Label>Address (optional)</Label>
                  <Input
                    value={walkInAddress}
                    onChange={(e) => setWalkInAddress(e.target.value)}
                    placeholder="Market / City"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <Input
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="Search by customer name, business name, phone or code..."
                />
                <Select
                  value={selectedCustomer?.id ?? ''}
                  onChange={(e) => {
                    const found = customers.find((c) => c.id === e.target.value) ?? null;
                    setSelectedCustomer(found);
                    setIsDirty(true);
                  }}
                >
                  <option value="">-- Select a customer --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ''} — {c.customerCode}
                    </option>
                  ))}
                </Select>
                {selectedCustomer && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-900">
                    <div>
                      <span className="font-semibold">{selectedCustomer.name}</span>
                      {selectedCustomer.address && ` · ${selectedCustomer.address}`}
                    </div>
                    <div className="font-semibold text-[#D97706] tabular-nums">
                      Previous Due: {formatINR(previousDuePaise)}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <Label>Customer Reference</Label>
                <Input
                  value={customerReference}
                  onChange={(e) => setCustomerReference(e.target.value)}
                  placeholder="Optional lot / slip ref"
                />
              </div>
              <div>
                <Label>Due Date (optional)</Label>
                <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
              <div>
                <Label>Salesperson</Label>
                <Input value={user?.name ?? ''} disabled />
              </div>
            </div>
          </Card>

          {/* Service Line Items Section */}
          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                2. Services &amp; Items
              </h2>
              <Button size="sm" variant="secondary" onClick={addRow}>
                <Plus className="h-3.5 w-3.5" /> Add Row
              </Button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-2">#</th>
                    <th className="py-2 pr-2">Category</th>
                    <th className="py-2 pr-2">Service</th>
                    <th className="py-2 pr-2 w-28">Price (₹)</th>
                    <th className="py-2 pr-2 w-24">Qty</th>
                    {canDiscount && <th className="py-2 pr-2 w-28">Discount</th>}
                    <th className="py-2 pr-2 text-right">Line Total</th>
                    <th className="py-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((line, idx) => {
                    const filteredServices = line.categoryId
                      ? services.filter((s) => s.categoryId === line.categoryId)
                      : services;
                    const svc = serviceById.get(line.serviceId);
                    const calcIdx = previewCalc.validLines.findIndex((v) => v.line.uid === line.uid);
                    const lineTotal =
                      calcIdx >= 0 ? previewCalc.result?.lines[calcIdx]?.lineTotalInPaise ?? 0 : 0;

                    return (
                      <tr key={line.uid} className="align-top">
                        <td className="py-2 pr-2 text-slate-400">{idx + 1}</td>
                        <td className="py-2 pr-2">
                          <Select
                            value={line.categoryId}
                            onChange={(e) => {
                              const nextCat = e.target.value;
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.uid === line.uid ? { ...l, categoryId: nextCat, serviceId: '' } : l,
                                ),
                              );
                              setIsDirty(true);
                            }}
                          >
                            <option value="">All</option>
                            {categories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="py-2 pr-2">
                          <Select
                            value={line.serviceId}
                            onChange={(e) => {
                              const nextSvc = serviceById.get(e.target.value);
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.uid === line.uid
                                    ? {
                                        ...l,
                                        serviceId: e.target.value,
                                        categoryId: nextSvc?.categoryId ?? l.categoryId,
                                        overridePriceRupees: '',
                                        priceOverrideReason: '',
                                      }
                                    : l,
                                ),
                              );
                              setIsDirty(true);
                            }}
                          >
                            <option value="">Select service...</option>
                            {filteredServices.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.code} — {s.name} ({formatINR(s.priceInPaise)})
                              </option>
                            ))}
                          </Select>
                          {svc && canOverride && line.overridePriceRupees.trim() !== '' && (
                            <Input
                              className="mt-1 h-7 text-[11px]"
                              placeholder="Reason for price override (required)"
                              value={line.priceOverrideReason}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((l) =>
                                    l.uid === line.uid
                                      ? { ...l, priceOverrideReason: e.target.value }
                                      : l,
                                  ),
                                )
                              }
                            />
                          )}
                        </td>
                        <td className="py-2 pr-2">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            disabled={!canOverride || !svc}
                            value={
                              line.overridePriceRupees !== ''
                                ? line.overridePriceRupees
                                : svc
                                  ? paiseToRupeesInput(svc.priceInPaise)
                                  : ''
                            }
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.uid === line.uid ? { ...l, overridePriceRupees: e.target.value } : l,
                                ),
                              )
                            }
                            className="tabular-nums text-right"
                          />
                        </td>
                        <td className="py-2 pr-2">
                          <Input
                            type="number"
                            min="0.001"
                            step={svc?.allowDecimalQuantity ? '0.001' : '1'}
                            value={line.quantity}
                            onChange={(e) => {
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.uid === line.uid ? { ...l, quantity: e.target.value } : l,
                                ),
                              );
                              setIsDirty(true);
                            }}
                            className="tabular-nums text-right"
                          />
                        </td>
                        {canDiscount && (
                          <td className="py-2 pr-2">
                            <div className="flex gap-1">
                              <Input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0"
                                value={line.discountInput}
                                onChange={(e) =>
                                  setLines((prev) =>
                                    prev.map((l) =>
                                      l.uid === line.uid ? { ...l, discountInput: e.target.value } : l,
                                    ),
                                  )
                                }
                                className="w-16 tabular-nums"
                              />
                              <Select
                                value={line.discountType}
                                onChange={(e) =>
                                  setLines((prev) =>
                                    prev.map((l) =>
                                      l.uid === line.uid
                                        ? { ...l, discountType: e.target.value as 'FIXED' | 'PERCENT' }
                                        : l,
                                    ),
                                  )
                                }
                                className="w-12 px-1"
                              >
                                <option value="FIXED">₹</option>
                                <option value="PERCENT">%</option>
                              </Select>
                            </div>
                          </td>
                        )}
                        <td className="py-2 pr-2 text-right font-semibold tabular-nums">
                          {formatINR(lineTotal)}
                        </td>
                        <td className="py-2">
                          {lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setLines((prev) => prev.filter((l) => l.uid !== line.uid))}
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              aria-label="Remove row"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {previewCalc.error && (
              <p className="mt-2 text-xs font-medium text-red-600">{previewCalc.error}</p>
            )}

            <div className="mt-4">
              <Label>Receipt Notes (optional)</Label>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any remarks about items or delivery..."
                className="min-h-[58px]"
              />
            </div>
          </Card>
        </div>

        {/* Right Column: Financial Summary & Payment */}
        <div className="space-y-4">
          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
              3. Financial Summary
            </h2>

            <div className="space-y-2 text-xs tabular-nums">
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Subtotal</span>
                <span>{formatINR(previewCalc.result?.subtotalInPaise ?? 0)}</span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Item Discounts</span>
                <span>-{formatINR(previewCalc.result?.itemDiscountTotalInPaise ?? 0)}</span>
              </div>

              {canDiscount && (
                <div className="flex items-center justify-between gap-2 py-1">
                  <span className="text-slate-600 dark:text-slate-300">Overall Discount</span>
                  <div className="flex gap-1">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={overallDiscountInput}
                      onChange={(e) => setOverallDiscountInput(e.target.value)}
                      placeholder="0"
                      className="h-7 w-20 text-right text-xs"
                    />
                    <Select
                      value={overallDiscountType}
                      onChange={(e) => setOverallDiscountType(e.target.value as 'FIXED' | 'PERCENT')}
                      className="h-7 w-12 px-1 text-xs"
                    >
                      <option value="FIXED">₹</option>
                      <option value="PERCENT">%</option>
                    </Select>
                  </div>
                </div>
              )}

              {(previewCalc.result?.taxInPaise ?? 0) > 0 && (
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Tax</span>
                  <span>{formatINR(previewCalc.result?.taxInPaise ?? 0)}</span>
                </div>
              )}

              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-[#0F172A] dark:border-slate-700 dark:text-white">
                <span>Grand Total</span>
                <span>{formatINR(grandTotalPaise)}</span>
              </div>

              {/* Payment Split Entries */}
              <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Payments Received Now
                  </span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setPayments([
                          {
                            uid: crypto.randomUUID(),
                            paymentMethod: settings?.paymentMethods?.[0] || 'CASH',
                            amountRupees: paiseToRupeesInput(grandTotalPaise),
                            transactionReference: '',
                          },
                        ])
                      }
                      className="text-[11px] font-medium text-[#16A34A] hover:underline"
                    >
                      Mark Full Paid
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() =>
                        setPayments((p) => [
                          ...p,
                          {
                            uid: crypto.randomUUID(),
                            paymentMethod: settings?.paymentMethods?.[0] || 'CASH',
                            amountRupees: '',
                            transactionReference: '',
                          },
                        ])
                      }
                      className="text-[11px] font-medium text-[#8A6D29] hover:underline"
                    >
                      + Split
                    </button>
                  </div>
                </div>

                {payments.map((p) => (
                  <div key={p.uid} className="space-y-1 rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                    <div className="flex gap-1.5">
                      <Select
                        value={p.paymentMethod}
                        onChange={(e) =>
                          setPayments((prev) =>
                            prev.map((x) =>
                              x.uid === p.uid ? { ...x, paymentMethod: e.target.value } : x,
                            ),
                          )
                        }
                        className="h-8 text-xs"
                      >
                        {(settings?.paymentMethods ?? ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'OTHER']).map(
                          (m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ),
                        )}
                      </Select>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Amount"
                        value={p.amountRupees}
                        onChange={(e) =>
                          setPayments((prev) =>
                            prev.map((x) =>
                              x.uid === p.uid ? { ...x, amountRupees: e.target.value } : x,
                            ),
                          )
                        }
                        className="h-8 w-28 text-right text-xs tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => setPayments((prev) => prev.filter((x) => x.uid !== p.uid))}
                        className="px-1 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <Input
                      placeholder="Transaction reference (UPI / Card / Bank ref)"
                      value={p.transactionReference}
                      onChange={(e) =>
                        setPayments((prev) =>
                          prev.map((x) =>
                            x.uid === p.uid ? { ...x, transactionReference: e.target.value } : x,
                          ),
                        )
                      }
                      className="h-7 text-[11px]"
                    />
                  </div>
                ))}
              </div>

              <div className="flex justify-between pt-1 font-medium text-[#16A34A]">
                <span>Paid Amount</span>
                <span>{formatINR(totalPaidPaise)}</span>
              </div>
              <div className="flex justify-between font-semibold text-[#D97706]">
                <span>Current Receipt Due</span>
                <span>{formatINR(currentDuePaise)}</span>
              </div>
              {selectedCustomer && (
                <>
                  <div className="flex justify-between text-slate-500">
                    <span>Previous Customer Dues (separate)</span>
                    <span>{formatINR(previousDuePaise)}</span>
                  </div>
                  <div className="flex justify-between border-t border-dashed border-slate-300 pt-1.5 font-semibold text-slate-800 dark:border-slate-700 dark:text-slate-100">
                    <span>Total Balance After Receipt</span>
                    <span>{formatINR(totalCustomerOutstandingAfter)}</span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between pt-1">
                <span className="text-slate-500">Payment Status</span>
                <StatusBadge status={paymentStatus} />
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-2">
              <Button
                size="lg"
                isLoading={submitting}
                disabled={Boolean(savedReceipt)}
                onClick={() => void submitReceipt({ saveAsDraft: false, afterAction: 'print' })}
              >
                <Printer className="h-4 w-4" /> Save &amp; Print Receipt
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="gold"
                  isLoading={submitting}
                  disabled={Boolean(savedReceipt)}
                  onClick={() => void submitReceipt({ saveAsDraft: false })}
                >
                  <Save className="h-4 w-4" /> Save Receipt
                </Button>
                <Button
                  variant="secondary"
                  isLoading={submitting}
                  disabled={Boolean(savedReceipt)}
                  onClick={() => void submitReceipt({ saveAsDraft: false, afterAction: 'pdf' })}
                >
                  <Download className="h-4 w-4" /> Save &amp; PDF
                </Button>
              </div>
              <Button
                variant="secondary"
                isLoading={submitting}
                disabled={Boolean(savedReceipt)}
                onClick={() => void submitReceipt({ saveAsDraft: true })}
              >
                Save as Draft
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {/* Hidden printable receipt container for react-to-print */}
      <div className="hidden print:block">
        <ReceiptTemplate
          ref={printRef}
          receipt={previewReceiptDTO}
          paperWidth={paperWidth}
          timeZone={settings?.timezone}
        />
      </div>

      {/* Preview Modal */}
      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={`Receipt Preview (${paperWidth})`}
        description="Layout matches thermal receipt printing. Finalize to issue an atomic receipt number."
        maxWidth="max-w-lg"
      >
        <ReceiptTemplate
          receipt={previewReceiptDTO}
          paperWidth={paperWidth}
          timeZone={settings?.timezone}
        />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setPreviewOpen(false)}>
            Close
          </Button>
          {savedReceipt?.receiptStatus === 'FINALIZED' && (
            <Button onClick={() => handlePrint()}>
              <Printer className="h-4 w-4" /> Print Now
            </Button>
          )}
        </div>
      </Modal>

      {/* Quick Create Customer Modal */}
      <Modal
        open={quickCustOpen}
        onClose={() => setQuickCustOpen(false)}
        title="Quick Add Customer"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleQuickCreateCustomer} className="space-y-3">
          <div>
            <Label>Customer Name *</Label>
            <Input
              required
              value={newCust.name}
              onChange={(e) => setNewCust({ ...newCust, name: e.target.value })}
            />
          </div>
          <div>
            <Label>Business / Shop Name</Label>
            <Input
              value={newCust.businessName}
              onChange={(e) => setNewCust({ ...newCust, businessName: e.target.value })}
            />
          </div>
          <div>
            <Label>Mobile Number</Label>
            <Input
              value={newCust.phone}
              onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })}
            />
          </div>
          <div>
            <Label>Address</Label>
            <Input
              value={newCust.address}
              onChange={(e) => setNewCust({ ...newCust, address: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setQuickCustOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Customer</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
