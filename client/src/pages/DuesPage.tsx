import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, IndianRupee, Wallet } from 'lucide-react';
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
            {rows.map((r) => (
              <div key={r.id} className="space-y-2.5 p-3.5">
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
                    <Button
                      size="sm"
                      variant="success"
                      onClick={() => openCollectModal(r)}
                    >
                      <IndianRupee className="h-3.5 w-3.5" /> Collect
                    </Button>
                  )}
                </div>
              </div>
            ))}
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
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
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
                          <Button
                            size="sm"
                            variant="success"
                            onClick={() => openCollectModal(r)}
                          >
                            <IndianRupee className="h-3.5 w-3.5" /> Collect
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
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
