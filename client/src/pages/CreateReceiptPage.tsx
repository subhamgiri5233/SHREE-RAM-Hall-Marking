import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useReactToPrint } from 'react-to-print';
import {
  Check,
  Download,
  Eye,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  calculateReceipt,
  derivePaymentStatus,
  formatINR,
  PERMISSIONS,
  type CustomerDTO,
  type PaperWidth,
  type ReceiptDTO,
  type ServiceDTO,
} from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { api } from '@/lib/api';
import {
  buildReceiptPrintPageStyle,
  createIdempotencyKey,
  getApiErrorMessage,
  invalidateBusinessQueries,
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
} from '@/components/ui';
import { ReceiptTemplate } from '@/components/receipts/ReceiptTemplate';

interface DraftLine {
  uid: string;
  categoryId: string;
  serviceId: string;
  quantity: string;
  previousQuantity?: string;
  weightGrams: string;
  overridePriceRupees: string;
  priceOverrideReason: string;
}

interface LoadedFromReceiptInfo {
  receiptNumber: string;
  count: number;
  skippedCount: number;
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

  const locationState = location.state as {
    editReceipt?: ReceiptDTO;
  } | null;
  const editReceipt = locationState?.editReceipt;
  const isEditing = Boolean(editReceipt);

  const canOverride =
    isOwner ||
    can(PERMISSIONS.RECEIPTS_PRICE_OVERRIDE) ||
    Boolean(settings?.allowEmployeePriceOverrides);

  const canViewCustomers = isOwner || can(PERMISSIONS.CUSTOMERS_VIEW);

  const [customerMode, setCustomerMode] = useState<'new' | 'existing'>('new');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerDTO | null>(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const debouncedCustomerSearch = useDebouncedValue(customerSearch, 200);
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const customerPickerRef = useRef<HTMLDivElement>(null);
  const lastCustomerLoadRef = useRef(0);
  const [loadingPrevItems, setLoadingPrevItems] = useState(false);
  const [loadedFromReceipt, setLoadedFromReceipt] = useState<LoadedFromReceiptInfo | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');

  const [dueDate, setDueDate] = useState('');

  const [lines, setLines] = useState<DraftLine[]>([
    {
      uid: crypto.randomUUID(),
      categoryId: '',
      serviceId: '',
      quantity: '1',
      weightGrams: '',
      overridePriceRupees: '',
      priceOverrideReason: '',
    },
  ]);

  const [payments, setPayments] = useState<PaymentLine[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => createIdempotencyKey());
  const [previewOpen, setPreviewOpen] = useState(false);
  const [savedReceipt, setSavedReceipt] = useState<ReceiptDTO | null>(null);
  const [paperWidth, setPaperWidth] = useState<PaperWidth>(settings?.paperWidth ?? '80mm');

  const { data: services = [] } = useQuery({
    queryKey: ['services-active'],
    queryFn: async () => (await api.get('/services?status=active')).data.data as ServiceDTO[],
  });

  // Lazily search existing customers only when "Existing Customer" mode is active
  const { data: existingCustomers = [], isFetching: loadingCustomers } = useQuery({
    queryKey: ['customers', 'picker', debouncedCustomerSearch],
    enabled: customerMode === 'existing' && canViewCustomers,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    queryFn: async () =>
      (
        await api.get(
          `/customers?status=active&limit=30&picker=1&search=${encodeURIComponent(debouncedCustomerSearch.trim())}`,
        )
      ).data.data as CustomerDTO[],
  });

  // Hydrate edit receipt once (if opened directly via state)
  useEffect(() => {
    if (!editReceipt) return;
    setCustomerName(editReceipt.customerSnapshot.name);
    setCustomerPhone(editReceipt.customerSnapshot.phone);
    setCustomerAddress(editReceipt.customerSnapshot.address);
    setDueDate(editReceipt.dueDate ? editReceipt.dueDate.slice(0, 10) : '');
    if (editReceipt.shopSnapshot?.paperWidth) {
      setPaperWidth(editReceipt.shopSnapshot.paperWidth);
    }
    setLines(
      editReceipt.items.map((item) => ({
        uid: crypto.randomUUID(),
        categoryId: item.categoryId,
        serviceId: item.serviceId,
        quantity: item.quantity,
        weightGrams: item.weightGrams || '',
        overridePriceRupees: item.priceOverridden ? paiseToRupeesInput(item.unitPriceInPaise) : '',
        priceOverrideReason: item.priceOverridden ? item.priceOverrideReason || '' : '',
      })),
    );
    setIsDirty(false);
  }, [editReceipt]);

  // Close customer suggestion dropdown on outside click or Escape
  useEffect(() => {
    if (!customerDropdownOpen) return;
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (
        customerPickerRef.current &&
        !customerPickerRef.current.contains(event.target as Node)
      ) {
        setCustomerDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCustomerDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [customerDropdownOpen]);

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
      const result = calculateReceipt({
        lines: validLines.map((v) => v.calcInput),
      });
      return { validLines, result, error: null };
    } catch (err) {
      return { validLines, result: null, error: err instanceof Error ? err.message : 'Invalid calculation' };
    }
  }, [lines, serviceById, settings, canOverride]);

