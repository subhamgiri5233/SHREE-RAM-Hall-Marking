import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Coins,
  CreditCard,
  Download,
  FileText,
  Printer,
  Search,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  type DashboardPeriodPreset,
  formatDisplayDateTime,
  formatINR,
  PERMISSIONS,
} from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { api } from '@/lib/api';
import { getApiErrorMessage, triggerBlobDownload } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
} from '@/components/ui';

const REPORT_TABS = [
  { key: 'sales', label: 'Sales', icon: Coins },
  { key: 'collections', label: 'Collections', icon: Wallet },
  { key: 'services', label: 'Items', icon: Wrench },
  { key: 'customers', label: 'Customers', icon: Users },
  { key: 'employees', label: 'Employees', icon: FileText },
  { key: 'dues', label: 'Pending Dues', icon: AlertCircle },
] as const;

type ReportKey = (typeof REPORT_TABS)[number]['key'];

const BAR_COLORS = ['#E5C365', '#34D399', '#60A5FA', '#F59E0B', '#A78BFA', '#94A3B8'];

function formatCompactINR(rupees: number): string {
  if (!Number.isFinite(rupees) || rupees === 0) return '₹0';
  if (Math.abs(rupees) >= 10000000) return `₹${(rupees / 10000000).toFixed(1)}Cr`;
  if (Math.abs(rupees) >= 100000) return `₹${(rupees / 100000).toFixed(1)}L`;
  if (Math.abs(rupees) >= 1000) return `₹${(rupees / 1000).toFixed(1)}K`;
  return `₹${Math.round(rupees)}`;
}

