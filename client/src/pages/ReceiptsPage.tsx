import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useReactToPrint } from 'react-to-print';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FilePlus2,
  IndianRupee,
  Printer,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  derivePaymentStatus,
  formatDisplayDateTime,
  formatINR,
  PERMISSIONS,
  type PaperWidth,
  type ReceiptDTO,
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
  EmptyState,
  Input,
  Label,
  Modal,
  PageHeader,
  Select,
  StatusBadge,
} from '@/components/ui';
import { ReceiptTemplate } from '@/components/receipts/ReceiptTemplate';
import {
  CombinedSummaryTemplate,
  type CombinedSummaryGroup,
} from '@/components/receipts/CombinedSummaryTemplate';
import { EditReceiptModal } from '@/components/receipts/EditReceiptModal';

type ReceiptRow = ReceiptDTO & {
  customerTotalDueInPaise?: number;
  customerUnpaidReceiptsCount?: number;
};

type GroupedHistoryEntry =
  | { kind: 'single'; key: string; receipt: ReceiptRow }
  | {
      kind: 'group';
      key: string;
      baseReceiptNumber: string;
      slips: Array<{ receipt: ReceiptRow; subLabel: string }>;
      customerName: string;
      customerPhone: string;
      salespersonLabel: string;
      latestDate: string;
      totalInPaise: number;
      paidInPaise: number;
      dueInPaise: number;
      paymentStatus: ReturnType<typeof derivePaymentStatus>;
      customerTotalDueInPaise: number;
      customerUnpaidReceiptsCount: number;
    };

function indexToAlphaSuffix(idx: number): string {
  let n = idx;
  let result = '';
  do {
    result = String.fromCharCode(97 + (n % 26)) + result;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return result;
}

function getBusinessDayKey(isoDate: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(isoDate));
  } catch {
    return isoDate.slice(0, 10);
  }
}

function groupReceiptsForHistory(
  receipts: ReceiptRow[],
  timeZone: string,
): GroupedHistoryEntry[] {
  const buckets = new Map<string, ReceiptRow[]>();
  const orderedSlots: Array<{ kind: 'single'; receipt: ReceiptRow } | { kind: 'groupKey'; key: string }> = [];

  for (const r of receipts) {
    // Only group finalized receipts with a clear customer identity
    if (r.receiptStatus !== 'FINALIZED') {
      orderedSlots.push({ kind: 'single', receipt: r });
      continue;
    }
    const nameNorm = r.customerSnapshot.name.trim().toLowerCase();
    const phoneNorm = r.customerSnapshot.phone.trim();
    const customerKey = r.customerId
      ? `id:${r.customerId}`
      : phoneNorm
        ? `ph:${nameNorm}|${phoneNorm}`
        : '';

    if (!customerKey) {
      orderedSlots.push({ kind: 'single', receipt: r });
      continue;
    }

    const dayKey = getBusinessDayKey(r.finalizedAt || r.createdAt, timeZone);
    const groupKey = `${customerKey}__${dayKey}`;
    const existing = buckets.get(groupKey);
    if (existing) {
      existing.push(r);
    } else {
      buckets.set(groupKey, [r]);
      orderedSlots.push({ kind: 'groupKey', key: groupKey });
    }
  }

  const entries: GroupedHistoryEntry[] = [];
  for (const slot of orderedSlots) {
    if (slot.kind === 'single') {
      entries.push({ kind: 'single', key: slot.receipt.id, receipt: slot.receipt });
      continue;
    }
    const list = buckets.get(slot.key)!;
    if (list.length === 1) {
      entries.push({ kind: 'single', key: list[0].id, receipt: list[0] });
      continue;
    }

    // Sort slips oldest -> newest so .a is the 1st slip, .b is the 2nd, etc.
    const sorted = [...list].sort((a, b) => {
      const ta = new Date(a.finalizedAt || a.createdAt).getTime();
      const tb = new Date(b.finalizedAt || b.createdAt).getTime();
      if (ta !== tb) return ta - tb;
      return (a.receiptNumber || '').localeCompare(b.receiptNumber || '');
    });

    const baseReceiptNumber = (sorted[0].receiptNumber || 'BILL').replace(/\.[a-z]+$/i, '');
    const slips = sorted.map((receipt, idx) => ({
      receipt,
      subLabel: `${baseReceiptNumber}.${indexToAlphaSuffix(idx)}`,
    }));

    const totalInPaise = sorted.reduce((sum, s) => sum + s.grandTotalInPaise, 0);
    const paidInPaise = sorted.reduce((sum, s) => sum + s.paidAmountInPaise, 0);
    const dueInPaise = sorted.reduce((sum, s) => sum + s.dueAmountInPaise, 0);
    const uniqueSalespeople = [...new Set(sorted.map((s) => s.salespersonSnapshot.name).filter(Boolean))];
    const latestReceipt = sorted[sorted.length - 1];
    const customerTotalDueInPaise = Math.max(
      0,
      ...sorted.map((s) => s.customerTotalDueInPaise ?? 0),
    );
    const customerUnpaidReceiptsCount = Math.max(
      0,
      ...sorted.map((s) => s.customerUnpaidReceiptsCount ?? 0),
    );

    entries.push({
      kind: 'group',
      key: slot.key,
      baseReceiptNumber,
      slips,
      customerName: latestReceipt.customerSnapshot.name,
      customerPhone: latestReceipt.customerSnapshot.phone,
      salespersonLabel: uniqueSalespeople.length === 1 ? uniqueSalespeople[0] : 'Multiple',
      latestDate: latestReceipt.finalizedAt || latestReceipt.createdAt,
      totalInPaise,
      paidInPaise,
      dueInPaise,
      paymentStatus: derivePaymentStatus(totalInPaise, Math.min(paidInPaise, totalInPaise)),
      customerTotalDueInPaise,
      customerUnpaidReceiptsCount,
    });
  }
  return entries;
}