  const totalPaidPaise = editReceipt
    ? (editReceipt.paidAmountInPaise ?? 0)
    : payments.reduce((sum, p) => sum + rupeesInputToPaise(p.amountRupees), 0);
  const grandTotalPaise = previewCalc.result?.grandTotalInPaise ?? 0;
  const currentDuePaise = Math.max(0, grandTotalPaise - totalPaidPaise);
  const paymentStatus = derivePaymentStatus(grandTotalPaise, Math.min(totalPaidPaise, grandTotalPaise));

  const previewReceiptDTO: ReceiptDTO = useMemo(() => {
    if (savedReceipt) {
      if (savedReceipt.shopSnapshot?.receiptLogo) return savedReceipt;
      return {
        ...savedReceipt,
        shopSnapshot: {
          ...savedReceipt.shopSnapshot,
          receiptLogo: settings?.receiptLogo || '/branding/sr-receipt-mono.svg',
        },
      };
    }
    return {
      id: editReceipt?.id ?? 'preview',
      receiptNumber: editReceipt?.receiptNumber || 'PREVIEW',
      customerId: null,
      customerSnapshot: {
        name: customerName.trim() || 'Customer Name',
        address: customerAddress.trim(),
        phone: customerPhone.trim(),
      },
      shopSnapshot: {
        shopName: settings?.shopName || 'SREE RAM ASSAY AND HALLMARKING CENTRE',
        address: settings?.address || 'Kakdwip Purba Bajar, Baidyanath Market, South 24 Parganas, Kakdwip, West Bengal - 743347',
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
        weightGrams: v.line.weightGrams.trim(),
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
      customerReference: '',
      notes: '',
      finalizedAt: null,
      voidedAt: null,
      voidReason: null,
      reprintCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }, [
    savedReceipt,
    customerName,
    customerAddress,
    customerPhone,
    settings,
    paperWidth,
    user,
    previewCalc,
    grandTotalPaise,
    totalPaidPaise,
    currentDuePaise,
    paymentStatus,
    dueDate,
  ]);

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: savedReceipt?.receiptNumber || 'Sree-Ram-Receipt',
    pageStyle: buildReceiptPrintPageStyle(),
  });

  const addRow = () => {
    setLines((prev) => [
      ...prev,
      {
        uid: crypto.randomUUID(),
        categoryId: prev[prev.length - 1]?.categoryId || '',
        serviceId: '',
        quantity: '1',
        weightGrams: '',
        overridePriceRupees: '',
        priceOverrideReason: '',
      },
    ]);
    setIsDirty(true);
  };

  const makeEmptyLine = (categoryId = ''): DraftLine => ({
    uid: crypto.randomUUID(),
    categoryId,
    serviceId: '',
    quantity: '1',
    weightGrams: '',
    overridePriceRupees: '',
    priceOverrideReason: '',
  });