export function ReportsPage() {
  const { settings, can, isOwner } = useAuth();
  const navigate = useNavigate();

  const [tab, setTab] = useState<ReportKey>('sales');
  const [period, setPeriod] = useState<DashboardPeriodPreset>('THIS_MONTH');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'default' | 'amountDesc' | 'amountAsc'>('default');

  const queryParams = new URLSearchParams({ period });
  if (period === 'CUSTOM') {
    if (startDate) queryParams.set('startDate', startDate);
    if (endDate) queryParams.set('endDate', endDate);
  }
  const qs = queryParams.toString();

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['report', tab, qs],
    placeholderData: keepPreviousData,
    queryFn: async () => (await api.get(`/reports/${tab}?${qs}`)).data.data,
  });

  const exportCsv = async () => {
    try {
      const exportType = tab === 'collections' || tab === 'dues' ? tab : 'sales';
      const res = await api.get(`/reports/export?type=${exportType}&${qs}`, {
        responseType: 'blob',
      });
      triggerBlobDownload(res.data, `srhm-${exportType}-${period.toLowerCase()}.csv`);
      toast.success('CSV report downloaded.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const rawRows = (data?.rows ?? []) as any[];

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = q
      ? rawRows.filter((r) => {
          const hay = [
            r.receiptNumber,
            r.paymentNumber,
            r.customerName,
            r.employeeName,
            r.salespersonName,
            r.serviceName,
            r.serviceCode,
            r.paymentMethod,
            r.status,
            r.paymentStatus,
            r.transactionReference,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return hay.includes(q);
        })
      : [...rawRows];

    const getPrimaryAmount = (r: any) =>
      tab === 'sales'
        ? r.grandTotalInPaise ?? 0
        : tab === 'collections'
          ? r.amountInPaise ?? 0
          : tab === 'dues'
            ? r.dueAmountInPaise ?? 0
            : r.salesInPaise ?? 0;

    if (sortBy === 'amountDesc') {
      list.sort((a, b) => getPrimaryAmount(b) - getPrimaryAmount(a));
    } else if (sortBy === 'amountAsc') {
      list.sort((a, b) => getPrimaryAmount(a) - getPrimaryAmount(b));
    }
    return list;
  }, [rawRows, search, sortBy, tab]);

  // Unified KPI stats computed accurately for EVERY tab
  const kpis = useMemo(() => {
    if (tab === 'sales') {
      const totalBilled = filteredRows.reduce((s, r) => s + (r.grandTotalInPaise ?? 0), 0);
      const totalPaid = filteredRows.reduce((s, r) => s + (r.paidAmountInPaise ?? 0), 0);
      const totalDue = filteredRows.reduce((s, r) => s + (r.dueAmountInPaise ?? 0), 0);
      const pct = totalBilled > 0 ? Math.round((totalPaid / totalBilled) * 100) : 0;
      return [
        { label: 'Billed Sales', value: formatINR(totalBilled), sub: `${filteredRows.length} finalized bills`, tone: 'gold', icon: Coins },
        { label: 'Collected', value: formatINR(totalPaid), sub: `${pct}% collection rate`, tone: 'green', icon: CheckCircle2 },
        { label: 'Pending Due', value: formatINR(totalDue), sub: 'Against selected bills', tone: 'amber', icon: AlertCircle },
        { label: 'Avg. Bill Value', value: formatINR(filteredRows.length ? Math.round(totalBilled / filteredRows.length) : 0), sub: 'Per finalized receipt', tone: 'neutral', icon: FileText },
      ];
    }
    if (tab === 'collections') {
      const net = filteredRows
        .filter((r) => r.status === 'SUCCESS')
        .reduce((s, r) => s + ((r.amountInPaise ?? 0) - (r.refundedAmountInPaise ?? 0)), 0);
      const refunded = filteredRows.reduce((s, r) => s + (r.refundedAmountInPaise ?? 0), 0);
      const methods = new Set(filteredRows.map((r) => r.paymentMethod)).size;
      const avg = filteredRows.length ? Math.round(net / filteredRows.length) : 0;
      return [
        { label: 'Net Collected', value: formatINR(net), sub: `${filteredRows.length} transactions`, tone: 'green', icon: Wallet },
        { label: 'Refunded / Reversed', value: formatINR(refunded), sub: 'Total reversals', tone: 'red', icon: AlertCircle },
        { label: 'Payment Modes', value: String(methods), sub: 'Active methods used', tone: 'gold', icon: CreditCard },
        { label: 'Avg. Receipt', value: formatINR(avg), sub: 'Per transaction', tone: 'neutral', icon: FileText },
      ];
    }
    if (tab === 'services') {
      const totalSales = filteredRows.reduce((s, r) => s + (r.salesInPaise ?? 0), 0);
      const totalLines = filteredRows.reduce((s, r) => s + (r.lineItemsCount ?? 0), 0);
      const top = [...filteredRows].sort((a, b) => (b.salesInPaise ?? 0) - (a.salesInPaise ?? 0))[0];
      return [
        { label: 'Item Revenue', value: formatINR(totalSales), sub: `${filteredRows.length} active items`, tone: 'gold', icon: Coins },
        { label: 'Total Line Entries', value: String(totalLines), sub: 'Across finalized bills', tone: 'neutral', icon: Wrench },
        { label: 'Top Item', value: top ? top.serviceCode || top.serviceName : '—', sub: top ? formatINR(top.salesInPaise ?? 0) : 'No sales yet', tone: 'green', icon: CheckCircle2 },
        { label: 'Avg. Per Item', value: formatINR(filteredRows.length ? Math.round(totalSales / filteredRows.length) : 0), sub: 'Revenue per item type', tone: 'neutral', icon: BarChart3 },
      ];
    }
    if (tab === 'customers' || tab === 'employees') {
      const totalSales = filteredRows.reduce((s, r) => s + (r.salesInPaise ?? 0), 0);
      const totalCollected = filteredRows.reduce((s, r) => s + (r.collectedInPaise ?? 0), 0);
      const totalDue = filteredRows.reduce((s, r) => s + (r.dueInPaise ?? 0), 0);
      const totalBills = filteredRows.reduce((s, r) => s + (r.receiptCount ?? 0), 0);
      return [
        { label: tab === 'customers' ? 'Active Customers' : 'Staff Billing', value: String(filteredRows.length), sub: `${totalBills} total receipts`, tone: 'neutral', icon: Users },
        { label: 'Total Billed', value: formatINR(totalSales), sub: 'Selected period sales', tone: 'gold', icon: Coins },
        { label: 'Collected', value: formatINR(totalCollected), sub: totalSales > 0 ? `${Math.round((totalCollected / totalSales) * 100)}% settled` : '0% settled', tone: 'green', icon: CheckCircle2 },
        { label: 'Outstanding Due', value: formatINR(totalDue), sub: 'Pending recovery', tone: 'amber', icon: AlertCircle },
      ];
    }
    // dues
    const totalDue = filteredRows.reduce((s, r) => s + (r.dueAmountInPaise ?? 0), 0);
    const totalBilled = filteredRows.reduce((s, r) => s + (r.grandTotalInPaise ?? 0), 0);
    const maxDays = filteredRows.reduce((m, r) => Math.max(m, r.outstandingDays ?? 0), 0);
    const overdue = filteredRows.filter((r) => (r.outstandingDays ?? 0) > 30).length;
    return [
      { label: 'Total Pending Due', value: formatINR(totalDue), sub: `${filteredRows.length} open receipts`, tone: 'amber', icon: AlertCircle },
      { label: 'Original Billed', value: formatINR(totalBilled), sub: 'Total value of open bills', tone: 'gold', icon: Coins },
      { label: 'Oldest Pending', value: `${maxDays}d`, sub: 'Days since billing', tone: maxDays > 30 ? 'red' : 'neutral', icon: FileText },
      { label: 'Aged 30+ Days', value: String(overdue), sub: 'Needs follow-up', tone: overdue > 0 ? 'red' : 'green', icon: CheckCircle2 },
    ];
  }, [filteredRows, tab]);

  // Interactive chart series per tab
  const chartConfig = useMemo(() => {
    if (tab === 'collections') {
      const map = new Map<string, number>();
      for (const r of filteredRows) {
        if (r.status !== 'SUCCESS') continue;
        const net = (r.amountInPaise ?? 0) - (r.refundedAmountInPaise ?? 0);
        map.set(r.paymentMethod, (map.get(r.paymentMethod) ?? 0) + net);
      }
      return {
        title: 'Collection by Payment Method',
        subtitle: 'Net received amount (INR)',
        dual: false,
        rows: [...map.entries()].map(([name, val]) => ({
          name: name.replace('_', ' '),
          value: Number((val / 100).toFixed(2)),
        })),
      };
    }
    if (tab === 'services') {
      return {
        title: 'Revenue by Item',
        subtitle: 'Top billable items (INR)',
        dual: false,
        rows: filteredRows.slice(0, 8).map((r) => ({
          name: r.serviceCode || r.serviceName,
          value: Number(((r.salesInPaise ?? 0) / 100).toFixed(2)),
        })),
      };
    }
    if (tab === 'customers' || tab === 'employees') {
      return {
        title: tab === 'customers' ? 'Top Customers — Billed vs Collected' : 'Staff Billing — Billed vs Collected',
        subtitle: 'Comparison of revenue and receipts (INR)',
        dual: true,
        rows: filteredRows.slice(0, 8).map((r) => ({
          name: String(r.customerName || r.employeeName || 'Walk-in').slice(0, 14),
          billed: Number(((r.salesInPaise ?? 0) / 100).toFixed(2)),
          collected: Number(((r.collectedInPaise ?? 0) / 100).toFixed(2)),
        })),
      };
    }
    if (tab === 'dues') {
      return {
        title: 'Largest Open Balances',
        subtitle: 'Outstanding dues by receipt (INR)',
        dual: false,
        rows: filteredRows
          .slice()
          .sort((a, b) => (b.dueAmountInPaise ?? 0) - (a.dueAmountInPaise ?? 0))
          .slice(0, 8)
          .map((r) => ({
            name: r.receiptNumber || r.customerName,
            value: Number(((r.dueAmountInPaise ?? 0) / 100).toFixed(2)),
          })),
      };
    }
    // sales tab: Paid vs Due breakdown of receipts
    return {
      title: 'Sales Breakdown — Collected vs Due',
      subtitle: 'Recent finalized receipts (INR)',
      dual: true,
      rows: filteredRows.slice(0, 8).map((r) => ({
        name: r.receiptNumber?.replace(/^REC\d+-/, '#') || r.customerName,
        billed: Number(((r.grandTotalInPaise ?? 0) / 100).toFixed(2)),
        collected: Number(((r.paidAmountInPaise ?? 0) / 100).toFixed(2)),
      })),
    };
  }, [filteredRows, tab]);

  const toneBorder = (tone: string) =>
    tone === 'gold'
      ? 'from-[#C6A75E] via-[#F5D76E]'
      : tone === 'green'
        ? 'from-emerald-500 via-emerald-300'
        : tone === 'amber'
          ? 'from-amber-500 via-amber-300'
          : tone === 'red'
            ? 'from-red-500 via-red-300'
            : 'from-slate-400 via-slate-300';

  const toneText = (tone: string) =>
    tone === 'green'
      ? 'text-emerald-600 dark:text-emerald-400'
      : tone === 'amber'
        ? 'text-amber-600 dark:text-amber-400'
        : tone === 'red'
          ? 'text-red-600 dark:text-red-400'
          : 'text-[#0F172A] dark:text-white';

  const activeTabMeta = REPORT_TABS.find((t) => t.key === tab)!;

  return (
    <div className="space-y-4">
      {/* Dedicated print-only header */}
      <div className="hidden border-b border-slate-300 pb-3 print:block">
        <h1 className="text-lg font-bold text-black">
          {settings?.shopName || 'SREE RAM ASSAY AND HALLMARKING CENTRE'}
        </h1>
        <p className="text-xs text-slate-600">
          {activeTabMeta.label} Report · Period: {data?.label || period} · Printed{' '}
          {formatDisplayDateTime(new Date().toISOString())}
        </p>
      </div>

      <div className="no-print">
        <PageHeader
          title="Reports & Analytics"
          subtitle="Billed revenue, collections, item performance, and pending balances. Sales represent revenue, not profit."
          actions={
            <>
              <Select
                value={period}
                onChange={(e) => setPeriod(e.target.value as DashboardPeriodPreset)}
                className="w-40"
              >
                <option value="TODAY">Today</option>
                <option value="YESTERDAY">Yesterday</option>
                <option value="THIS_WEEK">This Week</option>
                <option value="THIS_MONTH">This Month</option>
                <option value="LAST_MONTH">Last Month</option>
                <option value="THIS_FY">This Financial Year</option>
                <option value="ALL_TIME">All Time</option>
                <option value="CUSTOM">Custom Range</option>
              </Select>
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print
              </Button>
              {(isOwner || can(PERMISSIONS.REPORTS_EXPORT)) && (
                <Button variant="gold" onClick={() => void exportCsv()}>
                  <Download className="h-4 w-4" /> Export CSV
                </Button>
              )}
            </>
          }
        />
      </div>

      {/* Custom Date Range */}
      {period === 'CUSTOM' && (
        <Card className="no-print flex flex-wrap items-center gap-2 p-3">
          <span className="text-xs font-medium text-slate-500">Custom Range:</span>
          <Input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-36"
          />
          <span className="text-xs text-slate-400">to</span>
          <Input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-36"
          />
        </Card>
      )}

      {/* Segmented Report Tabs */}
      <div className="no-print no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto rounded-2xl border border-slate-200/90 bg-white p-1.5 dark:border-slate-800/90 dark:bg-[#0D131F] sm:flex-wrap">
        {REPORT_TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setTab(t.key);
                setSearch('');
                setSortBy('default');
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-[#0F172A] text-white shadow-sm dark:bg-[#F5D76E] dark:text-[#0F172A]'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Unified 4-Card KPI Summary Strip for EVERY Report Tab */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <Card
              key={k.label}
              className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F]"
            >
              <div
                className={`absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${toneBorder(k.tone)} to-transparent opacity-80`}
              />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {k.label}
                  </div>
                  {isLoading ? (
                    <Skeleton className="mt-2 h-7 w-24" />
                  ) : (
                    <div
                      className={`mt-1 truncate text-xl font-bold tracking-tight tabular-nums sm:text-2xl ${toneText(k.tone)}`}
                    >
                      {k.value}
                    </div>
                  )}
                </div>
                <Icon className="h-4 w-4 shrink-0 text-slate-400" />
              </div>
              <div className="mt-2 truncate text-[11px] text-slate-500 dark:text-slate-400">
                {k.sub}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Interactive Report Chart */}
      {!isLoading && chartConfig.rows.length > 0 && (
        <Card className="rounded-2xl border border-slate-200/90 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F] sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                {chartConfig.title}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {chartConfig.subtitle}
              </p>
            </div>
            {chartConfig.dual && (
              <div className="flex items-center gap-4 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-[#E5C365]" />
                  Billed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-[#34D399]" />
                  Collected
                </span>
              </div>
            )}
          </div>
          <div className="h-[230px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartConfig.rows}
                barGap={6}
                margin={{ top: 8, right: 12, left: -4, bottom: 2 }}
              >
                <CartesianGrid
                  vertical={false}
                  stroke="#334155"
                  strokeOpacity={0.22}
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="name"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={formatCompactINR}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  width={52}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                  wrapperStyle={{ zIndex: 30, outline: 'none' }}
                  contentStyle={{
                    backgroundColor: '#0B121E',
                    border: '1px solid #334155',
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: '#F8FAFC',
                    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.45)',
                  }}
                  itemStyle={{ color: '#F8FAFC', fontWeight: 600 }}
                  labelStyle={{ color: '#CBD5E1', marginBottom: '2px' }}
                  formatter={(val: number, name: string) => [
                    `₹${val.toLocaleString('en-IN')}`,
                    name === 'billed'
                      ? 'Billed'
                      : name === 'collected'
                        ? 'Collected'
                        : 'Amount',
                  ]}
                />
                {chartConfig.dual ? (
                  <>
                    <Bar dataKey="billed" fill="#E5C365" radius={[4, 4, 0, 0]} maxBarSize={38} />
                    <Bar dataKey="collected" fill="#34D399" radius={[4, 4, 0, 0]} maxBarSize={38} />
                  </>
                ) : (
                  <Bar dataKey="value" radius={[5, 5, 0, 0]} maxBarSize={44}>
                    {chartConfig.rows.map((entry, idx) => (
                      <Cell key={entry.name} fill={BAR_COLORS[idx % BAR_COLORS.length]} />
                    ))}
                  </Bar>
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      {/* Search + Sort Toolbar */}
      <Card className="no-print flex flex-col gap-2 rounded-2xl border border-slate-200/90 bg-white p-3 dark:border-slate-800/90 dark:bg-[#0D131F] sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${activeTabMeta.label.toLowerCase()} records...`}
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-2">
          <Select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="w-full sm:w-44"
          >
            <option value="default">Default Order</option>
            <option value="amountDesc">Amount: High → Low</option>
            <option value="amountAsc">Amount: Low → High</option>
          </Select>
          <span className="shrink-0 text-xs text-slate-500 tabular-nums">
            {isFetching ? 'Updating…' : `${filteredRows.length} rows`}
          </span>
        </div>
      </Card>

      {/* Report Data Card: Mobile Cards + Desktop Table */}
      <Card className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white dark:border-slate-800/90 dark:bg-[#0D131F]">
        {isLoading ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={BarChart3}
              title="No matching records"
              description="Try changing the date range, report tab, or search filter."
            />
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
              {filteredRows.map((r, i) => (
                <div key={r.id ?? r._id ?? i} className="space-y-2 p-3.5 text-xs">
                  {tab === 'sales' && (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-[#0F172A] dark:text-white">
                            {r.receiptNumber}
                          </div>
                          <div className="truncate text-slate-600 dark:text-slate-300">
                            {r.customerName}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {formatDisplayDateTime(r.date)}
                          </div>
                        </div>
                        <StatusBadge status={r.paymentStatus} />
                      </div>
                      <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-1.5 dark:bg-slate-900/60">
                        <div><div className="text-[9px] uppercase text-slate-400">Total</div><div className="font-bold tabular-nums">{formatINR(r.grandTotalInPaise)}</div></div>
                        <div><div className="text-[9px] uppercase text-slate-400">Paid</div><div className="font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">{formatINR(r.paidAmountInPaise)}</div></div>
                        <div><div className="text-[9px] uppercase text-slate-400">Due</div><div className="font-semibold text-amber-600 tabular-nums dark:text-amber-400">{formatINR(r.dueAmountInPaise)}</div></div>
                      </div>
                    </>
                  )}
                  {tab === 'collections' && (
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-[#0F172A] dark:text-white">{r.paymentNumber}</div>
                        <div className="truncate text-slate-600 dark:text-slate-300">{r.customerName} · {r.paymentMethod}</div>
                        <div className="text-[10px] text-slate-400">{formatDisplayDateTime(r.date)}</div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className="text-sm font-bold text-emerald-600 tabular-nums dark:text-emerald-400">{formatINR(r.amountInPaise)}</span>
                        <StatusBadge status={r.status} />
                      </div>
                    </div>
                  )}
                  {tab === 'services' && (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0F172A] dark:text-white">{r.serviceName}</div>
                        <div className="text-[11px] text-slate-400"><span className="font-mono">{r.serviceCode}</span> · {r.lineItemsCount} line{r.lineItemsCount === 1 ? '' : 's'}</div>
                      </div>
                      <span className="shrink-0 text-sm font-bold tabular-nums">{formatINR(r.salesInPaise)}</span>
                    </div>
                  )}
                  {(tab === 'customers' || tab === 'employees') && (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#0F172A] dark:text-white">{r.customerName || r.employeeName}</span>
                        <Badge variant="neutral">{r.receiptCount} bills</Badge>
                      </div>
                      <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-1.5 dark:bg-slate-900/60">
                        <div><div className="text-[9px] uppercase text-slate-400">Sales</div><div className="font-bold tabular-nums">{formatINR(r.salesInPaise)}</div></div>
                        <div><div className="text-[9px] uppercase text-slate-400">Paid</div><div className="font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">{formatINR(r.collectedInPaise)}</div></div>
                        <div><div className="text-[9px] uppercase text-slate-400">Due</div><div className="font-semibold text-amber-600 tabular-nums dark:text-amber-400">{formatINR(r.dueInPaise)}</div></div>
                      </div>
                    </>
                  )}
                  {tab === 'dues' && (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-[#0F172A] dark:text-white">{r.receiptNumber}</div>
                        <div className="truncate text-slate-600 dark:text-slate-300">{r.customerName}</div>
                        <div className="text-[10px] text-slate-400">Billed {formatINR(r.grandTotalInPaise)} · {r.outstandingDays}d open</div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-sm font-bold text-amber-600 tabular-nums dark:text-amber-400">{formatINR(r.dueAmountInPaise)}</div>
                        <Badge variant={r.outstandingDays > 30 ? 'danger' : 'warning'}>{r.outstandingDays}d</Badge>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                  <tr>
                    {tab === 'sales' && (
                      <>
                        <th className="px-5 py-3">Receipt #</th>
                        <th className="px-4 py-3">Date &amp; Time</th>
                        <th className="px-4 py-3">Customer</th>
                        <th className="px-4 py-3">Salesperson</th>
                        <th className="px-4 py-3 text-right">Total</th>
                        <th className="px-4 py-3 text-right">Paid</th>
                        <th className="px-4 py-3 text-right">Due</th>
                        <th className="px-5 py-3 text-right">Status</th>
                      </>
                    )}
                    {tab === 'collections' && (
                      <>
                        <th className="px-5 py-3">Payment #</th>
                        <th className="px-4 py-3">Date &amp; Time</th>
                        <th className="px-4 py-3">Customer</th>
                        <th className="px-4 py-3">Method</th>
                        <th className="px-4 py-3">Reference</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                        <th className="px-5 py-3 text-right">Status</th>
                      </>
                    )}
                    {tab === 'services' && (
                      <>
                        <th className="px-5 py-3">Code</th>
                        <th className="px-4 py-3">Item Name</th>
                        <th className="px-4 py-3">Unit</th>
                        <th className="px-4 py-3 text-right">Line Entries</th>
                        <th className="px-5 py-3 text-right">Revenue</th>
                      </>
                    )}
                    {(tab === 'customers' || tab === 'employees') && (
                      <>
                        <th className="px-5 py-3">Name</th>
                        <th className="px-4 py-3 text-right">Receipts</th>
                        <th className="px-4 py-3 text-right">Total Sales</th>
                        <th className="px-4 py-3 text-right">Collected</th>
                        <th className="px-5 py-3 text-right">Due</th>
                      </>
                    )}
                    {tab === 'dues' && (
                      <>
                        <th className="px-5 py-3">Receipt #</th>
                        <th className="px-4 py-3">Customer</th>
                        <th className="px-4 py-3 text-right">Billed</th>
                        <th className="px-4 py-3 text-right">Due Amount</th>
                        <th className="px-5 py-3 text-right">Age</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredRows.map((r, i) => (
                    <tr
                      key={r.id ?? r._id ?? i}
                      onClick={() => {
                        if ((tab === 'sales' || tab === 'dues') && r.receiptNumber) {
                          navigate(`/receipts?search=${encodeURIComponent(r.receiptNumber)}`);
                        }
                      }}
                      className={`transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                        tab === 'sales' || tab === 'dues' ? 'cursor-pointer' : ''
                      }`}
                    >
                      {tab === 'sales' && (
                        <>
                          <td className="px-5 py-3 font-mono font-semibold text-[#0F172A] dark:text-slate-100">{r.receiptNumber}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-500">{formatDisplayDateTime(r.date)}</td>
                          <td className="px-4 py-3 font-medium">{r.customerName}</td>
                          <td className="px-4 py-3 text-slate-500">{r.salespersonName}</td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(r.grandTotalInPaise)}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-emerald-600 dark:text-emerald-400">{formatINR(r.paidAmountInPaise)}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-amber-600 dark:text-amber-400">{r.dueAmountInPaise > 0 ? formatINR(r.dueAmountInPaise) : '—'}</td>
                          <td className="px-5 py-3 text-right"><StatusBadge status={r.paymentStatus} /></td>
                        </>
                      )}
                      {tab === 'collections' && (
                        <>
                          <td className="px-5 py-3 font-mono font-semibold">{r.paymentNumber}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-500">{formatDisplayDateTime(r.date)}</td>
                          <td className="px-4 py-3 font-medium">{r.customerName}</td>
                          <td className="px-4 py-3"><Badge variant="neutral">{r.paymentMethod}</Badge></td>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{r.transactionReference || '—'}</td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{formatINR(r.amountInPaise)}</td>
                          <td className="px-5 py-3 text-right"><StatusBadge status={r.status} /></td>
                        </>
                      )}
                      {tab === 'services' && (
                        <>
                          <td className="px-5 py-3 font-mono font-semibold">{r.serviceCode}</td>
                          <td className="px-4 py-3 font-medium">{r.serviceName}</td>
                          <td className="px-4 py-3 text-slate-500">{r.billingUnit || 'Piece'}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{r.lineItemsCount}</td>
                          <td className="px-5 py-3 text-right font-semibold tabular-nums">{formatINR(r.salesInPaise)}</td>
                        </>
                      )}
                      {(tab === 'customers' || tab === 'employees') && (
                        <>
                          <td className="px-5 py-3 font-medium">{r.customerName || r.employeeName}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{r.receiptCount}</td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(r.salesInPaise)}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-emerald-600 dark:text-emerald-400">{formatINR(r.collectedInPaise)}</td>
                          <td className="px-5 py-3 text-right tabular-nums text-amber-600 dark:text-amber-400">{r.dueInPaise > 0 ? formatINR(r.dueInPaise) : '—'}</td>
                        </>
                      )}
                      {tab === 'dues' && (
                        <>
                          <td className="px-5 py-3 font-mono font-semibold">{r.receiptNumber}</td>
                          <td className="px-4 py-3 font-medium">{r.customerName}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.grandTotalInPaise)}</td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums text-amber-600 dark:text-amber-400">{formatINR(r.dueAmountInPaise)}</td>
                          <td className="px-5 py-3 text-right">
                            <Badge variant={r.outstandingDays > 30 ? 'danger' : 'warning'}>{r.outstandingDays}d</Badge>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
