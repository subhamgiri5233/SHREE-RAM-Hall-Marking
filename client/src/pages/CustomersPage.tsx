import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Coins,
  Download,
  Edit3,
  Hourglass,
  Plus,
  Settings2,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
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
  Badge,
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

type AccountStatusKey = 'FULLY_PAID' | 'PARTIALLY_PAID' | 'PAYMENT_PENDING' | 'NO_ACTIVITY';

function getAccountStatus(customer: Pick<CustomerDTO, 'totalBilledInPaise' | 'totalReceivedInPaise' | 'outstandingDueInPaise'>): {
  key: AccountStatusKey;
  label: string;
  variant: 'success' | 'warning' | 'danger' | 'neutral';
} {
  const billed = customer.totalBilledInPaise ?? 0;
  const received = customer.totalReceivedInPaise ?? 0;
  const due = customer.outstandingDueInPaise ?? 0;

  if (billed <= 0 && received <= 0 && due <= 0) {
    return { key: 'NO_ACTIVITY', label: 'No Bills', variant: 'neutral' };
  }
  if (due <= 0) {
    return { key: 'FULLY_PAID', label: 'Fully Paid', variant: 'success' };
  }
  if (received > 0) {
    return { key: 'PARTIALLY_PAID', label: 'Partially Paid', variant: 'warning' };
  }
  return { key: 'PAYMENT_PENDING', label: 'Payment Pending', variant: 'danger' };
}

function getTransactionTypeBadge(type: string): {
  label: string;
  variant: 'navy' | 'gold' | 'success' | 'warning' | 'danger' | 'neutral';
} {
  switch (type) {
    case 'SALE':
      return { label: 'Sale', variant: 'gold' };
    case 'PAYMENT':
      return { label: 'Payment', variant: 'success' };
    case 'OPENING_BALANCE':
      return { label: 'Opening Balance', variant: 'warning' };
    case 'REFUND':
      return { label: 'Refund', variant: 'danger' };
    case 'REVERSAL':
      return { label: 'Reversal', variant: 'danger' };
    case 'CREDIT_ADJUSTMENT':
      return { label: 'Adjustment', variant: 'neutral' };
    case 'WRITE_OFF':
      return { label: 'Write-off', variant: 'neutral' };
    default:
      return {
        label: type
          .replace(/_/g, ' ')
          .toLowerCase()
          .replace(/\b\w/g, (ch) => ch.toUpperCase()),
        variant: 'neutral',
      };
  }
}