  const handleSelectExistingCustomer = async (customer: CustomerDTO) => {
    setSelectedCustomer(customer);
    setCustomerName(customer.name);
    setCustomerPhone(customer.phone || '');
    setCustomerAddress(customer.address || '');
    setCustomerDropdownOpen(false);
    setLoadedFromReceipt(null);
    setIsDirty(true);

    // Do not overwrite line items when editing an existing receipt
    if (isEditing) return;

    const loadId = ++lastCustomerLoadRef.current;
    setLoadingPrevItems(true);
    try {
      const history = await queryClient.fetchQuery({
        queryKey: ['receipts', 'latest-by-customer', customer.id],
        staleTime: 60_000,
        queryFn: async () =>
          ((await api.get(`/customers/${customer.id}/receipts?latestItems=1`)).data?.data ??
            []) as ReceiptDTO[],
      });
      if (lastCustomerLoadRef.current !== loadId) return;

      const latestFinalized = history.find(
        (r) =>
          r.receiptStatus === 'FINALIZED' &&
          Array.isArray(r.items) &&
          r.items.length > 0,
      );

      if (!latestFinalized) {
        setLines([makeEmptyLine()]);
        return;
      }

      const activeServices =
        services.length > 0
          ? services
          : (queryClient.getQueryData<ServiceDTO[]>(['services-active']) ?? []);
      const lookup = new Map(activeServices.map((s) => [s.id, s]));

      const prefilled: DraftLine[] = [];
      let skippedCount = 0;
      for (const item of latestFinalized.items) {
        const svcId = String(item.serviceId);
        const svc = lookup.get(svcId);
        if (!svc) {
          skippedCount += 1;
          continue;
        }
        prefilled.push({
          uid: crypto.randomUUID(),
          categoryId: svc.categoryId,
          serviceId: svc.id,
          quantity: item.quantity || '1',
          previousQuantity: item.quantity || '1',
          weightGrams: item.weightGrams || '',
          // Always apply current authoritative service price, never stale historical price
          overridePriceRupees: '',
          priceOverrideReason: '',
        });
      }

      if (prefilled.length > 0) {
        setLines(prefilled);
        setLoadedFromReceipt({
          receiptNumber: latestFinalized.receiptNumber || 'Previous Receipt',
          count: prefilled.length,
          skippedCount,
        });
      } else {
        setLines([makeEmptyLine()]);
      }
    } catch {
      if (lastCustomerLoadRef.current !== loadId) return;
      toast.error('Could not load previous purchase items for this customer.');
    } finally {
      if (lastCustomerLoadRef.current === loadId) {
        setLoadingPrevItems(false);
      }
    }
  };

  const resetForm = () => {
    lastCustomerLoadRef.current += 1;
    setCustomerMode('new');
    setSelectedCustomer(null);
    setCustomerSearch('');
    setCustomerDropdownOpen(false);
    setLoadingPrevItems(false);
    setLoadedFromReceipt(null);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerAddress('');
    setDueDate('');
    setPayments([]);
    setSavedReceipt(null);
    setLines([makeEmptyLine()]);
    setIdempotencyKey(createIdempotencyKey());
    setIsDirty(false);
  };

