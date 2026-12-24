import { useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useReactToPrint } from 'react-to-print';
import {
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FilePlus2,
  IndianRupee,
  Printer,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  formatDisplayDateTime,
  formatINR,
  PERMISSIONS,
  type PaperWidth,
  type ReceiptDTO,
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
  EmptyState,
  Input,
  Label,
  Modal,
  PageHeader,
  Select,
  StatusBadge,
} from '@/components/ui';
import { ReceiptTemplate } from '@/components/receipts/ReceiptTemplate';

export function ReceiptsPage({ draftsOnly = false }: { draftsOnly?: boolean }) {
  const { settings, can, isOwner } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const printRef = useRef<HTMLDivElement>(null);

  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [paymentStatus, setPaymentStatus] = useState(searchParams.get('paymentStatus') ?? '');
  const [receiptStatus, setReceiptStatus] = useState(
    draftsOnly ? 'DRAFT' : searchParams.get('receiptStatus') ?? '',
  );
  const [page, setPage] = useState(1);

  const [activeReceipt, setActiveReceipt] = useState<ReceiptDTO | null>(null);
  const [printDuplicate, setPrintDuplicate] = useState(false);
  const [paperWidth, setPaperWidth] = useState<PaperWidth>(settings?.paperWidth ?? '80mm');

  const [payModalReceipt, setPayModalReceipt] = useState<ReceiptDTO | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('CASH');
  const [payRef, setPayRef] = useState('');

  const [deleteModalReceipt, setDeleteModalReceipt] = useState<ReceiptDTO | null>(null);
  const [deleting, setDeleting] = useState(false);

  const qs = new URLSearchParams({
    page: String(page),
    limit: '20',
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(paymentStatus ? { paymentStatus } : {}),
    ...(draftsOnly ? { receiptStatus: 'DRAFT' } : receiptStatus ? { receiptStatus } : {}),
  }).toString();

  const { data, isLoading } = useQuery({
    queryKey: ['receipts', qs],
    queryFn: async () => (await api.get(`/receipts?${qs}`)).data,
  });

  const receipts = (data?.data ?? []) as ReceiptDTO[];
  const meta = data?.meta;

  const printPageStyle =
    paperWidth === 'A4'
      ? '@page { size: A4 portrait; margin: 10mm; } body { margin: 0; background: #fff; }'
      : `@page { size: ${paperWidth} auto; margin: 0mm; } html, body { width: 100% !important; margin: 0 !important; padding: 0 !important; background: #fff !important; display: flex !important; justify-content: center !important; }`;

  const triggerPrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: activeReceipt?.receiptNumber || 'Receipt',
    pageStyle: printPageStyle,
  });

  const openAndPrint = async (r: ReceiptDTO) => {
    setActiveReceipt(r);
    setPrintDuplicate(false);
    if (r.receiptStatus === 'FINALIZED') {
      try {
        await api.post(`/receipts/${r.id}/reprint`);
      } catch {
        // Non-blocking audit counter increment
      }
    }
    setTimeout(() => triggerPrint(), 120);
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
      queryClient.invalidateQueries({ queryKey: ['receipts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalReceipt) return;
    try {
      await api.post(`/receipts/${payModalReceipt.id}/payments`, {
        amountInPaise: rupeesInputToPaise(payAmount),
        paymentMethod: payMethod,
        transactionReference: payRef.trim(),
        idempotencyKey: createIdempotencyKey(),
      });
      toast.success('Payment recorded successfully.');
      setPayModalReceipt(null);
      setPayRef('');
      queryClient.invalidateQueries({ queryKey: ['receipts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleDelete = async () => {
    if (!deleteModalReceipt) return;
    setDeleting(true);
    try {
      await api.delete(`/receipts/${deleteModalReceipt.id}`);
      toast.success(`Receipt ${deleteModalReceipt.receiptNumber || 'DRAFT'} deleted.`);
      setDeleteModalReceipt(null);
      queryClient.invalidateQueries({ queryKey: ['receipts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-sales-trend'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-category-sales'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-payment-overview'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-outstanding'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-recent'] });
      queryClient.invalidateQueries({ queryKey: ['payments'] });
      queryClient.invalidateQueries({ queryKey: ['dues-summary'] });
      queryClient.invalidateQueries({ queryKey: ['dues-list'] });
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
        <div className="flex flex-wrap gap-2">
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search receipt #, customer name, phone..."
            className="w-full sm:w-72"
          />
          {!draftsOnly && (
            <Select
              value={receiptStatus}
              onChange={(e) => {
                setReceiptStatus(e.target.value);
                setPage(1);
              }}
              className="w-40"
            >
              <option value="">All Lifecycle</option>
              <option value="FINALIZED">Finalized</option>
              <option value="DRAFT">Draft</option>
              <option value="VOID">Void</option>
            </Select>
          )}
          <Select
            value={paymentStatus}
            onChange={(e) => {
              setPaymentStatus(e.target.value);
              setPage(1);
            }}
            className="w-44"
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
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-900">
                <tr>
                  <th className="px-4 py-3">Receipt #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-4 py-3">Salesperson</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Received</th>
                  <th className="px-4 py-3 text-right">Due</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {receipts.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-[#0F172A] dark:text-slate-100">
                      {r.receiptNumber || <span className="italic text-slate-400">DRAFT</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{r.customerSnapshot.name}</div>
                      {r.customerSnapshot.phone && (
                        <div className="text-[10px] text-slate-400">{r.customerSnapshot.phone}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                      {formatDisplayDateTime(r.finalizedAt || r.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {r.salespersonSnapshot.name}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {formatINR(r.grandTotalInPaise)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#16A34A]">
                      {formatINR(r.paidAmountInPaise)}
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-[#D97706]">
                      {formatINR(r.dueAmountInPaise)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.paymentStatus} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.receiptStatus} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          title="View Details"
                          onClick={() => {
                            setActiveReceipt(r);
                            setPrintDuplicate(false);
                          }}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        {r.receiptStatus === 'DRAFT' && (
                          <button
                            type="button"
                            title="Finalize Draft"
                            onClick={() => void handleFinalizeDraft(r)}
                            className="rounded p-1.5 text-green-600 hover:bg-green-50"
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
                              className="rounded p-1.5 text-slate-600 hover:bg-slate-100"
                            >
                              <Printer className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Download PDF"
                              onClick={() => void handleDownloadPdf(r)}
                              className="rounded p-1.5 text-slate-600 hover:bg-slate-100"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            {r.dueAmountInPaise > 0 && can(PERMISSIONS.PAYMENTS_RECORD) && (
                              <button
                                type="button"
                                title="Record Payment"
                                onClick={() => {
                                  setPayModalReceipt(r);
                                  setPayAmount(paiseToRupeesInput(r.dueAmountInPaise));
                                  setPayMethod(settings?.paymentMethods?.[0] || 'CASH');
                                }}
                                className="rounded p-1.5 text-[#16A34A] hover:bg-green-50"
                              >
                                <IndianRupee className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          title="Duplicate as Draft"
                          onClick={() => navigate('/receipts/new', { state: { duplicateFrom: r } })}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        {(isOwner || can(PERMISSIONS.RECEIPTS_VOID)) && (
                          <button
                            type="button"
                            title="Delete Receipt"
                            onClick={() => setDeleteModalReceipt(r)}
                            className="rounded p-1.5 text-red-500 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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
            <ReceiptTemplate
              ref={printRef}
              receipt={activeReceipt}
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
        onClose={() => setPayModalReceipt(null)}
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
              <Button type="button" variant="secondary" onClick={() => setPayModalReceipt(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="success">
                Save Payment
              </Button>
            </div>
          </form>
        )}
      </Modal>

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