export function ReceiptsPage({ draftsOnly = false }: { draftsOnly?: boolean }) {
  const { settings, can, isOwner } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const printRef = useRef<HTMLDivElement>(null);

  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [paymentStatus, setPaymentStatus] = useState(searchParams.get('paymentStatus') ?? '');
  const [receiptStatus, setReceiptStatus] = useState(
    draftsOnly ? 'DRAFT' : searchParams.get('receiptStatus') ?? '',
  );
  const [page, setPage] = useState(1);

  const [activeReceipt, setActiveReceipt] = useState<ReceiptRow | null>(null);
  const [summaryGroup, setSummaryGroup] = useState<CombinedSummaryGroup | null>(null);
  const summaryPrintRef = useRef<HTMLDivElement>(null);
  const [printDuplicate, setPrintDuplicate] = useState(false);
  const [paperWidth, setPaperWidth] = useState<PaperWidth>(settings?.paperWidth ?? '80mm');

  const [payModalReceipt, setPayModalReceipt] = useState<ReceiptDTO | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('CASH');
  const [payRef, setPayRef] = useState('');
  const [payIdempotencyKey, setPayIdempotencyKey] = useState('');
  const [recordingPayment, setRecordingPayment] = useState(false);

  const [deleteModalReceipt, setDeleteModalReceipt] = useState<ReceiptDTO | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [editModalReceipt, setEditModalReceipt] = useState<ReceiptDTO | null>(null);
  const pendingPrintIdRef = useRef<string | null>(null);

  const qs = new URLSearchParams({
    page: String(page),
    limit: '20',
    ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
    ...(paymentStatus ? { paymentStatus } : {}),
    ...(draftsOnly ? { receiptStatus: 'DRAFT' } : receiptStatus ? { receiptStatus } : {}),
  }).toString();

  const { data, isLoading } = useQuery({
    queryKey: ['receipts', qs],
    placeholderData: keepPreviousData,
    queryFn: async () => (await api.get(`/receipts?${qs}`)).data,
  });

  const receipts = (data?.data ?? []) as ReceiptRow[];
  const meta = data?.meta;

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const toggleGroup = (key: string) =>
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));

  const historyEntries = useMemo(
    () => groupReceiptsForHistory(receipts, settings?.timezone || 'Asia/Kolkata'),
    [receipts, settings?.timezone],
  );

  const triggerPrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: activeReceipt?.receiptNumber || 'Receipt',
    pageStyle: buildReceiptPrintPageStyle(),
  });

  const triggerSummaryPrint = useReactToPrint({
    contentRef: summaryPrintRef,
    documentTitle: summaryGroup ? `${summaryGroup.baseReceiptNumber}-Summary` : 'Combined-Summary',
    pageStyle: buildReceiptPrintPageStyle(),
  });

  useEffect(() => {
    if (
      pendingPrintIdRef.current &&
      activeReceipt?.id === pendingPrintIdRef.current &&
      printRef.current
    ) {
      pendingPrintIdRef.current = null;
      requestAnimationFrame(() => triggerPrint());
    }
  }, [activeReceipt, triggerPrint]);

  const openAndPrint = (r: ReceiptDTO) => {
    pendingPrintIdRef.current = r.id;
    setPrintDuplicate(false);
    setActiveReceipt(r);
    if (r.receiptStatus === 'FINALIZED') {
      // Increment reprint counter in the background so the print dialog opens immediately
      void api.post(`/receipts/${r.id}/reprint`).catch(() => {
        // Non-blocking audit counter increment
      });
    }
  };

  const handleDownloadPdf = async (r: ReceiptDTO) => {
    try {
      const res = await api.get(
        `/receipts/${r.id}/pdf?paperWidth=${paperWidth}&duplicate=false`,
        { responseType: 'blob' },
      );
      triggerBlobDownload(res.data, `${r.receiptNumber || 'draft-receipt'}.pdf`);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleFinalizeDraft = async (r: ReceiptDTO) => {
    try {
      const res = await api.post(`/receipts/${r.id}/finalize`, { payments: [] });
      toast.success(`Finalized as ${res.data.data.receiptNumber}`);
      invalidateBusinessQueries(queryClient);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const openPayModal = (r: ReceiptDTO) => {
    setPayModalReceipt(r);
    setPayAmount(paiseToRupeesInput(r.dueAmountInPaise));
    setPayMethod(settings?.paymentMethods?.[0] || 'CASH');
    setPayRef('');
    setPayIdempotencyKey(createIdempotencyKey());
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalReceipt || recordingPayment) return;
    setRecordingPayment(true);
    try {
      await api.post(`/receipts/${payModalReceipt.id}/payments`, {
        amountInPaise: rupeesInputToPaise(payAmount),
        paymentMethod: payMethod,
        transactionReference: payRef.trim(),
        idempotencyKey: payIdempotencyKey || createIdempotencyKey(),
      });
      toast.success('Payment recorded successfully.');
      setPayModalReceipt(null);
      setPayRef('');
      setPayIdempotencyKey('');
      invalidateBusinessQueries(queryClient);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setRecordingPayment(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteModalReceipt) return;
    setDeleting(true);
    try {
      await api.delete(`/receipts/${deleteModalReceipt.id}`);
      toast.success(`Receipt ${deleteModalReceipt.receiptNumber || 'DRAFT'} deleted.`);
      setDeleteModalReceipt(null);
      invalidateBusinessQueries(queryClient);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={draftsOnly ? 'Draft Receipts' : 'Receipt History'}
        subtitle={
          draftsOnly
            ? 'Unfinalized drafts. Receipt numbers are assigned strictly upon finalization.'
            : 'Search, reprint, download PDF, collect dues, or void receipts.'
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
            <Link to="/receipts/new">
              <Button>
                <FilePlus2 className="h-4 w-4" /> Create Receipt
              </Button>
            </Link>
          </>
        }
      />

      <Card className="p-3">
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search receipt #, customer, phone..."
            className="col-span-2 w-full sm:w-72"
          />
          {!draftsOnly && (
            <Select
              value={receiptStatus}
              onChange={(e) => {
                setReceiptStatus(e.target.value);
                setPage(1);
              }}
              className="w-full sm:w-40"
            >
              <option value="">All Lifecycle</option>
              <option value="FINALIZED">Finalized</option>
              <option value="VOID">Void</option>
            </Select>
          )}
          <Select
            value={paymentStatus}
            onChange={(e) => {
              setPaymentStatus(e.target.value);
              setPage(1);
            }}
            className={draftsOnly ? 'col-span-2 w-full sm:w-44' : 'w-full sm:w-44'}
          >
            <option value="">All Payment Status</option>
            <option value="PAID">Paid</option>
            <option value="PARTIALLY_PAID">Partially Paid</option>
            <option value="UNPAID">Unpaid</option>
          </Select>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading receipts...</div>
        ) : receipts.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={FilePlus2}
              title="No receipts found"
              description="Try adjusting filters or create a new sales receipt."
              action={
                <Link to="/receipts/new">
                  <Button>Create Receipt</Button>
                </Link>
              }
            />
          </div>
        ) : (
          <>
          {/* Mobile Receipt Cards */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
            {historyEntries.map((entry) => {
              if (entry.kind === 'single') {
                const r = entry.receipt;
                return (
                  <div key={entry.key} className="space-y-2.5 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100">
                          {r.receiptNumber || <span className="italic text-slate-400">DRAFT</span>}
                        </div>
                        <div className="truncate text-xs font-medium text-slate-700 dark:text-slate-300">
                          {r.customerSnapshot.name}
                          {r.customerSnapshot.phone ? ` · ${r.customerSnapshot.phone}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {formatDisplayDateTime(r.finalizedAt || r.createdAt)} · {r.salespersonSnapshot.name}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <StatusBadge status={r.paymentStatus} />
                        {r.receiptStatus !== 'FINALIZED' && <StatusBadge status={r.receiptStatus} />}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-900/70">
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Total</div>
                        <div className="font-bold tabular-nums">{formatINR(r.grandTotalInPaise)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Paid</div>
                        <div className="font-semibold text-[#16A34A] tabular-nums">
                          {formatINR(r.paidAmountInPaise)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Due</div>
                        <div className="font-semibold text-[#D97706] tabular-nums">
                          {formatINR(r.dueAmountInPaise)}
                        </div>
                        {(r.customerTotalDueInPaise ?? 0) > r.dueAmountInPaise && (
                          <div className="mt-0.5 text-[10px] font-medium text-amber-600/90 tabular-nums dark:text-amber-400">
                            Total: {formatINR(r.customerTotalDueInPaise ?? 0)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setActiveReceipt(r);
                          setPrintDuplicate(false);
                        }}
                      >
                        <Eye className="h-3.5 w-3.5" /> View
                      </Button>
                      {r.receiptStatus === 'DRAFT' && (
                        <Button size="sm" variant="success" onClick={() => void handleFinalizeDraft(r)}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Finalize
                        </Button>
                      )}
                      {r.receiptStatus === 'FINALIZED' && (
                        <>
                          <Button size="sm" variant="primary" onClick={() => void openAndPrint(r)}>
                            <Printer className="h-3.5 w-3.5" /> Print
                          </Button>
                          <button
                            type="button"
                            title="Download PDF"
                            onClick={() => void handleDownloadPdf(r)}
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                          {r.dueAmountInPaise > 0 && can(PERMISSIONS.PAYMENTS_RECORD) && (
                            <button
                              type="button"
                              title="Record Payment"
                              onClick={() => openPayModal(r)}
                              className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#16A34A] text-white"
                            >
                              <IndianRupee className="h-4 w-4" />
                            </button>
                          )}
                        </>
                      )}
                      {r.receiptStatus !== 'VOID' && (isOwner || can(PERMISSIONS.RECEIPTS_VOID)) && (
                        <button
                          type="button"
                          title="Edit Receipt"
                          onClick={() => setEditModalReceipt(r)}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#C6A75E]/60 text-[#9A7B32] dark:text-[#F5D76E]"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                      )}
                      {(isOwner || can(PERMISSIONS.RECEIPTS_VOID)) && (
                        <button
                          type="button"
                          title="Delete Receipt"
                          onClick={() => setDeleteModalReceipt(r)}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 text-red-600 dark:border-red-900/60 dark:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              const isExpanded = Boolean(expandedGroups[entry.key]);
              return (
                <div
                  key={entry.key}
                  className={isExpanded ? 'border-l-2 border-l-[#C6A75E] bg-amber-50/30 dark:bg-[#C6A75E]/[0.03]' : ''}
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(entry.key)}
                    className="w-full space-y-2.5 p-3.5 text-left transition active:bg-slate-50 dark:active:bg-slate-800/40"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-[#0F172A] dark:text-slate-100">
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 shrink-0 text-[#C6A75E]" />
                          ) : (
                            <ChevronRight className="h-4 w-4 shrink-0 text-[#C6A75E]" />
                          )}
                          <span>{entry.baseReceiptNumber}</span>
                          <span className="rounded-full bg-[#C6A75E]/15 px-2 py-0.5 text-[10px] font-semibold text-[#8A6D29] dark:text-[#F5D76E]">
                            {entry.slips.length} slips
                          </span>
                        </div>
                        <div className="truncate pl-5 text-xs font-medium text-slate-700 dark:text-slate-300">
                          {entry.customerName}
                          {entry.customerPhone ? ` · ${entry.customerPhone}` : ''}
                        </div>
                        <div className="pl-5 text-[11px] text-slate-400">
                          {formatDisplayDateTime(entry.latestDate)} · {entry.salespersonLabel}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <StatusBadge status={entry.paymentStatus} />
                        <span className="text-[10px] font-medium text-[#8A6D29] dark:text-[#F5D76E]">
                          {isExpanded ? 'Hide slips' : 'View slips'}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-900/70">
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Total</div>
                        <div className="font-bold tabular-nums">{formatINR(entry.totalInPaise)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Paid</div>
                        <div className="font-semibold text-[#16A34A] tabular-nums">
                          {formatINR(entry.paidInPaise)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Due</div>
                        <div className="font-semibold text-[#D97706] tabular-nums">
                          {formatINR(entry.dueInPaise)}
                        </div>
                        {entry.customerTotalDueInPaise > entry.dueInPaise && (
                          <div className="mt-0.5 text-[10px] font-medium text-amber-600/90 tabular-nums dark:text-amber-400">
                            All: {formatINR(entry.customerTotalDueInPaise)}
                          </div>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex justify-end px-3.5 pb-2.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSummaryGroup(entry);
                      }}
                    >
                      <Printer className="h-3.5 w-3.5" /> Combined Statement
                    </Button>
                  </div>

                  {isExpanded && (
                    <div className="mx-2.5 mb-3 divide-y divide-dashed divide-[#C6A75E]/25 overflow-hidden rounded-xl border border-[#C6A75E]/35 bg-slate-100/90 px-3 dark:bg-[#070C17]">
                      {entry.slips.map(({ receipt: r, subLabel }) => (
                        <div key={r.id} className="space-y-2 py-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="inline-flex items-center rounded bg-[#C6A75E]/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#8A6D29] dark:text-[#F5D76E]">
                                  Slip {subLabel.split('.').pop()}
                                </span>
                                <span className="text-xs font-bold text-[#0F172A] dark:text-[#F5D76E]">
                                  {subLabel}
                                </span>
                              </div>
                              {r.receiptNumber &&
                                r.receiptNumber !== entry.baseReceiptNumber &&
                                r.receiptNumber !== subLabel && (
                                  <div className="font-mono text-[10px] text-slate-400">
                                    Ref: {r.receiptNumber}
                                  </div>
                                )}
                              <div className="text-[10px] text-slate-400">
                                {formatDisplayDateTime(r.finalizedAt || r.createdAt)} · {r.salespersonSnapshot.name}
                              </div>
                            </div>
                            <StatusBadge status={r.paymentStatus} />
                          </div>

                          <div className="grid grid-cols-3 gap-2 rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] dark:bg-slate-900/90">
                            <div>
                              <span className="text-slate-400">Total </span>
                              <span className="font-semibold tabular-nums">{formatINR(r.grandTotalInPaise)}</span>
                            </div>
                            <div>
                              <span className="text-slate-400">Paid </span>
                              <span className="font-semibold text-[#16A34A] tabular-nums">{formatINR(r.paidAmountInPaise)}</span>
                            </div>
                            <div>
                              <span className="text-slate-400">Due </span>
                              <span className="font-semibold text-[#D97706] tabular-nums">{formatINR(r.dueAmountInPaise)}</span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setActiveReceipt(r);
                                setPrintDuplicate(false);
                              }}
                            >
                              <Eye className="h-3.5 w-3.5" /> View
                            </Button>
                            <Button size="sm" variant="primary" onClick={() => void openAndPrint(r)}>
                              <Printer className="h-3.5 w-3.5" /> Print
                            </Button>
                            <button
                              type="button"
                              title="Download PDF"
                              onClick={() => void handleDownloadPdf(r)}
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            {r.dueAmountInPaise > 0 && can(PERMISSIONS.PAYMENTS_RECORD) && (
                              <button
                                type="button"
                                title="Record Payment"
                                onClick={() => openPayModal(r)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#16A34A] text-white"
                              >
                                <IndianRupee className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {(isOwner || can(PERMISSIONS.RECEIPTS_VOID)) && (
                              <button
                                type="button"
                                title="Edit Receipt"
                                onClick={() => setEditModalReceipt(r)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#C6A75E]/60 text-[#9A7B32] dark:text-[#F5D76E]"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {(isOwner || can(PERMISSIONS.RECEIPTS_VOID)) && (
                              <button
                                type="button"
                                title="Delete Receipt"
                                onClick={() => setDeleteModalReceipt(r)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 text-red-600 dark:border-red-900/60 dark:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500 dark:bg-slate-900">
                <tr>
                  <th className="px-2.5 py-2.5">Receipt #</th>
                  <th className="px-2.5 py-2.5">Customer</th>
                  <th className="px-2.5 py-2.5">Date &amp; Time</th>
                  <th className="px-2.5 py-2.5">Salesperson</th>
                  <th className="px-2.5 py-2.5 text-right">Total</th>
                  <th className="px-2.5 py-2.5 text-right">Received</th>
                  <th className="px-2.5 py-2.5 text-right">Due</th>
                  <th className="px-2.5 py-2.5">Payment</th>
                  <th className="px-2.5 py-2.5">Status</th>
                  <th className="w-[132px] px-2.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {historyEntries.map((entry) => {
                  if (entry.kind === 'single') {
                    const r = entry.receipt;
                    return (
                      <tr key={entry.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="whitespace-nowrap px-2.5 py-2.5 font-semibold text-[#0F172A] dark:text-slate-100">
                          {r.receiptNumber || <span className="italic text-slate-400">DRAFT</span>}
                        </td>
                        <td className="max-w-[140px] px-2.5 py-2.5">
                          <div className="truncate font-medium" title={r.customerSnapshot.name}>
                            {r.customerSnapshot.name}
                          </div>
                          {r.customerSnapshot.phone && (
                            <div className="truncate text-[10px] text-slate-400">
                              {r.customerSnapshot.phone}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-[11px] text-slate-500">
                          {formatDisplayDateTime(r.finalizedAt || r.createdAt)}
                        </td>
                        <td className="max-w-[100px] truncate px-2.5 py-2.5 text-[11px] text-slate-600 dark:text-slate-300" title={r.salespersonSnapshot.name}>
                          {r.salespersonSnapshot.name}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold tabular-nums">
                          {formatINR(r.grandTotalInPaise)}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums text-[#16A34A]">
                          {formatINR(r.paidAmountInPaise)}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium tabular-nums text-[#D97706]">
                          <div>{formatINR(r.dueAmountInPaise)}</div>
                          {(r.customerTotalDueInPaise ?? 0) > r.dueAmountInPaise && (
                            <div
                              title={`Customer total pending due across ${r.customerUnpaidReceiptsCount || 1} unpaid bill(s)`}
                              className="mt-0.5 text-[10px] font-semibold text-amber-600/90 dark:text-amber-400"
                            >
                              Total Due: {formatINR(r.customerTotalDueInPaise ?? 0)}
                            </div>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5">
                          <StatusBadge status={r.paymentStatus} />
                        </td>
                        <td className="px-2.5 py-2.5">
                          <StatusBadge status={r.receiptStatus} />
                        </td>
                        <td className="px-2 py-2.5">
                          <div className="flex items-center justify-end gap-0.5">
                            <button
                              type="button"
                              title="View Details"
                              onClick={() => {
                                setActiveReceipt(r);
                                setPrintDuplicate(false);
                              }}
                              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            {r.receiptStatus === 'DRAFT' && (
                              <button
                                type="button"
                                title="Finalize Draft"
                                onClick={() => void handleFinalizeDraft(r)}
                                className="rounded p-1 text-green-600 hover:bg-green-50 dark:hover:bg-green-950/40"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {r.receiptStatus === 'FINALIZED' && (
                              <>
                                <button
                                  type="button"
                                  title="Print Receipt"
                                  onClick={() => void openAndPrint(r)}
                                  className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Download PDF"
                                  onClick={() => void handleDownloadPdf(r)}
                                  className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </button>
                                {r.dueAmountInPaise > 0 && can(PERMISSIONS.PAYMENTS_RECORD) && (
                                  <button
                                    type="button"
                                    title="Record Payment"
                                    onClick={() => openPayModal(r)}
                                    className="rounded p-1 text-[#16A34A] hover:bg-green-50 dark:hover:bg-green-950/40"
                                  >
                                    <IndianRupee className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                            {r.receiptStatus !== 'VOID' && (isOwner || can(PERMISSIONS.RECEIPTS_VOID)) && (
                              <button
                                type="button"
                                title="Edit Receipt"
                                onClick={() => setEditModalReceipt(r)}
                                className="rounded p-1 text-[#9A7B32] hover:bg-amber-50 dark:text-[#F5D76E] dark:hover:bg-slate-800"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {(isOwner || can(PERMISSIONS.RECEIPTS_VOID)) && (
                              <button
                                type="button"
                                title="Delete Receipt"
                                onClick={() => setDeleteModalReceipt(r)}
                                className="rounded p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  const isExpanded = Boolean(expandedGroups[entry.key]);
                  return (
                    <Fragment key={entry.key}>
                      <tr
                        onClick={() => toggleGroup(entry.key)}
                        className={`cursor-pointer transition hover:bg-amber-50/70 dark:hover:bg-[#C6A75E]/[0.12] ${
                          isExpanded
                            ? 'border-l-4 border-t border-l-[#C6A75E] border-t-[#C6A75E]/40 bg-amber-50/70 dark:bg-[#C6A75E]/[0.10]'
                            : ''
                        }`}
                      >
                        <td className="whitespace-nowrap px-2.5 py-2.5 font-semibold text-[#0F172A] dark:text-slate-100">
                          <div className="flex items-center gap-1">
                            <span>{entry.baseReceiptNumber}</span>
                            <span className="whitespace-nowrap rounded-full bg-[#C6A75E]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#8A6D29] dark:text-[#F5D76E]">
                              {entry.slips.length} slips
                            </span>
                          </div>
                        </td>
                        <td className="max-w-[140px] px-2.5 py-2.5">
                          <div className="truncate font-medium" title={entry.customerName}>
                            {entry.customerName}
                          </div>
                          {entry.customerPhone && (
                            <div className="truncate text-[10px] text-slate-400">
                              {entry.customerPhone}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-[11px] text-slate-500">
                          {formatDisplayDateTime(entry.latestDate)}
                        </td>
                        <td className="max-w-[100px] truncate px-2.5 py-2.5 text-[11px] text-slate-600 dark:text-slate-300" title={entry.salespersonLabel}>
                          {entry.salespersonLabel}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-bold tabular-nums">
                          {formatINR(entry.totalInPaise)}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium tabular-nums text-[#16A34A]">
                          {formatINR(entry.paidInPaise)}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold tabular-nums text-[#D97706]">
                          <div>{formatINR(entry.dueInPaise)}</div>
                          {entry.customerTotalDueInPaise > entry.dueInPaise && (
                            <div
                              title={`Customer total pending due across ${entry.customerUnpaidReceiptsCount || 1} unpaid bill(s)`}
                              className="mt-0.5 text-[10px] font-semibold text-amber-600/90 dark:text-amber-400"
                            >
                              All-days Due: {formatINR(entry.customerTotalDueInPaise)}
                            </div>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5">
                          <StatusBadge status={entry.paymentStatus} />
                        </td>
                        <td className="px-2.5 py-2.5">
                          <StatusBadge status="FINALIZED" />
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              title="Print Combined Summary Statement"
                              aria-label="Print Combined Summary Statement"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSummaryGroup(entry);
                              }}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 transition hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                            >
                              <Printer className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title={isExpanded ? 'Hide Slips' : 'Show Slips'}
                              aria-label={isExpanded ? 'Hide Slips' : 'Show Slips'}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleGroup(entry.key);
                              }}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#C6A75E]/40 text-[#8A6D29] transition hover:bg-[#C6A75E]/10 dark:text-[#F5D76E]"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded &&
                        entry.slips.map(({ receipt: r, subLabel }, slipIdx) => {
                          const isLastSlip = slipIdx === entry.slips.length - 1;
                          const suffix = subLabel.split('.').pop()?.toUpperCase() || '';
                          return (
                            <tr
                              key={r.id}
                              className={`border-l-4 border-l-[#C6A75E] bg-slate-100/90 hover:bg-slate-200/70 dark:bg-[#070C17] dark:hover:bg-[#0C1426] ${
                                isLastSlip
                                  ? 'border-b-2 border-b-[#C6A75E]/40'
                                  : 'border-b border-dashed border-b-[#C6A75E]/25'
                              }`}
                            >
                              <td className="whitespace-nowrap py-2 pl-5 pr-2.5">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    aria-hidden="true"
                                    className="font-mono text-xs leading-none text-[#C6A75E]/70"
                                  >
                                    {isLastSlip ? '└' : '├'}
                                  </span>
                                  <div>
                                    <div className="text-[11px] font-semibold text-[#8A6D29] dark:text-[#F5D76E]">
                                      {subLabel}
                                    </div>
                                    {r.receiptNumber &&
                                      r.receiptNumber !== entry.baseReceiptNumber &&
                                      r.receiptNumber !== subLabel && (
                                        <div className="font-mono text-[10px] text-slate-400">
                                          Ref: {r.receiptNumber}
                                        </div>
                                      )}
                                  </div>
                                </div>
                              </td>
                              <td className="px-2.5 py-2">
                                <span className="inline-flex items-center rounded border border-[#C6A75E]/30 bg-[#C6A75E]/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#8A6D29] dark:text-[#F5D76E]/90">
                                  Slip {suffix}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-2 text-[11px] text-slate-400">
                                {formatDisplayDateTime(r.finalizedAt || r.createdAt)}
                              </td>
                              <td className="max-w-[100px] truncate px-2.5 py-2 text-[11px] text-slate-500 dark:text-slate-400" title={r.salespersonSnapshot.name}>
                                {r.salespersonSnapshot.name}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-2 text-right text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                                {formatINR(r.grandTotalInPaise)}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-2 text-right text-[11px] tabular-nums text-[#16A34A]">
                                {formatINR(r.paidAmountInPaise)}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-2 text-right text-[11px] font-medium tabular-nums text-[#D97706]">
                                {formatINR(r.dueAmountInPaise)}
                              </td>
                              <td className="px-2.5 py-2">
                                <StatusBadge status={r.paymentStatus} />
                              </td>
                              <td className="px-2.5 py-2">
                                <StatusBadge status={r.receiptStatus} />
                              </td>
                              <td className="px-2 py-2">
                                <div className="flex items-center justify-end gap-0.5">
                                  <button
                                    type="button"
                                    title="View Details"
                                    onClick={() => {
                                      setActiveReceipt(r);
                                      setPrintDuplicate(false);
                                    }}
                                    className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:hover:bg-slate-700"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Print Receipt"
                                    onClick={() => void openAndPrint(r)}
                                    className="rounded p-1 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                                  >
                                    <Printer className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Download PDF"
                                    onClick={() => void handleDownloadPdf(r)}
                                    className="rounded p-1 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                  </button>
                                  {r.dueAmountInPaise > 0 && can(PERMISSIONS.PAYMENTS_RECORD) && (
                                    <button
                                      type="button"
                                      title="Record Payment"
                                      onClick={() => openPayModal(r)}
                                      className="rounded p-1 text-[#16A34A] hover:bg-green-50 dark:hover:bg-green-950/40"
                                    >
                                      <IndianRupee className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  {(isOwner || can(PERMISSIONS.RECEIPTS_VOID)) && (
                                    <button
                                      type="button"
                                      title="Edit Receipt"
                                      onClick={() => setEditModalReceipt(r)}
                                      className="rounded p-1 text-[#9A7B32] hover:bg-amber-50 dark:text-[#F5D76E] dark:hover:bg-slate-700"
                                    >
                                      <Edit3 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  {(isOwner || can(PERMISSIONS.RECEIPTS_VOID)) && (
                                    <button
                                      type="button"
                                      title="Delete Receipt"
                                      onClick={() => setDeleteModalReceipt(r)}
                                      className="rounded p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}

        {meta && meta.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
            <span className="text-slate-500">
              Page {meta.page} of {meta.totalPages} ({meta.total} receipts)
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={page >= meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Combined Summary Statement Print Modal */}
      <Modal
        open={Boolean(summaryGroup)}
        onClose={() => setSummaryGroup(null)}
        title={
          summaryGroup
            ? `Combined Summary — ${summaryGroup.baseReceiptNumber} (${summaryGroup.slips.length} slips)`
            : 'Combined Summary'
        }
        description="Printable statement combining all slips in this group with total balance due."
        maxWidth="max-w-lg"
      >
        {summaryGroup && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900">
              <span className="text-slate-600 dark:text-slate-300">Paper size:</span>
              <Select
                value={paperWidth}
                onChange={(e) => setPaperWidth(e.target.value as PaperWidth)}
                className="h-8 w-28 text-xs"
              >
                <option value="58mm">58mm</option>
                <option value="80mm">80mm</option>
                <option value="A4">A4</option>
              </Select>
            </div>
            <CombinedSummaryTemplate
              ref={summaryPrintRef}
              group={summaryGroup}
              paperWidth={paperWidth}
              timeZone={settings?.timezone}
              shop={
                settings
                  ? {
                      shopName: settings.shopName,
                      address: settings.address,
                      phone: settings.phone,
                      email: settings.email,
                      optionalGSTIN: settings.optionalGSTIN,
                      receiptLogo: settings.receiptLogo,
                      footerMessage: settings.footerMessage,
                    }
                  : undefined
              }
            />
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setSummaryGroup(null)}>
                Close
              </Button>
              <Button onClick={() => triggerSummaryPrint()}>
                <Printer className="h-4 w-4" /> Print Summary Statement
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Receipt Preview & Print Modal */}
      <Modal
        open={Boolean(activeReceipt)}
        onClose={() => setActiveReceipt(null)}
        title={`Receipt ${activeReceipt?.receiptNumber || 'DRAFT'}`}
        description={
          activeReceipt?.voidReason ? `Void reason: ${activeReceipt.voidReason}` : undefined
        }
        maxWidth="max-w-lg"
      >
        {activeReceipt && (
          <div className="space-y-4">
            {(activeReceipt.customerTotalDueInPaise ?? 0) > activeReceipt.dueAmountInPaise && (
              <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-200">
                <span>
                  Customer Total Due
                  {(activeReceipt.customerUnpaidReceiptsCount ?? 0) > 1
                    ? ` (${activeReceipt.customerUnpaidReceiptsCount} unpaid bills)`
                    : ''}
                  :{' '}
                  <strong className="tabular-nums">
                    {formatINR(activeReceipt.customerTotalDueInPaise ?? 0)}
                  </strong>
                </span>
                <span className="text-[11px] opacity-80 tabular-nums">
                  This bill due: {formatINR(activeReceipt.dueAmountInPaise)}
                </span>
              </div>
            )}
            <ReceiptTemplate
              ref={printRef}
              receipt={{
                ...activeReceipt,
                shopSnapshot: {
                  ...activeReceipt.shopSnapshot,
                  receiptLogo:
                    activeReceipt.shopSnapshot?.receiptLogo ||
                    settings?.receiptLogo ||
                    '/branding/sr-receipt-mono.svg',
                },
              }}
              paperWidth={paperWidth}
              timeZone={settings?.timezone}
              isDuplicate={printDuplicate}
            />
            <div className="flex flex-wrap justify-end gap-2">
              {activeReceipt.receiptStatus === 'FINALIZED' && (
                <>
                  <Button variant="secondary" onClick={() => void handleDownloadPdf(activeReceipt)}>
                    <Download className="h-4 w-4" /> PDF
                  </Button>
                  <Button onClick={() => triggerPrint()}>
                    <Printer className="h-4 w-4" /> Print
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Record Payment Modal */}
      <Modal
        open={Boolean(payModalReceipt)}
        onClose={() => {
          if (!recordingPayment) setPayModalReceipt(null);
        }}
        title={`Record Payment — ${payModalReceipt?.receiptNumber || ''}`}
        maxWidth="max-w-md"
      >
        {payModalReceipt && (
          <form onSubmit={handleRecordPayment} className="space-y-3">
            <div className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-900">
              Remaining Due:{' '}
              <span className="font-bold text-[#D97706] tabular-nums">
                {formatINR(payModalReceipt.dueAmountInPaise)}
              </span>
            </div>
            <div>
              <Label>Amount (₹) *</Label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                max={paiseToRupeesInput(payModalReceipt.dueAmountInPaise)}
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
              />
            </div>
            <div>
              <Label>Payment Method</Label>
              <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                {(settings?.paymentMethods ?? ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'OTHER']).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Reference # (optional)</Label>
              <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" disabled={recordingPayment} onClick={() => setPayModalReceipt(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="success" isLoading={recordingPayment}>
                Save Payment
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Edit Receipt Modal */}
      <EditReceiptModal
        receipt={editModalReceipt}
        paperWidth={paperWidth}
        onClose={() => setEditModalReceipt(null)}
        onSaved={(updated, action) => {
          if (action === 'print') {
            pendingPrintIdRef.current = updated.id;
            setPrintDuplicate(false);
            setActiveReceipt(updated);
          }
        }}
      />

      {/* Delete Receipt Modal */}
      <Modal
        open={Boolean(deleteModalReceipt)}
        onClose={() => setDeleteModalReceipt(null)}
        title={`Delete Receipt — ${deleteModalReceipt?.receiptNumber || 'DRAFT'}`}
        description="This permanently deletes the receipt and cleanly removes any payments linked solely to it so dashboard totals stay accurate."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          {deleteModalReceipt && (
            <div className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-900">
              <div>Customer: <strong>{deleteModalReceipt.customerSnapshot.name}</strong></div>
              <div>Total: <strong className="tabular-nums">{formatINR(deleteModalReceipt.grandTotalInPaise)}</strong></div>
              <div>Paid: <strong className="text-[#16A34A] tabular-nums">{formatINR(deleteModalReceipt.paidAmountInPaise)}</strong></div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeleteModalReceipt(null)}>
              Cancel
            </Button>
            <Button type="button" variant="danger" isLoading={deleting} onClick={() => void handleDelete()}>
              Delete Permanently
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
