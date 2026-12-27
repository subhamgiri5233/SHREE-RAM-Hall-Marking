import { Fragment, useMemo, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Copy, IndianRupee, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { formatINR, PERMISSIONS } from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { api } from '@/lib/api';
import {
  createIdempotencyKey,
  getApiErrorMessage,
  invalidateBusinessQueries,
  paiseToRupeesInput,
  rupeesInputToPaise,
} from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  Modal,
  PageHeader,
  Select,
} from '@/components/ui';

type DueGroupEntry =
  | { kind: 'single'; key: string; row: any }
  | {
      kind: 'group';
      key: string;
      baseReceiptNumber: string;
      customerName: string;
      customerPhone: string;
      billedInPaise: number;
      paidInPaise: number;
      dueInPaise: number;
      maxOutstandingDays: number;
      isOverdue: boolean;
      slips: Array<{ row: any; subLabel: string }>;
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

function groupDuesRows(rows: any[]): DueGroupEntry[] {
  const buckets = new Map<string, any[]>();
  const orderedSlots: Array<{ kind: 'single'; row: any } | { kind: 'groupKey'; key: string }> = [];

  for (const r of rows) {
    const rawNum = String(r.receiptNumber || '').trim();
    const baseNum = rawNum.replace(/\.[a-z]+$/i, '');
    if (!baseNum) {
      orderedSlots.push({ kind: 'single', row: r });
      continue;
    }
    const custKey = r.customerId
      ? `id:${r.customerId}`
      : `${String(r.customerName || '').trim().toLowerCase()}|${String(r.customerPhone || '').trim()}`;
    const groupKey = `${baseNum}__${custKey}`;
    const existing = buckets.get(groupKey);
    if (existing) {
      existing.push(r);
    } else {
      buckets.set(groupKey, [r]);
      orderedSlots.push({ kind: 'groupKey', key: groupKey });
    }
  }

  const entries: DueGroupEntry[] = [];
  for (const slot of orderedSlots) {
    if (slot.kind === 'single') {
      entries.push({ kind: 'single', key: slot.row.id, row: slot.row });
      continue;
    }
    const list = buckets.get(slot.key)!;
    if (list.length === 1) {
      entries.push({ kind: 'single', key: list[0].id, row: list[0] });
      continue;
    }
    const sorted = [...list].sort((a, b) =>
      String(a.receiptNumber || '').localeCompare(String(b.receiptNumber || '')),
    );
    const baseReceiptNumber = String(sorted[0].receiptNumber || '').replace(/\.[a-z]+$/i, '');
    const slips = sorted.map((row, idx) => ({
      row,
      subLabel: `${baseReceiptNumber}.${indexToAlphaSuffix(idx)}`,
    }));

    entries.push({
      kind: 'group',
      key: slot.key,
      baseReceiptNumber,
      customerName: sorted[0].customerName,
      customerPhone: sorted[0].customerPhone || '',
      billedInPaise: sorted.reduce((s, r) => s + (r.grandTotalInPaise ?? 0), 0),
      paidInPaise: sorted.reduce((s, r) => s + (r.paidAmountInPaise ?? 0), 0),
      dueInPaise: sorted.reduce((s, r) => s + (r.dueAmountInPaise ?? 0), 0),
      maxOutstandingDays: Math.max(...sorted.map((r) => r.outstandingDays ?? 0)),
      isOverdue: sorted.some((r) => Boolean(r.isOverdue)),
      slips,
    });
  }
  return entries;
}

export function DuesPage() {
  const { settings, can } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [payRow, setPayRow] = useState<any | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('CASH');
  const [ref, setRef] = useState('');
  const [payIdempotencyKey, setPayIdempotencyKey] = useState('');
  const [recordingPayment, setRecordingPayment] = useState(false);

  const { data: summary } = useQuery({
    queryKey: ['dues-summary'],
    queryFn: async () => (await api.get('/dues/summary')).data.data,
  });

  const { data: aging = [] } = useQuery({
    queryKey: ['dues-aging'],
    queryFn: async () => (await api.get('/dues/aging')).data.data as any[],
  });

  const { data: duesRes, isLoading: loadingDues } = useQuery({
    queryKey: ['dues-list', debouncedSearch, overdueOnly],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      (
        await api.get(
          `/dues?limit=100&overdueOnly=${overdueOnly}&search=${encodeURIComponent(debouncedSearch)}`,
        )
      ).data,
  });
  const rows = (duesRes?.data ?? []) as any[];
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const toggleGroup = (key: string) =>
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  const groupedEntries = useMemo(() => groupDuesRows(rows), [rows]);

  const openCollectModal = (r: any) => {
    setPayRow(r);
    setAmount(paiseToRupeesInput(r.dueAmountInPaise));
    setMethod(settings?.paymentMethods?.[0] || 'CASH');
    setRef('');
    setPayIdempotencyKey(createIdempotencyKey());
  };

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payRow || recordingPayment) return;
    setRecordingPayment(true);
    try {
      await api.post(`/receipts/${payRow.id}/payments`, {
        amountInPaise: rupeesInputToPaise(amount),
        paymentMethod: method,
        transactionReference: ref.trim(),
        idempotencyKey: payIdempotencyKey || createIdempotencyKey(),
      });
      toast.success('Due payment recorded.');
      setPayRow(null);
      setRef('');
      setPayIdempotencyKey('');
      invalidateBusinessQueries(queryClient);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setRecordingPayment(false);
    }
  };

  const copyReminder = async (r: any) => {
    const text = `Namaste ${r.customerName}, gentle reminder from ${settings?.shopName || 'SHREE RAM HALL MARKING'}. Your receipt ${r.receiptNumber} has an outstanding balance of ${formatINR(r.dueAmountInPaise)}. Thank you for your business.`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Payment reminder copied to clipboard.');
    } catch {
      toast.error('Could not copy automatically. Please check clipboard permissions.');
    }
  };

  const copyGroupReminder = async (g: Extract<DueGroupEntry, { kind: 'group' }>) => {
    const slipList = g.slips.map((s) => `${s.subLabel} (${formatINR(s.row.dueAmountInPaise)})`).join(', ');
    const text = `Namaste ${g.customerName}, gentle reminder from ${settings?.shopName || 'SHREE RAM HALL MARKING'}. Your bill ${g.baseReceiptNumber} (${g.slips.length} slips: ${slipList}) has a total outstanding balance of ${formatINR(g.dueInPaise)}. Thank you for your business.`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Combined payment reminder copied.');
    } catch {
      toast.error('Could not copy automatically. Please check clipboard permissions.');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Outstanding Dues & Aging"
        subtitle="Track pending balances separately from overdue receipts (overdue only when a due date has passed)."
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card className="border-l-4 border-l-[#D97706] p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Total Outstanding</div>
          <div className="mt-1 text-2xl font-bold text-[#D97706] tabular-nums">
            {formatINR(summary?.totalOutstandingInPaise ?? 0)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Customers with Dues</div>
          <div className="mt-1 text-2xl font-bold tabular-nums">
            {summary?.customersWithDuesCount ?? 0}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Unpaid / Partial</div>
          <div className="mt-1 text-2xl font-bold tabular-nums">
            {summary?.unpaidReceiptsCount ?? 0} / {summary?.partiallyPaidReceiptsCount ?? 0}
          </div>
        </Card>
        <Card className="border-l-4 border-l-[#DC2626] p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Past Due Date</div>
          <div className="mt-1 text-2xl font-bold text-[#DC2626] tabular-nums">
            {formatINR(summary?.overdueAmountInPaise ?? 0)}
          </div>
        </Card>
      </div>

      {/* Aging Buckets */}
      <Card className="p-4">
        <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
          Due Aging Analysis
        </h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {aging.map((b) => (
            <div
              key={b.key}
              className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="text-[11px] font-medium text-slate-500">{b.label}</div>
              <div className="mt-1 text-base font-bold tabular-nums">{formatINR(b.amountInPaise)}</div>
              <div className="text-[10px] text-slate-400">{b.count} receipt{b.count === 1 ? '' : 's'}</div>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search receipt #, customer, phone..."
            className="w-full sm:w-72"
          />
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={overdueOnly}
              onChange={(e) => setOverdueOnly(e.target.checked)}
            />
            Show overdue only (past configured due date)
          </label>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {loadingDues ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading outstanding dues...</div>
        ) : rows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Wallet}
              title="No outstanding dues"
              description="All finalized receipts matching your filter are settled."
            />
          </div>
        ) : (
          <>
          {/* Mobile Dues Cards */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
            {groupedEntries.map((entry) => {
              if (entry.kind === 'single') {
                const r = entry.row;
                return (
                  <div key={entry.key} className="space-y-2.5 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100">
                          {r.receiptNumber}
                        </div>
                        <div className="truncate text-xs font-medium text-slate-700 dark:text-slate-300">
                          {r.customerName}
                          {r.customerPhone ? ` · ${r.customerPhone}` : ''}
                        </div>
                      </div>
                      <Badge variant={r.isOverdue ? 'danger' : 'warning'}>
                        {r.outstandingDays}d {r.isOverdue ? 'OVERDUE' : 'OPEN'}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-900/70">
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Billed</div>
                        <div className="font-semibold tabular-nums">{formatINR(r.grandTotalInPaise)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Paid</div>
                        <div className="font-semibold text-[#16A34A] tabular-nums">
                          {formatINR(r.paidAmountInPaise)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Due</div>
                        <div className="font-bold text-[#D97706] tabular-nums">
                          {formatINR(r.dueAmountInPaise)}
                        </div>
                      </div>
                    </div>

                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="secondary" onClick={() => void copyReminder(r)}>
                        <Copy className="h-3.5 w-3.5" /> Reminder
                      </Button>
                      {can(PERMISSIONS.PAYMENTS_RECORD) && (
                        <Button size="sm" variant="success" onClick={() => openCollectModal(r)}>
                          <IndianRupee className="h-3.5 w-3.5" /> Collect
                        </Button>
                      )}
                    </div>
                  </div>
                );
              }

              const isExpanded = Boolean(expandedGroups[entry.key]);
              return (
                <div
                  key={entry.key}
                  className={isExpanded ? 'border-l-4 border-l-[#C6A75E] bg-amber-50/40 dark:bg-[#C6A75E]/[0.06]' : ''}
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(entry.key)}
                    className="w-full space-y-2.5 p-3.5 text-left"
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
                      </div>
                      <Badge variant={entry.isOverdue ? 'danger' : 'warning'}>
                        {entry.maxOutstandingDays}d {entry.isOverdue ? 'OVERDUE' : 'OPEN'}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-900/70">
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Billed</div>
                        <div className="font-semibold tabular-nums">{formatINR(entry.billedInPaise)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Paid</div>
                        <div className="font-semibold text-[#16A34A] tabular-nums">
                          {formatINR(entry.paidInPaise)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Due</div>
                        <div className="font-bold text-[#D97706] tabular-nums">
                          {formatINR(entry.dueInPaise)}
                        </div>
                      </div>
                    </div>
                  </button>

                  <div className="flex justify-end gap-1.5 px-3.5 pb-2.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={(e) => {
                        e.stopPropagation();
                        void copyGroupReminder(entry);
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" /> Reminder
                    </Button>
                  </div>

                  {isExpanded && (
                    <div className="mx-2.5 mb-3 divide-y divide-dashed divide-[#C6A75E]/25 overflow-hidden rounded-xl border border-[#C6A75E]/35 bg-slate-100/90 px-3 dark:bg-[#070C17]">
                      {entry.slips.map(({ row: r, subLabel }) => (
                        <div key={r.id} className="space-y-2 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="inline-flex items-center rounded bg-[#C6A75E]/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#8A6D29] dark:text-[#F5D76E]">
                                Slip {subLabel.split('.').pop()}
                              </span>
                              <span className="text-xs font-bold text-[#0F172A] dark:text-[#F5D76E]">
                                {subLabel}
                              </span>
                            </div>
                            <span className="text-xs font-bold text-[#D97706] tabular-nums">
                              {formatINR(r.dueAmountInPaise)}
                            </span>
                          </div>
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="secondary" onClick={() => void copyReminder(r)}>
                              <Copy className="h-3.5 w-3.5" /> Reminder
                            </Button>
                            {can(PERMISSIONS.PAYMENTS_RECORD) && (
                              <Button size="sm" variant="success" onClick={() => openCollectModal(r)}>
                                <IndianRupee className="h-3.5 w-3.5" /> Collect
                              </Button>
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
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-900">
                <tr>
                  <th className="px-4 py-3">Receipt #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3 text-right">Billed</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Due</th>
                  <th className="px-4 py-3">Age</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {groupedEntries.map((entry) => {
                  if (entry.kind === 'single') {
                    const r = entry.row;
                    return (
                      <tr key={entry.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-semibold">{r.receiptNumber}</td>
                        <td className="px-4 py-3">
                          <div className="font-medium">{r.customerName}</div>
                          <div className="text-[10px] text-slate-400">{r.customerPhone || '—'}</div>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.grandTotalInPaise)}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#16A34A]">
                          {formatINR(r.paidAmountInPaise)}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#D97706]">
                          {formatINR(r.dueAmountInPaise)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={r.isOverdue ? 'danger' : 'warning'}>
                            {r.outstandingDays}d {r.isOverdue ? 'OVERDUE' : 'OPEN'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="ghost" onClick={() => void copyReminder(r)}>
                              <Copy className="h-3.5 w-3.5" /> Reminder
                            </Button>
                            {can(PERMISSIONS.PAYMENTS_RECORD) && (
                              <Button size="sm" variant="success" onClick={() => openCollectModal(r)}>
                                <IndianRupee className="h-3.5 w-3.5" /> Collect
                              </Button>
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
                        <td className="whitespace-nowrap px-4 py-3 font-semibold">
                          <div className="flex items-center gap-1.5">
                            <span>{entry.baseReceiptNumber}</span>
                            <span className="rounded-full bg-[#C6A75E]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#8A6D29] dark:text-[#F5D76E]">
                              {entry.slips.length} slips
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium">{entry.customerName}</div>
                          <div className="text-[10px] text-slate-400">{entry.customerPhone || '—'}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">
                          {formatINR(entry.billedInPaise)}
                        </td>
                        <td className="px-4 py-3 text-right font-medium tabular-nums text-[#16A34A]">
                          {formatINR(entry.paidInPaise)}
                        </td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums text-[#D97706]">
                          {formatINR(entry.dueInPaise)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={entry.isOverdue ? 'danger' : 'warning'}>
                            {entry.maxOutstandingDays}d {entry.isOverdue ? 'OVERDUE' : 'OPEN'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={(e) => {
                                e.stopPropagation();
                                void copyGroupReminder(entry);
                              }}
                            >
                              <Copy className="h-3.5 w-3.5" /> Reminder
                            </Button>
                            <button
                              type="button"
                              title={isExpanded ? 'Hide Slips' : 'Show Slips'}
                              aria-label={isExpanded ? 'Hide Slips' : 'Show Slips'}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleGroup(entry.key);
                              }}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#C6A75E]/40 text-[#8A6D29] transition hover:bg-[#C6A75E]/10 dark:text-[#F5D76E]"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded &&
                        entry.slips.map(({ row: r, subLabel }, slipIdx) => {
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
                              <td className="whitespace-nowrap py-2.5 pl-6 pr-4">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    aria-hidden="true"
                                    className="font-mono text-xs leading-none text-[#C6A75E]/70"
                                  >
                                    {isLastSlip ? '└' : '├'}
                                  </span>
                                  <span className="text-[11px] font-semibold text-[#8A6D29] dark:text-[#F5D76E]">
                                    {subLabel}
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-2.5">
                                <span className="inline-flex items-center rounded border border-[#C6A75E]/30 bg-[#C6A75E]/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#8A6D29] dark:text-[#F5D76E]/90">
                                  Slip {suffix}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-right text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                                {formatINR(r.grandTotalInPaise)}
                              </td>
                              <td className="px-4 py-2.5 text-right text-[11px] tabular-nums text-[#16A34A]">
                                {formatINR(r.paidAmountInPaise)}
                              </td>
                              <td className="px-4 py-2.5 text-right text-[11px] font-semibold tabular-nums text-[#D97706]">
                                {formatINR(r.dueAmountInPaise)}
                              </td>
                              <td className="px-4 py-2.5">
                                <Badge variant={r.isOverdue ? 'danger' : 'warning'}>
                                  {r.outstandingDays}d {r.isOverdue ? 'OVERDUE' : 'OPEN'}
                                </Badge>
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="flex justify-end gap-1.5">
                                  <Button size="sm" variant="ghost" onClick={() => void copyReminder(r)}>
                                    <Copy className="h-3.5 w-3.5" /> Reminder
                                  </Button>
                                  {can(PERMISSIONS.PAYMENTS_RECORD) && (
                                    <Button size="sm" variant="success" onClick={() => openCollectModal(r)}>
                                      <IndianRupee className="h-3.5 w-3.5" /> Collect
                                    </Button>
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
      </Card>

      <Modal
        open={Boolean(payRow)}
        onClose={() => {
          if (!recordingPayment) setPayRow(null);
        }}
        title={`Collect Due — ${payRow?.receiptNumber || ''}`}
        maxWidth="max-w-md"
      >
        {payRow && (
          <form onSubmit={handlePay} className="space-y-3">
            <div className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-900">
              Customer: <strong>{payRow.customerName}</strong> · Balance:{' '}
              <strong className="text-[#D97706] tabular-nums">
                {formatINR(payRow.dueAmountInPaise)}
              </strong>
            </div>
            <div>
              <Label>Amount (₹)</Label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                max={paiseToRupeesInput(payRow.dueAmountInPaise)}
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div>
              <Label>Method</Label>
              <Select value={method} onChange={(e) => setMethod(e.target.value)}>
                {(settings?.paymentMethods ?? ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'OTHER']).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Reference #</Label>
              <Input value={ref} onChange={(e) => setRef(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" disabled={recordingPayment} onClick={() => setPayRow(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="success" isLoading={recordingPayment}>
                Record Payment
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
