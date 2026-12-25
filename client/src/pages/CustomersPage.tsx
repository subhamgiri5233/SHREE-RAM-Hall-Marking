import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Download, Edit3, Plus, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import {
  formatDisplayDate,
  formatINR,
  PERMISSIONS,
  type CustomerDTO,
} from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { api } from '@/lib/api';
import {
  createIdempotencyKey,
  getApiErrorMessage,
  invalidateBusinessQueries,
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
} from '@/components/ui';

const EMPTY_CUST = {
  name: '',
  businessName: '',
  phone: '',
  alternatePhone: '',
  email: '',
  address: '',
  notes: '',
  creditLimitRupees: '0',
};

export function CustomersPage({ ledgerMode = false }: { ledgerMode?: boolean }) {
  const { can, isOwner } = useAuth();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerDTO | null>(null);
  const [form, setForm] = useState(EMPTY_CUST);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CustomerDTO | null>(null);
  const [deletingCustomer, setDeletingCustomer] = useState(false);
  const [openingBalanceRupees, setOpeningBalanceRupees] = useState('');
  const [openingReason, setOpeningReason] = useState('');
  const canDeleteHistory = isOwner || can(PERMISSIONS.RECEIPTS_VOID);

  const { data: customers = [], isLoading } = useQuery({
    queryKey: ['customers', debouncedSearch],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      (await api.get(`/customers?limit=100&search=${encodeURIComponent(debouncedSearch)}`)).data
        .data as CustomerDTO[],
  });

  const { data: ledgerData } = useQuery({
    queryKey: ['customer-ledger', selectedCustomer?.id],
    enabled: Boolean(selectedCustomer) && (isOwner || can(PERMISSIONS.CUSTOMERS_LEDGER_VIEW)),
    queryFn: async () => (await api.get(`/customers/${selectedCustomer!.id}/ledger`)).data.data,
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: form.name.trim(),
        businessName: form.businessName.trim(),
        phone: form.phone.trim(),
        alternatePhone: form.alternatePhone.trim(),
        email: form.email.trim(),
        address: form.address.trim(),
        notes: form.notes.trim(),
        creditLimitInPaise: rupeesInputToPaise(form.creditLimitRupees || '0'),
      };
      if (editing) {
        await api.patch(`/customers/${editing.id}`, payload);
        toast.success('Customer updated.');
      } else {
        await api.post('/customers', payload);
        toast.success('Customer added.');
      }
      setModalOpen(false);
      invalidateBusinessQueries(queryClient);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleDeleteCustomer = async (cascade: boolean) => {
    if (!deleteTarget) return;
    setDeletingCustomer(true);
    try {
      const qs = cascade ? '?cascade=true' : '';
      await api.delete(`/customers/${deleteTarget.id}${qs}`);
      toast.success(
        cascade
          ? `Deleted "${deleteTarget.name}" and all linked receipt history.`
          : `Removed "${deleteTarget.name}" from directory (receipt snapshots kept).`,
      );
      if (selectedCustomer?.id === deleteTarget.id) {
        setSelectedCustomer(null);
      }
      setDeleteTarget(null);
      invalidateBusinessQueries(queryClient);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setDeletingCustomer(false);
    }
  };

  const downloadStatement = async (c: CustomerDTO) => {
    try {
      const res = await api.get(`/customers/${c.id}/statement`, { responseType: 'blob' });
      triggerBlobDownload(res.data, `statement-${c.customerCode}.csv`);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const postOpeningBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer) return;
    try {
      await api.post(`/customers/${selectedCustomer.id}/opening-balance`, {
        customerId: selectedCustomer.id,
        amountInPaise: rupeesInputToPaise(openingBalanceRupees),
        reason: openingReason.trim(),
        idempotencyKey: createIdempotencyKey(),
      });
      toast.success('Opening balance posted to ledger.');
      setOpeningBalanceRupees('');
      setOpeningReason('');
      invalidateBusinessQueries(queryClient);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={ledgerMode ? 'Customer Financial Ledger' : 'Customers'}
        subtitle={
          ledgerMode
            ? 'Select a customer to view chronological debits, credits, running balance, and export statements.'
            : 'Manage customer directory, billing totals, and outstanding balances.'
        }
        actions={
          !ledgerMode &&
          can(PERMISSIONS.CUSTOMERS_CREATE) && (
            <Button
              onClick={() => {
                setEditing(null);
                setForm(EMPTY_CUST);
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> Add Customer
            </Button>
          )
        }
      />

      <Card className="p-3">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search customer name, business, phone, or code..."
          className="w-full sm:w-80"
        />
      </Card>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading customers...</div>
        ) : customers.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Users}
              title="No customers found"
              description="Add customers to track receipts, ledgers, and outstanding dues."
            />
          </div>
        ) : (
          <>
          {/* Mobile Customer Cards */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
            {customers.map((c) => (
              <div key={c.id} className="space-y-2.5 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-slate-900 dark:text-white">
                      {c.name}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      <span className="font-mono">{c.customerCode}</span>
                      {c.phone ? ` · ${c.phone}` : ''}
                    </div>
                    {c.businessName && (
                      <div className="truncate text-[11px] text-slate-400">{c.businessName}</div>
                    )}
                  </div>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {c.receiptCount ?? 0} bill{(c.receiptCount ?? 0) === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-900/70">
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Billed</div>
                    <div className="font-semibold tabular-nums">
                      {formatINR(c.totalBilledInPaise ?? 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Received</div>
                    <div className="font-semibold text-[#16A34A] tabular-nums">
                      {formatINR(c.totalReceivedInPaise ?? 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Due</div>
                    <div className="font-semibold text-[#D97706] tabular-nums">
                      {formatINR(c.outstandingDueInPaise ?? 0)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-1.5">
                  {(isOwner || can(PERMISSIONS.CUSTOMERS_LEDGER_VIEW)) && (
                    <Button size="sm" variant="secondary" onClick={() => setSelectedCustomer(c)}>
                      <BookOpen className="h-3.5 w-3.5" /> Ledger
                    </Button>
                  )}
                  {can(PERMISSIONS.CUSTOMERS_UPDATE) && (
                    <>
                      <button
                        type="button"
                        title="Edit"
                        onClick={() => {
                          setEditing(c);
                          setForm({
                            name: c.name,
                            businessName: c.businessName,
                            phone: c.phone,
                            alternatePhone: c.alternatePhone,
                            email: c.email,
                            address: c.address,
                            notes: c.notes,
                            creditLimitRupees: String((c.creditLimitInPaise ?? 0) / 100),
                          });
                          setModalOpen(true);
                        }}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        title="Delete Customer"
                        onClick={() => setDeleteTarget(c)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 text-red-600 dark:border-red-900/60 dark:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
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
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3 text-right">Receipts</th>
                  <th className="px-4 py-3 text-right">Total Billed</th>
                  <th className="px-4 py-3 text-right">Received</th>
                  <th className="px-4 py-3 text-right">Outstanding Due</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                      {c.customerCode}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-white">{c.name}</div>
                      {c.businessName && (
                        <div className="text-[10px] text-slate-400">{c.businessName}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-500">{c.phone || '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{c.receiptCount ?? 0}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatINR(c.totalBilledInPaise ?? 0)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#16A34A]">
                      {formatINR(c.totalReceivedInPaise ?? 0)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#D97706]">
                      {formatINR(c.outstandingDueInPaise ?? 0)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        {(isOwner || can(PERMISSIONS.CUSTOMERS_LEDGER_VIEW)) && (
                          <button
                            type="button"
                            title="View Ledger"
                            onClick={() => setSelectedCustomer(c)}
                            className="rounded p-1.5 text-[#0F172A] hover:bg-slate-100 dark:text-[#C6A75E]"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {can(PERMISSIONS.CUSTOMERS_UPDATE) && (
                          <>
                            <button
                              type="button"
                              title="Edit"
                              onClick={() => {
                                setEditing(c);
                                setForm({
                                  name: c.name,
                                  businessName: c.businessName,
                                  phone: c.phone,
                                  alternatePhone: c.alternatePhone,
                                  email: c.email,
                                  address: c.address,
                                  notes: c.notes,
                                  creditLimitRupees: String((c.creditLimitInPaise ?? 0) / 100),
                                });
                                setModalOpen(true);
                              }}
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete Customer"
                              onClick={() => setDeleteTarget(c)}
                              className="rounded p-1.5 text-red-500 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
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

      {/* Customer Create/Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Customer' : 'Add Customer'}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Customer Name *</Label>
              <Input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <Label>Business Name</Label>
              <Input
                value={form.businessName}
                onChange={(e) => setForm({ ...form, businessName: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Mobile Number</Label>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div>
              <Label>Alternate Phone</Label>
              <Input
                value={form.alternatePhone}
                onChange={(e) => setForm({ ...form, alternatePhone: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Email</Label>
              <Input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div>
              <Label>Credit Limit (₹)</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.creditLimitRupees}
                onChange={(e) => setForm({ ...form, creditLimitRupees: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label>Address</Label>
            <Input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editing ? 'Update' : 'Create Customer'}</Button>
          </div>
        </form>
      </Modal>

      {/* Customer Ledger Modal */}
      <Modal
        open={Boolean(selectedCustomer)}
        onClose={() => setSelectedCustomer(null)}
        title={`Ledger — ${selectedCustomer?.name || ''}`}
        description={selectedCustomer ? `${selectedCustomer.customerCode} · ${selectedCustomer.phone || 'No phone'}` : undefined}
        maxWidth="max-w-4xl"
      >
        {selectedCustomer && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-900">
              <div>
                Closing Ledger Balance:{' '}
                <span className="font-bold text-[#0F172A] tabular-nums dark:text-[#C6A75E]">
                  {formatINR(ledgerData?.closingBalanceInPaise ?? 0)}
                </span>
              </div>
              <Button size="sm" variant="secondary" onClick={() => void downloadStatement(selectedCustomer)}>
                <Download className="h-3.5 w-3.5" /> Export Statement CSV
              </Button>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-900">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Ref</th>
                    <th className="px-3 py-2">Description</th>
                    <th className="px-3 py-2 text-right">Debit</th>
                    <th className="px-3 py-2 text-right">Credit</th>
                    <th className="px-3 py-2 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(ledgerData?.entries ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-3 py-6 text-center text-slate-400">
                        No ledger transactions yet.
                      </td>
                    </tr>
                  ) : (
                    ledgerData.entries.map((entry: any) => (
                      <tr key={entry.id}>
                        <td className="whitespace-nowrap px-3 py-2">{formatDisplayDate(entry.date)}</td>
                        <td className="px-3 py-2 font-medium">{entry.transactionType.replace('_', ' ')}</td>
                        <td className="px-3 py-2 font-mono text-[11px]">{entry.referenceNumber}</td>
                        <td className="px-3 py-2">{entry.description}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {entry.debitInPaise > 0 ? formatINR(entry.debitInPaise) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-[#16A34A]">
                          {entry.creditInPaise > 0 ? formatINR(entry.creditInPaise) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">
                          {formatINR(entry.runningBalanceInPaise)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {(isOwner || can(PERMISSIONS.CUSTOMERS_OPENING_BALANCE)) && (
              <form
                onSubmit={postOpeningBalance}
                className="rounded-lg border border-dashed border-slate-300 p-3 dark:border-slate-700"
              >
                <div className="mb-2 text-xs font-semibold">
                  Owner-Authorized Opening Balance (not counted as new sales)
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder="Amount (₹)"
                    value={openingBalanceRupees}
                    onChange={(e) => setOpeningBalanceRupees(e.target.value)}
                  />
                  <Input
                    required
                    minLength={5}
                    placeholder="Authorization reason"
                    value={openingReason}
                    onChange={(e) => setOpeningReason(e.target.value)}
                  />
                  <Button type="submit" variant="gold" size="sm">
                    Post Opening Balance
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>

      {/* Delete Customer Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deletingCustomer) setDeleteTarget(null);
        }}
        title={`Delete Customer — ${deleteTarget?.name || ''}`}
        description={
          deleteTarget
            ? 'Choose whether to delete this customer together with all purchase history, or remove them from the directory only.'
            : undefined
        }
        maxWidth="max-w-lg"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-900">
              <div>
                <div className="text-[10px] uppercase text-slate-400">Receipts</div>
                <div className="mt-0.5 font-semibold tabular-nums">
                  {deleteTarget.receiptCount ?? 0}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-400">Total Billed</div>
                <div className="mt-0.5 font-semibold tabular-nums">
                  {formatINR(deleteTarget.totalBilledInPaise ?? 0)}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-400">Outstanding Due</div>
                <div className="mt-0.5 font-semibold text-[#D97706] tabular-nums">
                  {formatINR(deleteTarget.outstandingDueInPaise ?? 0)}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-500 dark:text-slate-400">
              <strong className="text-slate-700 dark:text-slate-200">{deleteTarget.customerCode}</strong>
              {deleteTarget.phone ? ` · ${deleteTarget.phone}` : ''}
              {canDeleteHistory && (
                <p className="mt-1.5">
                  <strong>Delete Customer &amp; All History</strong> removes this customer along
                  with linked receipts, sole payments, and ledger entries inside one database
                  transaction. <strong>Remove From List Only</strong> keeps old receipts as
                  historical snapshots.
                </p>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                disabled={deletingCustomer}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={deletingCustomer}
                onClick={() => void handleDeleteCustomer(false)}
              >
                Remove From List Only
              </Button>
              {canDeleteHistory && (
                <Button
                  type="button"
                  variant="danger"
                  isLoading={deletingCustomer}
                  onClick={() => void handleDeleteCustomer(true)}
                >
                  Delete Customer &amp; All History
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
