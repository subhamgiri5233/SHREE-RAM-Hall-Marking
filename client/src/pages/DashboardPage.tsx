import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  FilePlus2,
  FileText,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import {
  type DashboardPeriodPreset,
  formatDisplayDateTime,
  formatINR,
} from '@shree-ram/shared';
import { api } from '@/lib/api';
import {
  Button,
  Card,
  EmptyState,
  Input,
  Select,
  Skeleton,
  StatusBadge,
} from '@/components/ui';

const PERIOD_OPTIONS: Array<{ value: DashboardPeriodPreset; label: string }> = [
  { value: 'TODAY', label: 'Today' },
  { value: 'YESTERDAY', label: 'Yesterday' },
  { value: 'THIS_WEEK', label: 'This week' },
  { value: 'THIS_MONTH', label: 'This month' },
  { value: 'LAST_MONTH', label: 'Last month' },
  { value: 'THIS_FY', label: 'This financial year' },
  { value: 'ALL_TIME', label: 'All time' },
  { value: 'CUSTOM', label: 'Custom range' },
];

const METHOD_COLORS = ['#2563EB', '#16A34A', '#C6A75E', '#D97706', '#64748B', '#DC2626'];

function formatCompactINR(rupees: number): string {
  if (!Number.isFinite(rupees) || rupees === 0) return '₹0';
  if (Math.abs(rupees) >= 10000000) return `₹${(rupees / 10000000).toFixed(1)}Cr`;
  if (Math.abs(rupees) >= 100000) return `₹${(rupees / 100000).toFixed(1)}L`;
  if (Math.abs(rupees) >= 1000) return `₹${Math.round(rupees / 1000)}K`;
  return `₹${Math.round(rupees)}`;
}