export function CustomersPage({ ledgerMode = false }: { ledgerMode?: boolean }) {
  const { can, isOwner } = useAuth();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [statusFilter, setStatusFilter] = useState<'ALL' | AccountStatusKey>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerDTO | null>(null);
  const [form, setForm] = useState(EMPTY_CUST);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerDTO | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CustomerDTO | null>(null);
  const [deletingCustomer, setDeletingCustomer] = useState(false);
  const [openingBalanceRupees, setOpeningBalanceRupees] = useState('');
  const [openingReason, setOpeningReason] = useState('');
  const [openingIdempotencyKey, setOpeningIdempotencyKey] = useState('');
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [postingOpening, setPostingOpening] = useState(false);
  const canDeleteHistory = isOwner || can(PERMISSIONS.RECEIPTS_VOID);
  const canPostOpeningBalance = isOwner || can(PERMISSIONS.CUSTOMERS_OPENING_BALANCE);

  const { data: customers = [], isLoading } = useQuery({
    queryKey: ['customers', debouncedSearch],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      (await api.get(`/customers?limit=100&search=${encodeURIComponent(debouncedSearch)}`)).data
        .data as CustomerDTO[],
  });

  const { data: ledgerData, isLoading: loadingLedger } = useQuery({
    queryKey: ['customer-ledger', selectedCustomer?.id],
    enabled: Boolean(selectedCustomer) && (isOwner || can(PERMISSIONS.CUSTOMERS_LEDGER_VIEW)),
    queryFn: async () => (await api.get(`/customers/${selectedCustomer!.id}/ledger`)).data.data,
  });

  // Page-level summary metrics computed purely from existing customer account data
  const summaryStats = useMemo(() => {
    let totalBilling = 0;
    let totalReceived = 0;
    let totalDue = 0;
    let fullyPaidCount = 0;
    let partialCount = 0;
    let pendingCount = 0;

    for (const c of customers) {
      totalBilling += c.totalBilledInPaise ?? 0;
      totalReceived += c.totalReceivedInPaise ?? 0;
      totalDue += c.outstandingDueInPaise ?? 0;
      const status = getAccountStatus(c).key;
      if (status === 'FULLY_PAID') fullyPaidCount += 1;
      else if (status === 'PARTIALLY_PAID') partialCount += 1;
      else if (status === 'PAYMENT_PENDING') pendingCount += 1;
    }

    return {
      totalBilling,
      totalReceived,
      totalDue,
      fullyPaidCount,
      partialCount,
      pendingCount,
    };
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    if (statusFilter === 'ALL') return customers;
    return customers.filter((c) => getAccountStatus(c).key === statusFilter);
  }, [customers, statusFilter]);

  // Keep selected customer summary synchronized with latest fetched list data
  const activeCustomer = useMemo(() => {
    if (!selectedCustomer) return null;
    return customers.find((c) => c.id === selectedCustomer.id) ?? selectedCustomer;
  }, [customers, selectedCustomer]);

  // Modal summary values derived strictly from existing customer & ledger entries
  const modalTotals = useMemo(() => {
    const entries = (ledgerData?.entries ?? []) as Array<{
      transactionType: string;
      debitInPaise: number;
      creditInPaise: number;
    }>;

    const totalBilled = activeCustomer?.totalBilledInPaise ?? 0;
    const totalReceived = activeCustomer?.totalReceivedInPaise ?? 0;
    const closingBalance =
      ledgerData?.closingBalanceInPaise ?? activeCustomer?.outstandingDueInPaise ?? 0;

    const hasOpeningOrAdjustment = entries.some(
      (e) => e.transactionType !== 'SALE' && e.transactionType !== 'PAYMENT',
    );
    const totalBilledOrOpening = entries.reduce((sum, e) => sum + (e.debitInPaise ?? 0), 0);
    const totalReceivedOrAdjusted = entries.reduce((sum, e) => sum + (e.creditInPaise ?? 0), 0);

    return {
      totalBilled,
      totalReceived,
      closingBalance,
      hasOpeningOrAdjustment,
      totalBilledOrOpening,
      totalReceivedOrAdjusted,
    };
  }, [activeCustomer, ledgerData]);

  const openLedgerModal = (c: CustomerDTO) => {
    setSelectedCustomer(c);
    setAdvancedOpen(false);
    setOpeningBalanceRupees('');
    setOpeningReason('');
    setOpeningIdempotencyKey(createIdempotencyKey());
  };

  const closeLedgerModal = () => {
    setSelectedCustomer(null);
    setAdvancedOpen(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCustomer) return;
    setSavingCustomer(true);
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
    } finally {
      setSavingCustomer(false);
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
        closeLedgerModal();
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
    if (!activeCustomer || postingOpening) return;
    setPostingOpening(true);
    try {
      await api.post(`/customers/${activeCustomer.id}/opening-balance`, {
        customerId: activeCustomer.id,
        amountInPaise: rupeesInputToPaise(openingBalanceRupees),
        reason: openingReason.trim(),
        idempotencyKey: openingIdempotencyKey || createIdempotencyKey(),
      });
      toast.success('Opening balance posted to ledger.');
      setOpeningBalanceRupees('');
      setOpeningReason('');
      setOpeningIdempotencyKey(createIdempotencyKey());
      invalidateBusinessQueries(queryClient);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setPostingOpening(false);
    }
  };

  const activeModalStatus = activeCustomer
    ? getAccountStatus({
        totalBilledInPaise: modalTotals.totalBilledOrOpening || modalTotals.totalBilled,
        totalReceivedInPaise: modalTotals.totalReceivedOrAdjusted || modalTotals.totalReceived,
        outstandingDueInPaise: Math.max(0, modalTotals.closingBalance),
      })
    : null;

  return (
    <div className="space-y-4">
      <PageHeader
        title={ledgerMode ? 'Customer Financial Ledger' : 'Customers'}
        subtitle={
          ledgerMode
            ? 'Track total billing, payments received, outstanding dues, and export customer statements.'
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

      {/* Summary Cards: Total Billing, Total Payment Received, Current Outstanding Due */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="relative overflow-hidden rounded-2xl border border-slate-200/90 p-4 dark:border-slate-800/90 dark:bg-[#0D131F]">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#C6A75E] via-[#F5D76E] to-transparent opacity-80" />
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total Billing
              </div>
              <div className="mt-1.5 truncate text-2xl font-bold text-[#0F172A] tabular-nums dark:text-white">
                {formatINR(summaryStats.totalBilling)}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                {customers.length} customer account{customers.length === 1 ? '' : 's'}
              </div>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#C6A75E]/15 text-[#9A7B32] dark:bg-[#F5D76E]/12 dark:text-[#F5D76E]">
              <Coins className="h-5 w-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>

        <Card className="relative overflow-hidden rounded-2xl border border-slate-200/90 p-4 dark:border-slate-800/90 dark:bg-[#0D131F]">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-emerald-500 via-emerald-300 to-transparent opacity-80" />
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total Payment Received
              </div>
              <div className="mt-1.5 truncate text-2xl font-bold text-[#16A34A] tabular-nums dark:text-emerald-400">
                {formatINR(summaryStats.totalReceived)}
              </div>
              <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {summaryStats.fullyPaidCount} fully paid
              </div>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Wallet className="h-5 w-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>

        <Card className="relative overflow-hidden rounded-2xl border border-slate-200/90 p-4 dark:border-slate-800/90 dark:bg-[#0D131F]">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-amber-500 via-amber-300 to-transparent opacity-80" />
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Current Outstanding Due
              </div>
              <div className="mt-1.5 truncate text-2xl font-bold text-[#D97706] tabular-nums dark:text-amber-400">
                {formatINR(summaryStats.totalDue)}
              </div>
              <div className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                {summaryStats.partialCount} partial · {summaryStats.pendingCount} pending
              </div>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
              <Hourglass className="h-5 w-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>
      </div>

      {/* Search & Status Filter */}
      <Card className="p-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer name, business, phone, or code..."
            className="w-full sm:w-80"
          />
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0">
            {(
              [
                { key: 'ALL', label: `All (${customers.length})` },
                { key: 'FULLY_PAID', label: `Fully Paid (${summaryStats.fullyPaidCount})` },
                { key: 'PARTIALLY_PAID', label: `Partially Paid (${summaryStats.partialCount})` },
                { key: 'PAYMENT_PENDING', label: `Pending (${summaryStats.pendingCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  statusFilter === tab.key
                    ? 'bg-[#0F172A] text-white dark:bg-[#C6A75E] dark:text-[#0F172A]'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading customers...</div>
        ) : filteredCustomers.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Users}
              title="No customers found"
              description={
                statusFilter === 'ALL'
                  ? 'Add customers to track receipts, ledgers, and outstanding dues.'
                  : 'No customers match the selected payment status filter.'
              }
            />
          </div>
        ) : (
          <>
          {/* Mobile Customer Cards */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
            {filteredCustomers.map((c) => {
              const status = getAccountStatus(c);
              return (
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
                    <Badge variant={status.variant}>{status.label}</Badge>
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

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">
                      {c.receiptCount ?? 0} receipt{(c.receiptCount ?? 0) === 1 ? '' : 's'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(isOwner || can(PERMISSIONS.CUSTOMERS_LEDGER_VIEW)) && (
                        <Button size="sm" variant="secondary" onClick={() => openLedgerModal(c)}>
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
                </div>
              );
            })}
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
                  <th className="px-4 py-3 text-right">Total Billing</th>
                  <th className="px-4 py-3 text-right">Payment Received</th>
                  <th className="px-4 py-3 text-right">Outstanding Due</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredCustomers.map((c) => {
                  const status = getAccountStatus(c);
                  return (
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
                      <td className="px-4 py-3 text-right font-medium tabular-nums">
                        {formatINR(c.totalBilledInPaise ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums text-[#16A34A] dark:text-emerald-400">
                        {formatINR(c.totalReceivedInPaise ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#D97706] dark:text-amber-400">
                        {formatINR(c.outstandingDueInPaise ?? 0)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          {(isOwner || can(PERMISSIONS.CUSTOMERS_LEDGER_VIEW)) && (
                            <button
                              type="button"
                              title="View Ledger"
                              onClick={() => openLedgerModal(c)}
                              className="rounded p-1.5 text-[#0F172A] hover:bg-slate-100 dark:text-[#C6A75E] dark:hover:bg-slate-800"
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
                                className="rounded p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Delete Customer"
                                onClick={() => setDeleteTarget(c)}
                                className="rounded p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>

      {/* Customer Create/Edit Modal (creditLimit kept intact pending approval) */}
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
            <Button type="button" variant="secondary" disabled={savingCustomer} onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={savingCustomer}>{editing ? 'Update' : 'Create Customer'}</Button>
          </div>
        </form>
      </Modal>

      {/* Redesigned Customer Financial Ledger Modal */}
      <Modal
        open={Boolean(activeCustomer)}
        onClose={closeLedgerModal}
        title={`Account Statement — ${activeCustomer?.name || ''}`}
        description={
          activeCustomer
            ? `${activeCustomer.customerCode}${activeCustomer.phone ? ` · ${activeCustomer.phone}` : ' · No phone'}`
            : undefined
        }
        maxWidth="max-w-4xl"
      >
        {activeCustomer && (
          <div className="space-y-4">
            {/* Status + Export Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {activeModalStatus && (
                  <Badge variant={activeModalStatus.variant}>{activeModalStatus.label}</Badge>
                )}
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {activeCustomer.receiptCount ?? 0} receipt
                  {(activeCustomer.receiptCount ?? 0) === 1 ? '' : 's'}
                </span>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void downloadStatement(activeCustomer)}
              >
                <Download className="h-3.5 w-3.5" /> Export Statement CSV
              </Button>
            </div>

            {/* 3 Summary Cards inside Modal */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Total Billing
                </div>
                <div className="mt-1 text-xl font-bold text-[#0F172A] tabular-nums dark:text-white">
                  {formatINR(modalTotals.totalBilled)}
                </div>
                {modalTotals.hasOpeningOrAdjustment &&
                  modalTotals.totalBilledOrOpening !== modalTotals.totalBilled && (
                    <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                      Incl. opening / adjustments: {formatINR(modalTotals.totalBilledOrOpening)}
                    </div>
                  )}
              </div>

              <div className="rounded-xl border border-emerald-500/20 bg-emerald-50/60 p-3.5 dark:border-emerald-500/20 dark:bg-emerald-950/20">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Total Payment Received
                </div>
                <div className="mt-1 text-xl font-bold text-[#16A34A] tabular-nums dark:text-emerald-400">
                  {formatINR(modalTotals.totalReceived)}
                </div>
                {modalTotals.hasOpeningOrAdjustment &&
                  modalTotals.totalReceivedOrAdjusted !== modalTotals.totalReceived && (
                    <div className="mt-0.5 text-[10px] text-emerald-700/80 tabular-nums dark:text-emerald-400/80">
                      Incl. credits / adjustments: {formatINR(modalTotals.totalReceivedOrAdjusted)}
                    </div>
                  )}
              </div>

              <div className="rounded-xl border border-amber-500/25 bg-amber-50/60 p-3.5 dark:border-amber-500/25 dark:bg-amber-950/20">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                  Current Outstanding Due
                </div>
                <div
                  className={`mt-1 text-xl font-bold tabular-nums ${
                    modalTotals.closingBalance <= 0
                      ? 'text-[#16A34A] dark:text-emerald-400'
                      : 'text-[#D97706] dark:text-amber-400'
                  }`}
                >
                  {formatINR(modalTotals.closingBalance)}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                  {modalTotals.closingBalance === 0
                    ? 'Account settled'
                    : modalTotals.closingBalance < 0
                      ? 'Advance / credit balance'
                      : 'Pending from customer'}
                </div>
              </div>
            </div>

            {/* Transaction History: Mobile Cards + Desktop Table */}
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              {loadingLedger ? (
                <div className="px-4 py-8 text-center text-xs text-slate-400">
                  Loading account statement...
                </div>
              ) : (ledgerData?.entries ?? []).length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-400">
                  No transactions recorded for this customer yet.
                </div>
              ) : (
                <>
                  {/* Mobile Statement Cards */}
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
                    {ledgerData.entries.map((entry: any) => {
                      const txBadge = getTransactionTypeBadge(entry.transactionType);
                      return (
                        <div key={entry.id} className="space-y-2 p-3.5 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant={txBadge.variant}>{txBadge.label}</Badge>
                                <span className="font-mono text-[11px] font-medium text-slate-700 dark:text-slate-200">
                                  {entry.referenceNumber}
                                </span>
                              </div>
                              <div className="mt-1 text-[11px] text-slate-500">
                                {formatDisplayDate(entry.date)}
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <div className="text-[10px] uppercase text-slate-400">
                                Outstanding Due
                              </div>
                              <div className="font-bold tabular-nums text-[#0F172A] dark:text-white">
                                {formatINR(entry.runningBalanceInPaise)}
                              </div>
                            </div>
                          </div>
                          <div className="text-slate-600 dark:text-slate-300">
                            {entry.description}
                          </div>
                          <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-900/70">
                            <div>
                              <div className="text-[10px] uppercase text-slate-400">
                                Billed Amount
                              </div>
                              <div className="font-semibold tabular-nums">
                                {entry.debitInPaise > 0 ? formatINR(entry.debitInPaise) : '—'}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-[10px] uppercase text-slate-400">
                                Received / Adjusted
                              </div>
                              <div className="font-semibold text-[#16A34A] tabular-nums dark:text-emerald-400">
                                {entry.creditInPaise > 0 ? formatINR(entry.creditInPaise) : '—'}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Statement Table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-900">
                        <tr>
                          <th className="px-3.5 py-2.5">Date</th>
                          <th className="px-3.5 py-2.5">Type</th>
                          <th className="px-3.5 py-2.5">Reference</th>
                          <th className="px-3.5 py-2.5">Description</th>
                          <th className="px-3.5 py-2.5 text-right">Billed Amount</th>
                          <th className="px-3.5 py-2.5 text-right">Received / Adjusted Amount</th>
                          <th className="px-3.5 py-2.5 text-right">Outstanding Due</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {ledgerData.entries.map((entry: any) => {
                          const txBadge = getTransactionTypeBadge(entry.transactionType);
                          return (
                            <tr
                              key={entry.id}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/35"
                            >
                              <td className="whitespace-nowrap px-3.5 py-2.5 text-slate-500 dark:text-slate-400">
                                {formatDisplayDate(entry.date)}
                              </td>
                              <td className="px-3.5 py-2.5">
                                <Badge variant={txBadge.variant}>{txBadge.label}</Badge>
                              </td>
                              <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-slate-700 dark:text-slate-200">
                                {entry.referenceNumber}
                              </td>
                              <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-300">
                                {entry.description}
                              </td>
                              <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium tabular-nums">
                                {entry.debitInPaise > 0 ? formatINR(entry.debitInPaise) : '—'}
                              </td>
                              <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium tabular-nums text-[#16A34A] dark:text-emerald-400">
                                {entry.creditInPaise > 0 ? formatINR(entry.creditInPaise) : '—'}
                              </td>
                              <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold tabular-nums text-[#0F172A] dark:text-white">
                                {formatINR(entry.runningBalanceInPaise)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            {/* Collapsible Advanced Account Settings (permission-guarded, collapsed by default) */}
            {canPostOpeningBalance && (
              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setAdvancedOpen((prev) => !prev)}
                  aria-expanded={advancedOpen}
                  className="flex w-full items-center justify-between gap-2 bg-slate-50 px-4 py-3 text-left transition hover:bg-slate-100 dark:bg-slate-900/70 dark:hover:bg-slate-800/70"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <Settings2 className="h-4 w-4 text-[#C6A75E]" />
                    <span>Advanced Account Settings</span>
                    <span className="hidden text-[11px] font-normal text-slate-500 sm:inline">
                      · Owner-authorized opening balance
                    </span>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 text-slate-400 transition-transform duration-200 ${
                      advancedOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {advancedOpen && (
                  <form
                    onSubmit={postOpeningBalance}
                    className="space-y-3 border-t border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]"
                  >
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Post an authorized opening balance carried over from previous records. This
                      updates the customer&apos;s outstanding due and is{' '}
                      <strong className="text-slate-700 dark:text-slate-200">
                        not counted as new sales
                      </strong>
                      .
                    </p>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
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
                      <Button type="submit" variant="gold" size="sm" isLoading={postingOpening} className="h-10 sm:h-9">
                        Post Opening Balance
                      </Button>
                    </div>
                  </form>
                )}
              </div>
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
                <div className="text-[10px] uppercase text-slate-400">Total Billing</div>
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
