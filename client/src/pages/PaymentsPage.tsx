import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Download, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import {
  formatDisplayDateTime,
  formatINR,
  PERMISSIONS,
  type PaymentDTO,
} from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { api } from '@/lib/api';
import { createIdempotencyKey, getApiErrorMessage, triggerBlobDownload } from '@/lib/utils';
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
  Textarea,
} from '@/components/ui';

export function PaymentsPage() {
  const { can, isOwner } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [method, setMethod] = useState('');
  const [refundTarget, setRefundTarget] = useState<{ payment: PaymentDTO; mode: 'refund' | 'reverse' } | null>(null);
  const [reason, setReason] = useState('');

  const qs = new URLSearchParams({
    limit: '50',
    ...(search ? { search } : {}),
    ...(method ? { paymentMethod: method } : {}),
  }).toString();

  const { data, isLoading } = useQuery({
    queryKey: ['payments', qs],
    queryFn: async () => (await api.get(`/payments?${qs}`)).data,
  });
  const payments = (data?.data ?? []) as Array<PaymentDTO & { refundedAmountInPaise: number }>;

  const handleAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    try {
      await api.post(`/payments/${refundTarget.payment.id}/${refundTarget.mode}`, {
        reason: reason.trim(),
        idempotencyKey: createIdempotencyKey(),
      });
      toast.success(refundTarget.mode === 'refund' ? 'Payment refunded.' : 'Payment reversed.');
      setRefundTarget(null);
      setReason('');
      queryClient.invalidateQueries({ queryKey: ['payments'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      queryClient.invalidateQueries({ queryKey: ['receipts'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Payment Transactions"
        subtitle="Immutable ledger of received payments, allocations, refunds, and reversals."
      />

      <Card className="p-3">
        <div className="flex flex-wrap gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search payment #, reference..."
            className="w-full sm:w-64"
          />
          <Select value={method} onChange={(e) => setMethod(e.target.value)} className="w-44">
            <option value="">All Methods</option>
            <option value="CASH">Cash</option>
            <option value="UPI">UPI</option>
            <option value="CARD">Card</option>
            <option value="BANK_TRANSFER">Bank Transfer</option>
            <option value="OTHER">Other</option>
          </Select>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading payments...</div>
        ) : payments.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={CreditCard}
              title="No payment transactions yet"
              description="Payments recorded from billing or outstanding dues appear here."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-900">
                <tr>
                  <th className="px-4 py-3">Payment #</th>
                  <th className="px-4 py-3">Receipts</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Received At</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono font-semibold">{p.paymentNumber}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {p.allocations?.map((a) => a.receiptNumber).filter(Boolean).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-3">{p.customerName}</td>
                    <td className="px-4 py-3">{p.paymentMethod}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                      {p.transactionReference || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                      {formatDisplayDateTime(p.receivedAt)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#16A34A]">
                      {formatINR(p.amountInPaise)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={p.transactionStatus} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          title="Download Payment Receipt PDF"
                          onClick={async () => {
                            try {
                              const res = await api.get(`/payments/${p.id}/pdf`, { responseType: 'blob' });
                              triggerBlobDownload(res.data, `${p.paymentNumber}.pdf`);
                            } catch (err) {
                              toast.error(getApiErrorMessage(err));
                            }
                          }}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        {p.transactionStatus === 'SUCCESS' &&
                          (isOwner || can(PERMISSIONS.PAYMENTS_REFUND)) && (
                            <button
                              type="button"
                              title="Refund / Reverse"
                              onClick={() => setRefundTarget({ payment: p, mode: 'refund' })}
                              className="rounded p-1.5 text-red-500 hover:bg-red-50"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        title={`Refund / Reverse Payment — ${refundTarget?.payment.paymentNumber || ''}`}
        description="This creates a financial reversal entry and restores due amounts on linked receipts."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAction} className="space-y-3">
          <div>
            <Label>Action</Label>
            <Select
              value={refundTarget?.mode || 'refund'}
              onChange={(e) =>
                setRefundTarget((prev) =>
                  prev ? { ...prev, mode: e.target.value as 'refund' | 'reverse' } : null,
                )
              }
            >
              <option value="refund">Refund Payment</option>
              <option value="reverse">Reverse Payment</option>
            </Select>
          </div>
          <div>
            <Label>Reason *</Label>
            <Textarea
              required
              minLength={5}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this payment is being refunded/reversed..."
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setRefundTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger">
              Confirm
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