  const submitReceipt = async (options: {
    saveAsDraft: boolean;
    afterAction?: 'print' | 'pdf';
  }) => {
    if (customerMode === 'existing' && !selectedCustomer) {
      toast.error('Please select an existing customer.');
      return;
    }
    if (!customerName.trim()) {
      toast.error('Please enter the customer name.');
      return;
    }
    if (previewCalc.validLines.length === 0) {
      toast.error('Add at least one valid service item.');
      return;
    }
    if (previewCalc.error) {
      toast.error(previewCalc.error);
      return;
    }
    if (!isEditing && !options.saveAsDraft && totalPaidPaise > grandTotalPaise) {
      toast.error('Paid amount cannot exceed the receipt grand total.');
      return;
    }
    if (isEditing && grandTotalPaise < (editReceipt?.paidAmountInPaise ?? 0)) {
      toast.error(
        `New total (${formatINR(grandTotalPaise)}) cannot be less than already paid amount (${formatINR(editReceipt?.paidAmountInPaise ?? 0)}).`,
      );
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        customerId: customerMode === 'existing' && selectedCustomer ? selectedCustomer.id : null,
        walkInCustomer: {
          name: customerName.trim(),
          phone: customerPhone.trim(),
          address: customerAddress.trim(),
        },
        items: previewCalc.validLines.map((v) => ({
          serviceId: v.svc.id,
          quantity: v.line.quantity,
          ...(v.line.weightGrams.trim() ? { weightGrams: v.line.weightGrams.trim() } : {}),
          ...(canOverride && v.line.overridePriceRupees.trim() !== ''
            ? {
                overridePriceInPaise: rupeesInputToPaise(v.line.overridePriceRupees),
                priceOverrideReason: v.line.priceOverrideReason.trim(),
              }
            : {}),
        })),
        overallDiscount: null,
        payments:
          isEditing || options.saveAsDraft
            ? []
            : payments
                .filter((p) => rupeesInputToPaise(p.amountRupees) > 0)
                .map((p) => ({
                  paymentMethod: p.paymentMethod,
                  amountInPaise: rupeesInputToPaise(p.amountRupees),
                  transactionReference: p.transactionReference.trim(),
                })),
        customerReference: '',
        notes: '',
        dueDate: dueDate || null,
        saveAsDraft: isEditing ? false : options.saveAsDraft,
        ...(isEditing ? {} : { idempotencyKey }),
      };

      const res = isEditing
        ? await api.patch(`/receipts/${editReceipt!.id}`, payload)
        : await api.post('/receipts', payload, {
            headers: { 'Idempotency-Key': idempotencyKey },
          });
      const created = res.data.data as ReceiptDTO;
      setSavedReceipt(created);
      setIsDirty(false);

      if (options.afterAction === 'print' && !options.saveAsDraft) {
        // Trigger print immediately on the next paint frames before kicking off background refetches.
        requestAnimationFrame(() => requestAnimationFrame(() => handlePrint()));
      } else if (options.afterAction === 'pdf' && !options.saveAsDraft) {
        const pdfRes = await api.get(`/receipts/${created.id}/pdf?paperWidth=${paperWidth}`, {
          responseType: 'blob',
        });
        triggerBlobDownload(pdfRes.data, `${created.receiptNumber || 'receipt'}.pdf`);
      }

      invalidateBusinessQueries(queryClient);
      toast.success(
        isEditing
          ? `Receipt ${created.receiptNumber || 'DRAFT'} updated!`
          : options.saveAsDraft
            ? 'Draft receipt saved.'
            : `Receipt ${created.receiptNumber} finalized!`,
      );
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 pb-20 md:pb-0">
      <PageHeader
        title={
          isEditing
            ? `Edit Receipt ${editReceipt?.receiptNumber || 'DRAFT'}`
            : 'Create Sales Receipt'
        }
        subtitle={
          isEditing
            ? 'Receipt number and billing date stay preserved. Totals, customer links, and ledger update automatically.'
            : 'Fast billing workspace — prices & totals are always verified by the server.'
        }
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
            {isEditing ? (
              <Button variant="ghost" onClick={() => navigate('/receipts')}>
                Cancel
              </Button>
            ) : (
              <Button variant="ghost" onClick={resetForm}>
                <RotateCcw className="h-4 w-4" /> Reset
              </Button>
            )}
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
              {canViewCustomers && (
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => {
                      lastCustomerLoadRef.current += 1;
                      setCustomerMode('new');
                      setSelectedCustomer(null);
                      setCustomerDropdownOpen(false);
                      setLoadingPrevItems(false);
                      setLoadedFromReceipt(null);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                      customerMode === 'new'
                        ? 'bg-white text-[#0F172A] shadow-sm dark:bg-[#C6A75E] dark:text-[#0F172A]'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    <UserPlus className="h-3.5 w-3.5" /> New Customer
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerMode('existing');
                      setCustomerDropdownOpen(false);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                      customerMode === 'existing'
                        ? 'bg-white text-[#0F172A] shadow-sm dark:bg-[#C6A75E] dark:text-[#0F172A]'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    <UserCheck className="h-3.5 w-3.5" /> Existing Customer
                  </button>
                </div>
              )}
            </div>

            {customerMode === 'existing' ? (
              <div className="space-y-3">
                {selectedCustomer ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C6A75E]/40 bg-[#C6A75E]/5 p-3 dark:border-[#C6A75E]/35 dark:bg-[#C6A75E]/10">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Check className="h-4 w-4 shrink-0 text-[#16A34A]" />
                        <span className="truncate text-sm font-bold text-[#0F172A] dark:text-white">
                          {selectedCustomer.name}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">
                          {selectedCustomer.customerCode}
                        </span>
                      </div>
                      <div className="mt-0.5 pl-6 text-xs text-slate-600 dark:text-slate-300">
                        {selectedCustomer.phone || 'No mobile'}
                        {selectedCustomer.address ? ` · ${selectedCustomer.address}` : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      {(selectedCustomer.outstandingDueInPaise ?? 0) > 0 && (
                        <div className="text-right text-[11px]">
                          <div className="text-slate-500">Prev. Due</div>
                          <div className="font-bold text-[#D97706] tabular-nums">
                            {formatINR(selectedCustomer.outstandingDueInPaise ?? 0)}
                          </div>
                        </div>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          lastCustomerLoadRef.current += 1;
                          setSelectedCustomer(null);
                          setCustomerSearch('');
                          setCustomerName('');
                          setCustomerPhone('');
                          setCustomerAddress('');
                          setCustomerDropdownOpen(false);
                          setLoadingPrevItems(false);
                          setLoadedFromReceipt(null);
                          if (!isEditing) {
                            setLines([makeEmptyLine()]);
                          }
                        }}
                      >
                        Change
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div ref={customerPickerRef} className="relative">
                    <Label>Search &amp; Select Customer *</Label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input
                        value={customerSearch}
                        onClick={() => setCustomerDropdownOpen(true)}
                        onFocus={() => setCustomerDropdownOpen(true)}
                        onChange={(e) => {
                          setCustomerSearch(e.target.value);
                          setCustomerDropdownOpen(true);
                        }}
                        placeholder="Click to search by customer name, mobile, or code..."
                        className="pl-9"
                      />
                    </div>
                    {customerDropdownOpen && (
                      <div className="absolute left-0 right-0 z-20 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-[#0F172A]">
                        {loadingCustomers ? (
                          <div className="px-3.5 py-4 text-center text-xs text-slate-400">
                            Searching customers...
                          </div>
                        ) : existingCustomers.length === 0 ? (
                          <div className="px-3.5 py-4 text-center text-xs text-slate-400">
                            No matching customers found. Switch to <strong>New Customer</strong> to add one.
                          </div>
                        ) : (
                          existingCustomers.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => void handleSelectExistingCustomer(c)}
                              className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5 text-left text-xs transition last:border-b-0 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/70"
                            >
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-slate-900 dark:text-white">
                                  {c.name}{' '}
                                  <span className="font-mono text-[10px] font-normal text-slate-400">
                                    {c.customerCode}
                                  </span>
                                </div>
                                <div className="truncate text-[11px] text-slate-500">
                                  {c.phone || 'No mobile'}
                                  {c.address ? ` · ${c.address}` : ''}
                                </div>
                              </div>
                              {(c.outstandingDueInPaise ?? 0) > 0 && (
                                <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-[#D97706] tabular-nums">
                                  Due {formatINR(c.outstandingDueInPaise ?? 0)}
                                </span>
                              )}
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <Label>Customer Name *</Label>
                  <Input
                    required
                    value={customerName}
                    onChange={(e) => {
                      setCustomerName(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="Enter customer name"
                  />
                </div>
                <div>
                  <Label>Mobile Number</Label>
                  <Input
                    value={customerPhone}
                    onChange={(e) => {
                      setCustomerPhone(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="Enter mobile number"
                  />
                </div>
                <div>
                  <Label>Address</Label>
                  <Input
                    value={customerAddress}
                    onChange={(e) => {
                      setCustomerAddress(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="Enter address"
                  />
                </div>
              </div>
            )}

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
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
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                2. Items
              </h2>
              <Button size="sm" variant="secondary" onClick={addRow}>
                <Plus className="h-3.5 w-3.5" /> Add Row
              </Button>
            </div>

            {loadingPrevItems && (
              <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
                Loading previous purchase items...
              </div>
            )}

            {!loadingPrevItems && loadedFromReceipt && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C6A75E]/35 bg-[#C6A75E]/5 px-3 py-2 text-[11px] text-slate-700 dark:border-[#C6A75E]/30 dark:bg-[#C6A75E]/10 dark:text-slate-200">
                <span>
                  Loaded <strong>{loadedFromReceipt.count}</strong> previous item
                  {loadedFromReceipt.count === 1 ? '' : 's'} from{' '}
                  <strong className="font-mono">{loadedFromReceipt.receiptNumber}</strong> (current
                  prices applied). Changing quantity updates line totals &amp; billing automatically.
                  {loadedFromReceipt.skippedCount > 0 && (
                    <> · {loadedFromReceipt.skippedCount} inactive item(s) skipped.</>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setLines([makeEmptyLine()]);
                    setLoadedFromReceipt(null);
                  }}
                  className="shrink-0 font-semibold text-[#8A6D29] hover:underline dark:text-[#D4AF37]"
                >
                  Clear items
                </button>
              </div>
            )}

            {/* Mobile Card Layout for Fast Thumb Billing */}
            <div className="space-y-3 md:hidden">
              {lines.map((line, idx) => {
                const svc = serviceById.get(line.serviceId);
                const calcIdx = previewCalc.validLines.findIndex((v) => v.line.uid === line.uid);
                const lineTotal =
                  calcIdx >= 0 ? previewCalc.result?.lines[calcIdx]?.lineTotalInPaise ?? 0 : 0;

                return (
                  <div
                    key={line.uid}
                    className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700/80 dark:bg-slate-900/50"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Item #{idx + 1}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-[#0F172A] tabular-nums dark:text-[#C6A75E]">
                          {formatINR(lineTotal)}
                        </span>
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setLines((prev) => prev.filter((l) => l.uid !== line.uid))}
                            className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <Label>Item</Label>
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
                                    previousQuantity: undefined,
                                    overridePriceRupees: '',
                                    priceOverrideReason: '',
                                  }
                                : l,
                            ),
                          );
                          setIsDirty(true);
                        }}
                      >
                        <option value="">Select item...</option>
                        {services.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.code} — {s.name} ({formatINR(s.priceInPaise)})
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <Label>Price (₹)</Label>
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
                          className="text-right tabular-nums"
                        />
                      </div>
                      <div>
                        <Label>Qty</Label>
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
                          className="text-right tabular-nums"
                        />
                        {line.previousQuantity !== undefined && (
                          <div className="mt-0.5 text-right text-[10px] tabular-nums">
                            {(() => {
                              const prevQty = Number(line.previousQuantity);
                              const currQty = Number(line.quantity);
                              const diff =
                                Number.isFinite(prevQty) && Number.isFinite(currQty)
                                  ? Math.round((currQty - prevQty) * 1000) / 1000
                                  : 0;
                              if (diff > 0) {
                                return (
                                  <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                    Prev {line.previousQuantity} (+{diff})
                                  </span>
                                );
                              }
                              if (diff < 0) {
                                return (
                                  <span className="font-medium text-amber-600 dark:text-amber-400">
                                    Prev {line.previousQuantity} ({diff})
                                  </span>
                                );
                              }
                              return (
                                <span className="text-slate-400">Prev {line.previousQuantity}</span>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                      <div>
                        <Label>Weight (g)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="0.001"
                          placeholder="Opt."
                          value={line.weightGrams}
                          onChange={(e) => {
                            setLines((prev) =>
                              prev.map((l) =>
                                l.uid === line.uid ? { ...l, weightGrams: e.target.value } : l,
                              ),
                            );
                            setIsDirty(true);
                          }}
                          className="text-right tabular-nums"
                        />
                      </div>
                    </div>

                    {svc && canOverride && line.overridePriceRupees.trim() !== '' && (
                      <Input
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
                  </div>
                );
              })}
            </div>

            {/* Desktop Table Layout */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-2">#</th>
                    <th className="py-2 pr-2">Item</th>
                    <th className="py-2 pr-2 w-28">Price (₹)</th>
                    <th className="py-2 pr-2 w-24">Qty</th>
                    <th className="py-2 pr-2 w-28">Weight (g)</th>
                    <th className="py-2 pr-2 text-right">Line Total</th>
                    <th className="py-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((line, idx) => {
                    const svc = serviceById.get(line.serviceId);
                    const calcIdx = previewCalc.validLines.findIndex((v) => v.line.uid === line.uid);
                    const lineTotal =
                      calcIdx >= 0 ? previewCalc.result?.lines[calcIdx]?.lineTotalInPaise ?? 0 : 0;

                    return (
                      <tr key={line.uid} className="align-top">
                        <td className="py-2 pr-2 text-slate-400">{idx + 1}</td>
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
                                        previousQuantity: undefined,
                                        overridePriceRupees: '',
                                        priceOverrideReason: '',
                                      }
                                    : l,
                                ),
                              );
                              setIsDirty(true);
                            }}
                          >
                            <option value="">Select item...</option>
                            {services.map((s) => (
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
                          {line.previousQuantity !== undefined && (
                            <div className="mt-0.5 text-right text-[10px] tabular-nums">
                              {(() => {
                                const prevQty = Number(line.previousQuantity);
                                const currQty = Number(line.quantity);
                                const diff =
                                  Number.isFinite(prevQty) && Number.isFinite(currQty)
                                    ? Math.round((currQty - prevQty) * 1000) / 1000
                                    : 0;
                                if (diff > 0) {
                                  return (
                                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                      Prev {line.previousQuantity} (+{diff})
                                    </span>
                                  );
                                }
                                if (diff < 0) {
                                  return (
                                    <span className="font-medium text-amber-600 dark:text-amber-400">
                                      Prev {line.previousQuantity} ({diff})
                                    </span>
                                  );
                                }
                                return (
                                  <span className="text-slate-400">Prev {line.previousQuantity}</span>
                                );
                              })()}
                            </div>
                          )}
                        </td>
                        <td className="py-2 pr-2">
                          <Input
                            type="number"
                            min="0"
                            step="0.001"
                            placeholder="Optional"
                            value={line.weightGrams}
                            onChange={(e) => {
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.uid === line.uid ? { ...l, weightGrams: e.target.value } : l,
                                ),
                              );
                              setIsDirty(true);
                            }}
                            className="tabular-nums text-right"
                          />
                        </td>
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

              {/* Payment Split Entries (hidden in Edit Mode to protect existing payment records) */}
              {isEditing ? (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-[11px] text-amber-800 dark:text-amber-300">
                  Existing recorded payments stay untouched. Use Receipt History or Outstanding
                  Dues to record additional payments or refunds.
                </div>
              ) : (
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
              )}

              <div className="flex justify-between pt-1 font-medium text-[#16A34A]">
                <span>{isEditing ? 'Already Paid' : 'Paid Amount'}</span>
                <span>{formatINR(totalPaidPaise)}</span>
              </div>
              <div className="flex justify-between font-semibold text-[#D97706]">
                <span>{isEditing ? 'Updated Receipt Due' : 'Current Receipt Due'}</span>
                <span>{formatINR(currentDuePaise)}</span>
              </div>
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
                <Printer className="h-4 w-4" /> {isEditing ? 'Update & Print Receipt' : 'Save & Print Receipt'}
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="gold"
                  isLoading={submitting}
                  disabled={Boolean(savedReceipt)}
                  onClick={() => void submitReceipt({ saveAsDraft: false })}
                >
                  <Save className="h-4 w-4" /> {isEditing ? 'Save Changes' : 'Save Receipt'}
                </Button>
                <Button
                  variant="secondary"
                  isLoading={submitting}
                  disabled={Boolean(savedReceipt)}
                  onClick={() => void submitReceipt({ saveAsDraft: false, afterAction: 'pdf' })}
                >
                  <Download className="h-4 w-4" /> {isEditing ? 'Update & PDF' : 'Save & PDF'}
                </Button>
              </div>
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

      {/* Mobile Sticky Quick-Total Bar (above bottom nav) */}
      {!savedReceipt && grandTotalPaise > 0 && (
        <div className="no-print safe-bottom fixed inset-x-0 bottom-16 z-30 border-t border-slate-200 bg-white/95 px-3 py-2 shadow-lg backdrop-blur dark:border-slate-800 dark:bg-[#0F172A]/95 md:hidden">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                Grand Total
              </div>
              <div className="truncate text-lg font-bold leading-tight text-[#0F172A] tabular-nums dark:text-white">
                {formatINR(grandTotalPaise)}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setPreviewOpen(true)}
              >
                <Eye className="h-3.5 w-3.5" /> Preview
              </Button>
              <Button
                size="sm"
                variant="gold"
                isLoading={submitting}
                onClick={() => void submitReceipt({ saveAsDraft: false, afterAction: 'print' })}
              >
                <Printer className="h-3.5 w-3.5" /> Save &amp; Print
              </Button>
            </div>
          </div>
        </div>
      )}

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
    </div>
  );
}