function formatMonthTick(raw: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(raw);
  if (m) {
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return names[Number(m[2]) - 1] ?? raw;
  }
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (d) {
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${Number(d[3])} ${names[Number(d[2]) - 1] ?? ''}`;
  }
  return raw;
}

export function DashboardPage() {
  const navigate = useNavigate();
  const [period, setPeriod] = useState<DashboardPeriodPreset>('THIS_MONTH');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [granularity, setGranularity] = useState<'monthly' | 'daily'>('monthly');

  const queryParams = new URLSearchParams({ period });
  if (period === 'CUSTOM') {
    if (startDate) queryParams.set('startDate', startDate);
    if (endDate) queryParams.set('endDate', endDate);
  }
  if (categoryId) queryParams.set('categoryId', categoryId);
  if (paymentMethod) queryParams.set('paymentMethod', paymentMethod);
  const qs = queryParams.toString();

  const { data: categories } = useQuery({
    queryKey: ['categories-active'],
    queryFn: async () => (await api.get('/categories?status=active')).data.data as any[],
  });

  const { data: summary, isLoading: loadingSummary } = useQuery({
    queryKey: ['dashboard-summary', qs],
    queryFn: async () => (await api.get(`/dashboard/summary?${qs}`)).data.data,
  });

  const { data: salesTrend } = useQuery({
    queryKey: ['dashboard-sales-trend', qs, granularity],
    queryFn: async () =>
      (await api.get(`/dashboard/sales-trend?${qs}&granularity=${granularity}`)).data.data as any[],
  });

  const { data: catSales } = useQuery({
    queryKey: ['dashboard-category-sales', qs],
    queryFn: async () => (await api.get(`/dashboard/category-sales?${qs}`)).data.data,
  });

  const { data: payOverview } = useQuery({
    queryKey: ['dashboard-payment-overview', qs],
    queryFn: async () => (await api.get(`/dashboard/payment-overview?${qs}`)).data.data,
  });

  const { data: outstandingData } = useQuery({
    queryKey: ['dashboard-outstanding'],
    queryFn: async () => (await api.get('/dashboard/outstanding-dues')).data.data,
  });

  const { data: recent } = useQuery({
    queryKey: ['dashboard-recent'],
    queryFn: async () => (await api.get('/dashboard/recent-receipts')).data.data,
  });

  const totalSalesPaise = summary?.totalSalesInPaise ?? 0;
  const totalReceivedPaise = summary?.totalReceivedInPaise ?? 0;
  const cohortCollectedPaise = summary?.cohortCollectedInPaise ?? 0;
  const totalOutstandingPaise = summary?.totalOutstandingDuesInPaise ?? 0;
  const cohortOutstandingPaise = summary?.cohortOutstandingInPaise ?? 0;
  const collectionPct = Number((summary?.collectionPercentage ?? 0).toFixed(1));

  const trendChartData = (salesTrend ?? []).map((t) => ({
    label: formatMonthTick(t.label),
    rawLabel: t.label,
    'Total sales': Number((t.salesInPaise / 100).toFixed(2)),
    'Received money': Number((t.receivedInPaise / 100).toFixed(2)),
  }));

  const donutCollected = cohortCollectedPaise;
  const donutDue = cohortOutstandingPaise;
  const donutHasData = donutCollected > 0 || donutDue > 0;
  const donutData = donutHasData
    ? [
        { name: 'Received', value: donutCollected, color: '#16A34A' },
        { name: 'Due', value: donutDue, color: '#D97706' },
      ]
    : [{ name: 'No data', value: 1, color: '#334155' }];

  const categoryRows = (catSales?.categories ?? []) as Array<{
    id: string;
    name: string;
    salesInPaise: number;
    receiptCount: number;
    lineItemsCount: number;
  }>;
  const maxCategorySales = Math.max(...categoryRows.map((c) => c.salesInPaise), 1);

  return (
    <div className="space-y-7 pb-6">
      {/* Header Row matching reference: Business Overview + Period Pill */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A] dark:text-white">
            Business Overview
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Live data from MongoDB · {summary?.period?.timeZone || 'Asia/Kolkata'} · Indian FY (Apr 1 – Mar 31)
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <div className="relative col-span-2 flex items-center sm:col-span-1">
            <Calendar className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
            <Select
              value={period}
              onChange={(e) => setPeriod(e.target.value as DashboardPeriodPreset)}
              className="h-9 w-full pl-8 text-xs font-medium sm:h-8 sm:w-40"
            >
              {PERIOD_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </div>
          {period === 'CUSTOM' && (
            <div className="col-span-2 flex items-center gap-1.5 sm:col-span-1">
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-9 w-full text-xs sm:h-8 sm:w-32"
              />
              <span className="shrink-0 text-xs text-slate-400">to</span>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-9 w-full text-xs sm:h-8 sm:w-32"
              />
            </div>
          )}
          <Select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="h-9 w-full text-xs sm:h-8 sm:w-36"
          >
            <option value="">All Categories</option>
            {(categories ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
            className="h-9 w-full text-xs sm:h-8 sm:w-32"
          >
            <option value="">All Methods</option>
            <option value="CASH">Cash</option>
            <option value="UPI">UPI</option>
            <option value="CARD">Card</option>
            <option value="BANK_TRANSFER">Bank</option>
          </Select>
          <Link to="/receipts/new" className="col-span-2 sm:col-span-1">
            <Button size="sm" variant="gold" className="w-full sm:w-auto">
              <FilePlus2 className="h-3.5 w-3.5" /> New Receipt
            </Button>
          </Link>
        </div>
      </div>

      {/* Primary KPIs: single horizontal swipe row on mobile, 2x2 grid on desktop */}
      <div className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto snap-x snap-mandatory sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible">
        <Card
          onClick={() => navigate('/receipts')}
          className="min-w-[116px] shrink-0 snap-start cursor-pointer rounded-xl border border-slate-200 bg-white p-2.5 transition hover:border-slate-300 dark:border-slate-800 dark:bg-[#0D111A] dark:hover:border-slate-700 sm:min-w-0 sm:rounded-2xl sm:p-5"
        >
          <div className="flex items-start justify-between gap-1">
            <span className="truncate text-[10px] font-medium text-slate-600 dark:text-slate-300 sm:text-sm">
              Total Sales
            </span>
            <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400 sm:h-4 sm:w-4" />
          </div>
          {loadingSummary ? (
            <Skeleton className="mt-1.5 h-6 w-20 sm:mt-3 sm:h-10 sm:w-44" />
          ) : (
            <div className="mt-1.5 truncate text-base font-bold tracking-tight text-[#0F172A] tabular-nums dark:text-white sm:mt-3 sm:text-[34px]">
              {formatINR(totalSalesPaise, { decimals: totalSalesPaise % 100 === 0 ? 0 : 2 })}
            </div>
          )}
          <p className="mt-1 truncate text-[10px] font-medium text-[#22C55E] sm:mt-2 sm:text-xs">Total billed</p>
        </Card>

        <Card
          onClick={() => navigate('/payments')}
          className="min-w-[116px] shrink-0 snap-start cursor-pointer rounded-xl border border-slate-200 bg-white p-2.5 transition hover:border-green-500/40 dark:border-slate-800 dark:bg-[#0D111A] dark:hover:border-green-500/40 sm:min-w-0 sm:rounded-2xl sm:p-5"
        >
          <div className="flex items-start justify-between gap-1">
            <span className="truncate text-[10px] font-medium text-slate-600 dark:text-slate-300 sm:text-sm">
              Received
            </span>
            <Wallet className="h-3.5 w-3.5 shrink-0 text-[#22C55E] sm:h-4 sm:w-4" />
          </div>
          {loadingSummary ? (
            <Skeleton className="mt-1.5 h-6 w-20 sm:mt-3 sm:h-10 sm:w-44" />
          ) : (
            <div className="mt-1.5 truncate text-base font-bold tracking-tight text-[#16A34A] tabular-nums dark:text-[#22C55E] sm:mt-3 sm:text-[34px]">
              {formatINR(totalReceivedPaise, { decimals: totalReceivedPaise % 100 === 0 ? 0 : 2 })}
            </div>
          )}
          <p className="mt-1 truncate text-[10px] text-slate-500 dark:text-slate-400 sm:mt-2 sm:text-xs">Collections</p>
        </Card>

        <Card
          onClick={() => navigate('/dues')}
          className="min-w-[116px] shrink-0 snap-start cursor-pointer rounded-xl border border-slate-200 bg-white p-2.5 transition hover:border-amber-500/40 dark:border-slate-800 dark:bg-[#0D111A] dark:hover:border-amber-500/40 sm:min-w-0 sm:rounded-2xl sm:p-5"
        >
          <div className="flex items-start justify-between gap-1">
            <span className="truncate text-[10px] font-medium text-slate-600 dark:text-slate-300 sm:text-sm">
              Dues
            </span>
            <Clock className="h-3.5 w-3.5 shrink-0 text-[#F59E0B] sm:h-4 sm:w-4" />
          </div>
          {loadingSummary ? (
            <Skeleton className="mt-1.5 h-6 w-16 sm:mt-3 sm:h-10 sm:w-44" />
          ) : (
            <div className="mt-1.5 truncate text-base font-bold tracking-tight text-[#D97706] tabular-nums dark:text-[#F59E0B] sm:mt-3 sm:text-[34px]">
              {formatINR(totalOutstandingPaise, { decimals: totalOutstandingPaise % 100 === 0 ? 0 : 2 })}
            </div>
          )}
          <p className="mt-1 truncate text-[10px] text-slate-500 dark:text-slate-400 sm:mt-2 sm:text-xs">Pending</p>
        </Card>

        <Card
          onClick={() => navigate('/receipts')}
          className="min-w-[100px] shrink-0 snap-start cursor-pointer rounded-xl border border-slate-200 bg-white p-2.5 transition hover:border-slate-300 dark:border-slate-800 dark:bg-[#0D111A] dark:hover:border-slate-700 sm:min-w-0 sm:rounded-2xl sm:p-5"
        >
          <div className="flex items-start justify-between gap-1">
            <span className="truncate text-[10px] font-medium text-slate-600 dark:text-slate-300 sm:text-sm">
              Receipts
            </span>
            <Copy className="h-3.5 w-3.5 shrink-0 text-slate-400 sm:h-4 sm:w-4" />
          </div>
          {loadingSummary ? (
            <Skeleton className="mt-1.5 h-6 w-12 sm:mt-3 sm:h-10 sm:w-28" />
          ) : (
            <div className="mt-1.5 text-base font-bold tracking-tight text-[#0F172A] tabular-nums dark:text-white sm:mt-3 sm:text-[34px]">
              {summary?.totalReceipts ?? 0}
            </div>
          )}
          <p className="mt-1 truncate text-[10px] text-slate-500 dark:text-slate-400 sm:mt-2 sm:text-xs">Bills</p>
        </Card>
      </div>

      {/* Sales and collections — Grouped Bar Chart */}
      <section className="space-y-3 border-t border-slate-200 pt-6 dark:border-slate-800/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-white">
              Sales and collections
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {granularity === 'monthly' ? 'Monthly' : 'Daily'} billed sales vs received money (INR)
            </p>
          </div>
          <div className="flex gap-1 rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-[#0D111A]">
            {(['monthly', 'daily'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition ${
                  granularity === g
                    ? 'bg-[#0F172A] text-white dark:bg-[#1E293B] dark:text-white'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        <Card className="rounded-2xl border border-slate-200 bg-white p-4 pt-6 dark:border-slate-800 dark:bg-[#0D111A]">
          {trendChartData.length === 0 ? (
            <EmptyState
              icon={TrendingUp}
              title="No billing activity in this period"
              description="Finalize receipts or record payments to populate your sales and collections chart."
            />
          ) : (
            <>
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={trendChartData}
                    barGap={6}
                    barCategoryGap="24%"
                    margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid
                      vertical={false}
                      stroke="#334155"
                      strokeOpacity={0.22}
                      strokeDasharray="3 3"
                    />
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 12, fill: '#94A3B8' }}
                      dy={6}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={formatCompactINR}
                      tick={{ fontSize: 12, fill: '#64748B' }}
                      width={56}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                      contentStyle={{
                        backgroundColor: '#0F172A',
                        border: '1px solid #334155',
                        borderRadius: '10px',
                        fontSize: '12px',
                        color: '#F8FAFC',
                      }}
                      formatter={(val: number, name: string) => [
                        `₹${val.toLocaleString('en-IN')}`,
                        name,
                      ]}
                    />
                    <Bar
                      dataKey="Total sales"
                      fill="#1D4ED8"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={48}
                    />
                    <Bar
                      dataKey="Received money"
                      fill="#2E7D32"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={48}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 flex items-center justify-center gap-6 text-xs text-slate-600 dark:text-slate-300">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#1D4ED8]" />
                  <span>Total sales</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#2E7D32]" />
                  <span>Received money</span>
                </div>
              </div>
            </>
          )}
        </Card>
      </section>

      {/* Payment overview — Donut with center % + right legend */}
      <section className="space-y-3 border-t border-slate-200 pt-6 dark:border-slate-800/80">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#0F172A] dark:text-white">
            Payment overview
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Selected receipt cohort
          </span>
        </div>

        <Card className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D111A]">
          <div className="flex flex-col items-center gap-6 sm:flex-row">
            <div className="relative h-[168px] w-[168px] shrink-0 select-none">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart style={{ outline: 'none' }}>
                  <Pie
                    data={donutData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={76}
                    startAngle={90}
                    endAngle={-270}
                    stroke="none"
                    isAnimationActive={false}
                    style={{ outline: 'none' }}
                  >
                    {donutData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} stroke="none" style={{ outline: 'none' }} />
                    ))}
                  </Pie>
                  {donutHasData && (
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0F172A',
                        border: '1px solid #334155',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: '#F8FAFC',
                      }}
                      formatter={(val: number) => formatINR(val)}
                    />
                  )}
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-xl font-bold tracking-tight text-[#0F172A] tabular-nums dark:text-white">
                  {collectionPct.toFixed(1)}%
                </span>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Collected
                </span>
              </div>
            </div>

            <div className="w-full flex-1 space-y-4">
              <div className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#16A34A]" />
                  <span>Received</span>
                </div>
                <span className="font-semibold text-[#0F172A] tabular-nums dark:text-white">
                  {formatINR(cohortCollectedPaise, {
                    decimals: cohortCollectedPaise % 100 === 0 ? 0 : 2,
                  })}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#D97706]" />
                  <span>Due</span>
                </div>
                <span className="font-semibold text-[#0F172A] tabular-nums dark:text-white">
                  {formatINR(cohortOutstandingPaise, {
                    decimals: cohortOutstandingPaise % 100 === 0 ? 0 : 2,
                  })}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-center text-xs dark:border-slate-800">
                <div
                  onClick={() => navigate('/receipts?paymentStatus=PAID')}
                  className="cursor-pointer rounded-lg bg-slate-50 py-2 hover:bg-slate-100 dark:bg-slate-900/70 dark:hover:bg-slate-800/70"
                >
                  <div className="text-base font-bold text-[#16A34A] tabular-nums">
                    {summary?.paidReceiptsCount ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500">Paid</div>
                </div>
                <div
                  onClick={() => navigate('/receipts?paymentStatus=PARTIALLY_PAID')}
                  className="cursor-pointer rounded-lg bg-slate-50 py-2 hover:bg-slate-100 dark:bg-slate-900/70 dark:hover:bg-slate-800/70"
                >
                  <div className="text-base font-bold text-[#D97706] tabular-nums">
                    {summary?.partiallyPaidReceiptsCount ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500">Partial</div>
                </div>
                <div
                  onClick={() => navigate('/receipts?paymentStatus=UNPAID')}
                  className="cursor-pointer rounded-lg bg-slate-50 py-2 hover:bg-slate-100 dark:bg-slate-900/70 dark:hover:bg-slate-800/70"
                >
                  <div className="text-base font-bold text-[#DC2626] tabular-nums">
                    {summary?.unpaidReceiptsCount ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500">Unpaid</div>
                </div>
              </div>
            </div>
          </div>
        </Card>
      </section>

      {/* Category-wise sales — Sleek horizontal gold bars */}
      <section className="space-y-3 border-t border-slate-200 pt-6 dark:border-slate-800/80">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#0F172A] dark:text-white">
            Category-wise sales
          </h2>
          <Link to="/items" className="text-xs font-medium text-[#C6A75E] hover:underline">
            Manage items
          </Link>
        </div>

        <Card className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D111A]">
          {categoryRows.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No category sales yet"
              description="Finalize receipts with services to see category-wise sales bars."
            />
          ) : (
            <div className="space-y-5">
              {categoryRows.map((c) => {
                const widthPct = Math.max(2, Math.round((c.salesInPaise / maxCategorySales) * 100));
                return (
                  <div key={c.id}>
                    <div className="mb-2 flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-800 dark:text-slate-100">
                        {c.name}
                      </span>
                      <span className="font-semibold text-[#0F172A] tabular-nums dark:text-white">
                        {formatINR(c.salesInPaise, {
                          decimals: c.salesInPaise % 100 === 0 ? 0 : 2,
                        })}
                      </span>
                    </div>
                    <div className="h-[7px] w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800/90">
                      <div
                        className="h-full rounded-full bg-[#C6A75E] transition-all duration-500"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </section>

      {/* Secondary Operational KPI Strip */}
      <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-6 dark:border-slate-800/80 sm:grid-cols-4">
        {[
          {
            label: "Today's Sales",
            value: formatINR(summary?.todaySalesInPaise ?? 0),
            icon: TrendingUp,
            to: '/receipts',
          },
          {
            label: "Today's Received",
            value: formatINR(summary?.todayReceivedInPaise ?? 0),
            icon: CheckCircle2,
            to: '/payments',
            tone: 'text-[#16A34A] dark:text-[#22C55E]',
          },
          {
            label: "Today's New Due",
            value: formatINR(summary?.todayNewOutstandingInPaise ?? 0),
            icon: AlertCircle,
            to: '/dues',
            tone: 'text-[#D97706] dark:text-[#F59E0B]',
          },
          {
            label: 'Total Customers',
            value: summary?.totalCustomers ?? 0,
            icon: Users,
            to: '/customers',
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card
              key={kpi.label}
              onClick={() => navigate(kpi.to)}
              className="cursor-pointer rounded-xl border border-slate-200 bg-white p-4 transition hover:border-[#C6A75E]/60 dark:border-slate-800 dark:bg-[#0D111A]"
            >
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                <span className="truncate">{kpi.label}</span>
                <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              </div>
              <div
                className={`mt-1.5 text-lg font-bold tabular-nums ${
                  kpi.tone || 'text-[#0F172A] dark:text-white'
                }`}
              >
                {kpi.value}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Payment Method Breakdown + Recent Receipts + Top Debtors */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D111A] xl:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
              Recent Receipts
            </h3>
            <Link to="/receipts" className="text-xs font-medium text-[#C6A75E] hover:underline">
              View all
            </Link>
          </div>
          {/* Mobile Recent Receipts Cards */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 md:hidden">
            {(recent?.recentReceipts ?? []).length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-400">
                No finalized receipts yet.
              </div>
            ) : (
              recent.recentReceipts.map((r: any) => (
                <div
                  key={r.id}
                  onClick={() => navigate('/receipts')}
                  className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/30"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[#0F172A] dark:text-slate-100">
                        {r.receiptNumber}
                      </span>
                      <StatusBadge status={r.paymentStatus} />
                    </div>
                    <div className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-300">
                      {r.customerName}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {r.finalizedAt ? formatDisplayDateTime(r.finalizedAt) : ''}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm font-bold tabular-nums">
                      {formatINR(r.grandTotalInPaise)}
                    </div>
                    {r.dueAmountInPaise > 0 && (
                      <div className="text-[10px] font-semibold text-[#D97706] tabular-nums dark:text-[#F59E0B]">
                        Due {formatINR(r.dueAmountInPaise)}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Desktop Recent Receipts Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-900/60">
                <tr>
                  <th className="px-5 py-2.5">Receipt #</th>
                  <th className="px-4 py-2.5">Customer</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                  <th className="px-4 py-2.5 text-right">Due</th>
                  <th className="px-5 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {(recent?.recentReceipts ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-slate-400">
                      No finalized receipts yet.
                    </td>
                  </tr>
                ) : (
                  recent.recentReceipts.map((r: any) => (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="px-5 py-3 font-semibold text-[#0F172A] dark:text-slate-100">
                        {r.receiptNumber}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{r.customerName}</div>
                        <div className="text-[10px] text-slate-400">
                          {r.finalizedAt ? formatDisplayDateTime(r.finalizedAt) : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums">
                        {formatINR(r.grandTotalInPaise)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#D97706] dark:text-[#F59E0B]">
                        {formatINR(r.dueAmountInPaise)}
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge status={r.paymentStatus} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D111A]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                Payment Methods
              </h3>
              <CreditCard className="h-4 w-4 text-slate-400" />
            </div>
            {(payOverview?.methods ?? []).length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">No payments yet.</p>
            ) : (
              <div className="space-y-3">
                {payOverview.methods.map((m: any, idx: number) => {
                  const max = Math.max(...payOverview.methods.map((x: any) => x.amountInPaise), 1);
                  const pct = Math.max(4, Math.round((m.amountInPaise / max) * 100));
                  return (
                    <div key={m.method}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {m.method.replace('_', ' ')} ({m.count})
                        </span>
                        <span className="font-semibold tabular-nums">
                          {formatINR(m.amountInPaise)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: METHOD_COLORS[idx % METHOD_COLORS.length],
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D111A]">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                Top Dues
              </h3>
              <Link to="/dues" className="text-xs font-medium text-[#C6A75E] hover:underline">
                View all
              </Link>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {(outstandingData?.topOutstandingCustomers ?? []).length === 0 ? (
                <p className="px-5 py-6 text-center text-xs text-slate-400">
                  No pending dues.
                </p>
              ) : (
                outstandingData.topOutstandingCustomers.slice(0, 5).map((d: any, i: number) => (
                  <div
                    key={d.customerId ?? i}
                    className="flex items-center justify-between px-5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                        {d.name}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {d.receiptCount} open receipt{d.receiptCount === 1 ? '' : 's'}
                      </div>
                    </div>
                    <span className="shrink-0 font-semibold text-[#D97706] tabular-nums dark:text-[#F59E0B]">
                      {formatINR(d.dueInPaise)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

    </div>
  );
}
