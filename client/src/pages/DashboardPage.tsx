import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Coins,
  CreditCard,
  FilePlus2,
  FileText,
  Hourglass,
  Layers,
  ReceiptText,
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
  const [progressMode, setProgressMode] = useState<'revenue' | 'receipts'>('revenue');

  const queryParams = new URLSearchParams({ period });
  if (period === 'CUSTOM') {
    if (startDate) queryParams.set('startDate', startDate);
    if (endDate) queryParams.set('endDate', endDate);
  }
  if (categoryId) queryParams.set('categoryId', categoryId);
  if (paymentMethod) queryParams.set('paymentMethod', paymentMethod);
  const qs = queryParams.toString();

  // Single batched request replaces 7 separate round-trips (eliminates HTTP/1.1 connection queueing).
  const { data: overview, isLoading: loadingSummary } = useQuery({
    queryKey: ['dashboard-overview', qs, granularity],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      (await api.get(`/dashboard/overview?${qs}&granularity=${granularity}`)).data.data,
  });

  const categories = (overview?.activeCategories ?? []) as Array<{ id: string; name: string; code: string }>;
  const summary = overview?.summary;
  const salesTrend = (overview?.salesTrend ?? []) as any[];
  const catSales = { categories: overview?.categories ?? [] };
  const payOverview = { methods: overview?.methods ?? [] };
  const outstandingData = { topOutstandingCustomers: overview?.topOutstandingCustomers ?? [] };
  const recent = { recentReceipts: overview?.recentReceipts ?? [] };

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

  // Use a multi-point daily trend for the Progress Graph when a single-day preset (Today/Yesterday) is selected
  const needsFallbackProgress = period === 'TODAY' || period === 'YESTERDAY' || (salesTrend ?? []).length < 2;
  const { data: monthProgressTrend = [] } = useQuery({
    queryKey: ['dashboard-sales-trend', 'progress-month', categoryId, paymentMethod],
    enabled: needsFallbackProgress,
    staleTime: 60_000,
    queryFn: async () => {
      const p = new URLSearchParams({ period: 'THIS_MONTH', granularity: 'daily' });
      if (categoryId) p.set('categoryId', categoryId);
      if (paymentMethod) p.set('paymentMethod', paymentMethod);
      return ((await api.get(`/dashboard/sales-trend?${p.toString()}`)).data?.data ?? []) as Array<{
        label: string;
        salesInPaise: number;
        receivedInPaise: number;
        receiptsCount?: number;
        count?: number;
      }>;
    },
  });

  const rawProgressSource = needsFallbackProgress && monthProgressTrend.length > 0
    ? monthProgressTrend
    : (salesTrend ?? []);

  let runningSalesPaise = 0;
  let runningReceivedPaise = 0;
  let runningReceipts = 0;
  const progressChartData = rawProgressSource.map((t) => {
    runningSalesPaise += t.salesInPaise ?? 0;
    runningReceivedPaise += t.receivedInPaise ?? 0;
    const countVal = Number(t.count ?? t.receiptsCount ?? 0);
    runningReceipts += countVal;
    return {
      label: formatMonthTick(t.label),
      cumulativeSales: Number((runningSalesPaise / 100).toFixed(2)),
      cumulativeReceived: Number((runningReceivedPaise / 100).toFixed(2)),
      cumulativeReceipts: runningReceipts,
      periodSales: Number(((t.salesInPaise ?? 0) / 100).toFixed(2)),
      periodReceipts: countVal,
    };
  });

  const peakPoint = rawProgressSource.reduce<{ label: string; salesInPaise: number } | null>(
    (best, cur) =>
      !best || (cur.salesInPaise ?? 0) > best.salesInPaise
        ? { label: formatMonthTick(cur.label), salesInPaise: cur.salesInPaise ?? 0 }
        : best,
    null,
  );
  const avgProgressPaise =
    rawProgressSource.length > 0 ? Math.round(runningSalesPaise / rawProgressSource.length) : 0;
  const progressPacePct =
    runningSalesPaise > 0
      ? Math.min(100, Math.round((runningReceivedPaise / runningSalesPaise) * 100))
      : 0;
  const progressPeriodLabel =
    needsFallbackProgress && monthProgressTrend.length > 0
      ? 'This month · Daily'
      : `${PERIOD_OPTIONS.find((o) => o.value === period)?.label ?? period} · ${granularity === 'monthly' ? 'Monthly' : 'Daily'}`;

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
    <div className="space-y-4 pb-6 sm:space-y-5">
      {/* Header Row — exact compact single-line mobile bar matching reference */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center justify-between gap-2 sm:block">
          <div className="sm:flex sm:items-center sm:gap-2.5">
            <h1 className="truncate text-lg font-bold tracking-tight text-[#0F172A] dark:text-white sm:text-2xl">
              Business Overview
            </h1>
            <span className="hidden items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Live
            </span>
          </div>
          <p className="mt-0.5 hidden text-xs text-slate-500 dark:text-slate-400 sm:block">
            Executive financial summary · {summary?.period?.timeZone || 'Asia/Kolkata'} · Indian FY (Apr 1 – Mar 31)
          </p>
          {/* Mobile compact controls inline with title */}
          <div className="flex shrink-0 items-center gap-1.5 sm:hidden">
            <div className="relative flex items-center">
              <Calendar className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
              <Select
                value={period}
                onChange={(e) => setPeriod(e.target.value as DashboardPeriodPreset)}
                className="h-8 w-[108px] rounded-lg border-slate-300 bg-white pl-6 pr-1.5 text-[11px] font-medium dark:border-slate-700 dark:bg-[#0D131F]"
              >
                {PERIOD_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </div>
            <Link to="/receipts/new">
              <Button
                size="sm"
                className="h-8 gap-1 rounded-lg bg-[#F5D76E] px-2.5 text-[11px] font-semibold text-[#0F172A] hover:bg-[#EACA5D]"
              >
                <FilePlus2 className="h-3.5 w-3.5" /> New Receipt
              </Button>
            </Link>
          </div>
        </div>

        {/* Desktop filter toolbar */}
        <div className="hidden sm:flex sm:flex-wrap sm:items-center sm:gap-2">
          <div className="relative flex items-center">
            <Calendar className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
            <Select
              value={period}
              onChange={(e) => setPeriod(e.target.value as DashboardPeriodPreset)}
              className="h-9 w-40 rounded-lg border-slate-200 bg-white pl-8 text-xs font-medium dark:border-slate-700/80 dark:bg-[#0D131F]"
            >
              {PERIOD_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </div>
          {period === 'CUSTOM' && (
            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-9 w-32 text-xs"
              />
              <span className="shrink-0 text-xs text-slate-400">to</span>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-9 w-32 text-xs"
              />
            </div>
          )}
          <Select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="h-9 w-36 rounded-lg border-slate-200 bg-white text-xs dark:border-slate-700/80 dark:bg-[#0D131F]"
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
            className="h-9 w-32 rounded-lg border-slate-200 bg-white text-xs dark:border-slate-700/80 dark:bg-[#0D131F]"
          >
            <option value="">All Methods</option>
            <option value="CASH">Cash</option>
            <option value="UPI">UPI</option>
            <option value="CARD">Card</option>
            <option value="BANK_TRANSFER">Bank</option>
          </Select>
          <Link to="/receipts/new">
            <Button
              size="sm"
              className="h-9 gap-1.5 rounded-lg bg-[#C6A75E] px-4 text-xs font-semibold text-[#0F172A] shadow-sm transition hover:bg-[#D8BC73] dark:bg-[#F5D76E] dark:hover:bg-[#EACA5D]"
            >
              <FilePlus2 className="h-3.5 w-3.5" /> New Receipt
            </Button>
          </Link>
        </div>

        {/* Mobile Custom Date Range (only when Custom is selected) */}
        {period === 'CUSTOM' && (
          <div className="flex items-center gap-1.5 sm:hidden">
            <Input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-9 w-full text-xs"
            />
            <span className="shrink-0 text-xs text-slate-400">to</span>
            <Input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-9 w-full text-xs"
            />
          </div>
        )}
      </div>

      {/* Unified Mobile 2x2 KPI Summary Card with Hairline Cross-Dividers */}
      <Card className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-700/80 dark:bg-[#0D131F] sm:hidden">
        <div className="grid grid-cols-2 divide-x divide-slate-200 border-b border-slate-200 dark:divide-slate-700/80 dark:border-slate-700/80">
          <button
            type="button"
            onClick={() => navigate('/receipts')}
            className="flex items-center gap-3 p-3.5 text-left transition active:bg-slate-50 dark:active:bg-slate-800/40"
          >
            <Coins className="h-6 w-6 shrink-0 text-[#C6A75E] dark:text-[#F5D76E]" strokeWidth={1.7} />
            <div className="min-w-0">
              <div className="truncate text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-300">
                Total Sales
              </div>
              {loadingSummary ? (
                <Skeleton className="mt-1 h-5 w-16" />
              ) : (
                <div className="truncate text-lg font-bold leading-tight text-[#0F172A] tabular-nums dark:text-white">
                  {formatINR(totalSalesPaise, { decimals: totalSalesPaise % 100 === 0 ? 0 : 2 })}
                </div>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/payments')}
            className="flex items-center gap-3 p-3.5 text-left transition active:bg-slate-50 dark:active:bg-slate-800/40"
          >
            <Wallet className="h-6 w-6 shrink-0 text-[#C6A75E] dark:text-[#F5D76E]" strokeWidth={1.7} />
            <div className="min-w-0">
              <div className="truncate text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-300">
                Received Money
              </div>
              {loadingSummary ? (
                <Skeleton className="mt-1 h-5 w-16" />
              ) : (
                <div className="truncate text-lg font-bold leading-tight text-[#0F172A] tabular-nums dark:text-white">
                  {formatINR(totalReceivedPaise, { decimals: totalReceivedPaise % 100 === 0 ? 0 : 2 })}
                </div>
              )}
            </div>
          </button>
        </div>

        <div className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-slate-700/80">
          <button
            type="button"
            onClick={() => navigate('/dues')}
            className="flex items-center gap-3 p-3.5 text-left transition active:bg-slate-50 dark:active:bg-slate-800/40"
          >
            <Hourglass className="h-6 w-6 shrink-0 text-[#C6A75E] dark:text-[#F5D76E]" strokeWidth={1.7} />
            <div className="min-w-0">
              <div className="truncate text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-300">
                Outstanding Dues
              </div>
              {loadingSummary ? (
                <Skeleton className="mt-1 h-5 w-14" />
              ) : (
                <div className="truncate text-lg font-bold leading-tight text-[#0F172A] tabular-nums dark:text-white">
                  {formatINR(cohortOutstandingPaise, { decimals: cohortOutstandingPaise % 100 === 0 ? 0 : 2 })}
                </div>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/receipts')}
            className="flex items-center gap-3 p-3.5 text-left transition active:bg-slate-50 dark:active:bg-slate-800/40"
          >
            <ReceiptText className="h-6 w-6 shrink-0 text-[#C6A75E] dark:text-[#F5D76E]" strokeWidth={1.7} />
            <div className="min-w-0">
              <div className="truncate text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-300">
                Receipts
              </div>
              {loadingSummary ? (
                <Skeleton className="mt-1 h-5 w-10" />
              ) : (
                <div className="text-lg font-bold leading-tight text-[#0F172A] tabular-nums dark:text-white">
                  {summary?.totalReceipts ?? 0}
                </div>
              )}
            </div>
          </button>
        </div>
      </Card>

      {/* Mobile Revenue Performance Card (Gold + Green bars with value labels above) */}
      <Card className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700/80 dark:bg-[#0D131F] sm:hidden">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[#0F172A] dark:text-white">
            Revenue Performance
          </h2>
          <div className="flex gap-0.5 rounded-lg border border-slate-200 p-0.5 dark:border-slate-700/80">
            {(['monthly', 'daily'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={`rounded-md px-2 py-0.5 text-[10px] font-medium capitalize transition ${
                  granularity === g
                    ? 'bg-[#0F172A] text-white dark:bg-[#1E293B] dark:text-[#F5D76E]'
                    : 'text-slate-500'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
        {trendChartData.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            No billing activity in this period.
          </div>
        ) : (
          <>
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={trendChartData}
                  barGap={8}
                  barCategoryGap="24%"
                  margin={{ top: 22, right: 8, left: -6, bottom: 2 }}
                >
                  <CartesianGrid
                    vertical={false}
                    stroke="#334155"
                    strokeOpacity={0.35}
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#94A3B8' }}
                    dy={4}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={formatCompactINR}
                    tick={{ fontSize: 10, fill: '#94A3B8' }}
                    width={46}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                    wrapperStyle={{ zIndex: 30, outline: 'none' }}
                    contentStyle={{
                      backgroundColor: '#0F172A',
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
                      name,
                    ]}
                  />
                  <Bar
                    dataKey="Total sales"
                    fill="#F5D76E"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={48}
                  >
                    <LabelList
                      dataKey="Total sales"
                      position="top"
                      className="fill-slate-800 dark:fill-slate-100"
                      formatter={(v: number) =>
                        v > 0 ? `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : ''
                      }
                      style={{ fontSize: 11, fontWeight: 700 }}
                    />
                  </Bar>
                  <Bar
                    dataKey="Received money"
                    fill="#6CE07A"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={48}
                  >
                    <LabelList
                      dataKey="Received money"
                      position="top"
                      className="fill-slate-800 dark:fill-slate-100"
                      formatter={(v: number) =>
                        v > 0 ? `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : ''
                      }
                      style={{ fontSize: 11, fontWeight: 700 }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 flex items-center justify-center gap-5 text-[11px] text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-[#F5D76E]" />
                <span>Billed Sales</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-[#6CE07A]" />
                <span>Received Money</span>
              </div>
            </div>
          </>
        )}
      </Card>

      {/* Mobile Collection Status Card (compact ring + ratio) */}
      <Card
        onClick={() => navigate('/dues')}
        className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700/80 dark:bg-[#0D131F] sm:hidden"
      >
        <h2 className="mb-3 text-base font-bold text-[#0F172A] dark:text-white">
          Collection Status
        </h2>
        <div className="flex items-center gap-4">
          <div className="relative h-[86px] w-[86px] shrink-0 select-none">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart style={{ outline: 'none' }}>
                <Pie
                  data={
                    donutHasData
                      ? [
                          { name: 'Received', value: donutCollected, color: '#6CE07A' },
                          { name: 'Due', value: donutDue, color: '#334155' },
                        ]
                      : [{ name: 'No data', value: 1, color: '#334155' }]
                  }
                  dataKey="value"
                  cx="50%"
                  cy="50%"
                  innerRadius={30}
                  outerRadius={40}
                  startAngle={90}
                  endAngle={-270}
                  stroke="none"
                  isAnimationActive={false}
                >
                  {(donutHasData
                    ? [
                        { name: 'Received', value: donutCollected, color: '#6CE07A' },
                        { name: 'Due', value: donutDue, color: '#334155' },
                      ]
                    : [{ name: 'No data', value: 1, color: '#334155' }]
                  ).map((entry) => (
                    <Cell key={entry.name} fill={entry.color} stroke="none" />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="text-sm font-bold text-[#0F172A] tabular-nums dark:text-white">
                {Math.round(collectionPct)}%
              </span>
            </div>
          </div>

          <span className="h-14 w-px shrink-0 bg-slate-200 dark:bg-slate-700/80" />

          <div className="min-w-0 flex-1">
            <div className="truncate text-lg font-bold text-[#0F172A] tabular-nums dark:text-white">
              {formatINR(cohortCollectedPaise, {
                decimals: cohortCollectedPaise % 100 === 0 ? 0 : 2,
              })}{' '}
              <span className="text-slate-400">/</span>{' '}
              {formatINR(cohortCollectedPaise + cohortOutstandingPaise, {
                decimals: (cohortCollectedPaise + cohortOutstandingPaise) % 100 === 0 ? 0 : 2,
              })}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span>{summary?.paidReceiptsCount ?? 0} Paid</span>
              <span>{summary?.partiallyPaidReceiptsCount ?? 0} Partial</span>
              <span>{summary?.unpaidReceiptsCount ?? 0} Unpaid</span>
            </div>
          </div>
        </div>
      </Card>

      {/* Mobile Recent Receipts Card (exact reference style) */}
      <Card className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700/80 dark:bg-[#0D131F] sm:hidden">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ReceiptText className="h-5 w-5 text-[#C6A75E] dark:text-[#F5D76E]" />
            <h2 className="text-base font-bold text-[#0F172A] dark:text-white">
              Recent Receipts
            </h2>
          </div>
          <Link to="/receipts" className="text-xs font-medium text-[#C6A75E] dark:text-[#F5D76E]">
            View all
          </Link>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700/80">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-700/80 dark:bg-slate-800/40 dark:text-slate-300">
            <span>Receipt</span>
            <span>Amount</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {(recent?.recentReceipts ?? []).length === 0 ? (
              <div className="px-3.5 py-6 text-center text-xs text-slate-400">
                No finalized receipts yet.
              </div>
            ) : (
              recent.recentReceipts.slice(0, 5).map((r: any) => (
                <div
                  key={r.id}
                  onClick={() => navigate('/receipts')}
                  className="flex cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 active:bg-slate-50 dark:active:bg-slate-800/40"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[#0F172A] dark:text-white">
                      {r.receiptNumber}
                    </div>
                    <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                      {r.customerName}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <StatusBadge status={r.paymentStatus} />
                    <span className="text-sm font-bold text-[#0F172A] tabular-nums dark:text-white">
                      {formatINR(r.grandTotalInPaise, {
                        decimals: r.grandTotalInPaise % 100 === 0 ? 0 : 2,
                      })}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
        <div className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
          {summary?.totalReceipts ?? 0} receipt{(summary?.totalReceipts ?? 0) === 1 ? '' : 's'} recorded
        </div>
      </Card>

      {/* ==================== DESKTOP EXECUTIVE BENTO COCKPIT ==================== */}
      {/* Row 1: 4-Column Executive KPI Strip */}
      <div className="hidden gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-4">
        <Card
          onClick={() => navigate('/receipts')}
          className="group relative cursor-pointer overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-5 transition-all hover:-translate-y-0.5 hover:border-[#C6A75E]/60 hover:shadow-md dark:border-slate-800/90 dark:bg-[#0D131F] dark:hover:border-[#F5D76E]/50"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#C6A75E] via-[#F5D76E] to-transparent opacity-80" />
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total Sales
              </span>
              {loadingSummary ? (
                <Skeleton className="mt-2 h-8 w-32" />
              ) : (
                <div className="mt-1.5 text-[28px] font-bold leading-none tracking-tight text-[#0F172A] tabular-nums dark:text-white">
                  {formatINR(totalSalesPaise, { decimals: totalSalesPaise % 100 === 0 ? 0 : 2 })}
                </div>
              )}
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#C6A75E]/15 text-[#9A7B32] dark:bg-[#F5D76E]/12 dark:text-[#F5D76E]">
              <Coins className="h-5 w-5" strokeWidth={1.8} />
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] dark:border-slate-800/80">
            <span className="text-slate-500 dark:text-slate-400">
              Today:{' '}
              <strong className="font-semibold text-slate-700 tabular-nums dark:text-slate-200">
                {formatINR(summary?.todaySalesInPaise ?? 0, {
                  decimals: (summary?.todaySalesInPaise ?? 0) % 100 === 0 ? 0 : 2,
                })}
              </strong>
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#C6A75E]" />
          </div>
        </Card>

        <Card
          onClick={() => navigate('/payments')}
          className="group relative cursor-pointer overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-5 transition-all hover:-translate-y-0.5 hover:border-emerald-500/50 hover:shadow-md dark:border-slate-800/90 dark:bg-[#0D131F] dark:hover:border-emerald-500/40"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-emerald-500 via-emerald-300 to-transparent opacity-80" />
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Received Money
              </span>
              {loadingSummary ? (
                <Skeleton className="mt-2 h-8 w-32" />
              ) : (
                <div className="mt-1.5 text-[28px] font-bold leading-none tracking-tight text-emerald-600 tabular-nums dark:text-emerald-400">
                  {formatINR(totalReceivedPaise, { decimals: totalReceivedPaise % 100 === 0 ? 0 : 2 })}
                </div>
              )}
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Wallet className="h-5 w-5" strokeWidth={1.8} />
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] dark:border-slate-800/80">
            <span className="text-slate-500 dark:text-slate-400">
              Today:{' '}
              <strong className="font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                {formatINR(summary?.todayReceivedInPaise ?? 0, {
                  decimals: (summary?.todayReceivedInPaise ?? 0) % 100 === 0 ? 0 : 2,
                })}
              </strong>
            </span>
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
              {Math.round(collectionPct)}% collected
            </span>
          </div>
        </Card>

        <Card
          onClick={() => navigate('/dues')}
          className="group relative cursor-pointer overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-5 transition-all hover:-translate-y-0.5 hover:border-amber-500/50 hover:shadow-md dark:border-slate-800/90 dark:bg-[#0D131F] dark:hover:border-amber-500/40"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-amber-500 via-amber-300 to-transparent opacity-80" />
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Outstanding Dues
              </span>
              {loadingSummary ? (
                <Skeleton className="mt-2 h-8 w-32" />
              ) : (
                <div className="mt-1.5 text-[28px] font-bold leading-none tracking-tight text-amber-600 tabular-nums dark:text-amber-400">
                  {formatINR(cohortOutstandingPaise, { decimals: cohortOutstandingPaise % 100 === 0 ? 0 : 2 })}
                </div>
              )}
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
              <Hourglass className="h-5 w-5" strokeWidth={1.8} />
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] dark:border-slate-800/80">
            <span className="text-slate-500 dark:text-slate-400">
              All-time dues:{' '}
              <strong className="font-semibold text-amber-600 tabular-nums dark:text-amber-400">
                {formatINR(totalOutstandingPaise, {
                  decimals: totalOutstandingPaise % 100 === 0 ? 0 : 2,
                })}
              </strong>
            </span>
            <span className="text-slate-500 tabular-nums dark:text-slate-400">
              {(summary?.unpaidReceiptsCount ?? 0) + (summary?.partiallyPaidReceiptsCount ?? 0)} open
            </span>
          </div>
        </Card>

        <Card
          onClick={() => navigate('/receipts')}
          className="group relative cursor-pointer overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-5 transition-all hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md dark:border-slate-800/90 dark:bg-[#0D131F] dark:hover:border-slate-600"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-slate-400 via-slate-300 to-transparent opacity-60 dark:from-slate-500 dark:via-slate-600" />
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total Receipts
              </span>
              {loadingSummary ? (
                <Skeleton className="mt-2 h-8 w-20" />
              ) : (
                <div className="mt-1.5 text-[28px] font-bold leading-none tracking-tight text-[#0F172A] tabular-nums dark:text-white">
                  {summary?.totalReceipts ?? 0}
                </div>
              )}
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <ReceiptText className="h-5 w-5" strokeWidth={1.8} />
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] dark:border-slate-800/80">
            <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
              <Users className="h-3 w-3" />
              <strong className="font-semibold text-slate-700 tabular-nums dark:text-slate-200">
                {summary?.totalCustomers ?? 0}
              </strong>{' '}
              customers
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3 w-3" />
              {summary?.paidReceiptsCount ?? 0} paid
            </span>
          </div>
        </Card>
      </div>

      {/* Row 2: 12-Column Analytics Bento (Revenue Performance + Collection Health) */}
      <div className="hidden gap-4 sm:grid lg:grid-cols-12">
        <Card className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F] lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-[#0F172A] dark:text-white">
                Revenue Performance
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {granularity === 'monthly' ? 'Monthly' : 'Daily'} billed sales vs actual collections (INR)
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="hidden items-center gap-4 text-[11px] text-slate-600 dark:text-slate-300 xl:flex">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-[#E5C365] dark:bg-[#F5D76E]" />
                  Billed Sales
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-emerald-500 dark:bg-[#6CE07A]" />
                  Received Money
                </span>
              </div>
              <div className="flex gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-900/80">
                {(['monthly', 'daily'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGranularity(g)}
                    className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition ${
                      granularity === g
                        ? 'bg-white text-[#0F172A] shadow-sm dark:bg-[#1E293B] dark:text-[#F5D76E]'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {trendChartData.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-8">
              <EmptyState
                icon={TrendingUp}
                title="No billing activity in this period"
                description="Finalize receipts or record payments to populate your revenue chart."
              />
            </div>
          ) : (
            <>
              <div className="h-[290px] w-full flex-1">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={trendChartData}
                    barGap={8}
                    barCategoryGap="28%"
                    margin={{ top: 24, right: 12, left: 0, bottom: 2 }}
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
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      width={52}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(148, 163, 184, 0.06)' }}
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
                        name,
                      ]}
                    />
                    <Bar
                      dataKey="Total sales"
                      name="Billed Sales"
                      fill="#E5C365"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={46}
                    >
                      {trendChartData.length <= 10 && (
                        <LabelList
                          dataKey="Total sales"
                          position="top"
                          className="fill-slate-700 dark:fill-slate-200"
                          formatter={(v: number) =>
                            v > 0 ? `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : ''
                          }
                          style={{ fontSize: 11, fontWeight: 600 }}
                        />
                      )}
                    </Bar>
                    <Bar
                      dataKey="Received money"
                      name="Received Money"
                      fill="#34D399"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={46}
                    >
                      {trendChartData.length <= 10 && (
                        <LabelList
                          dataKey="Received money"
                          position="top"
                          className="fill-slate-700 dark:fill-slate-200"
                          formatter={(v: number) =>
                            v > 0 ? `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : ''
                          }
                          style={{ fontSize: 11, fontWeight: 600 }}
                        />
                      )}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 flex items-center justify-center gap-6 text-xs text-slate-600 dark:text-slate-300 xl:hidden">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-[#E5C365]" />
                  <span>Billed Sales</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-[#34D399]" />
                  <span>Received Money</span>
                </div>
              </div>
            </>
          )}
        </Card>

        <Card className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F] lg:col-span-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-[#0F172A] dark:text-white">
                Collection Health
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Selected receipt cohort
              </p>
            </div>
            <Link
              to="/dues"
              className="text-xs font-medium text-[#9A7B32] hover:underline dark:text-[#F5D76E]"
            >
              Manage dues
            </Link>
          </div>

          <div className="my-4 flex flex-col items-center">
            <div className="relative h-[168px] w-[168px] shrink-0 select-none">
              <div className="pointer-events-none absolute inset-0 z-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-bold tracking-tight text-[#0F172A] tabular-nums dark:text-white">
                  {Math.round(collectionPct)}%
                </span>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Collected
                </span>
              </div>
              <div className="relative z-10 h-full w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart style={{ outline: 'none' }}>
                    <Pie
                      data={
                        donutHasData
                          ? [
                              { name: 'Received', value: donutCollected, color: '#34D399' },
                              { name: 'Due', value: donutDue, color: '#F59E0B' },
                            ]
                          : [{ name: 'No data', value: 1, color: '#334155' }]
                      }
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
                      {(donutHasData
                        ? [
                            { name: 'Received', value: donutCollected, color: '#34D399' },
                            { name: 'Due', value: donutDue, color: '#F59E0B' },
                          ]
                        : [{ name: 'No data', value: 1, color: '#334155' }]
                      ).map((entry) => (
                        <Cell key={entry.name} fill={entry.color} stroke="none" style={{ outline: 'none' }} />
                      ))}
                    </Pie>
                    {donutHasData && (
                      <Tooltip
                        wrapperStyle={{ zIndex: 40, outline: 'none', pointerEvents: 'none' }}
                        contentStyle={{
                          backgroundColor: '#0F172A',
                          border: '1px solid #475569',
                          borderRadius: '10px',
                          padding: '8px 12px',
                          fontSize: '12px',
                          color: '#F8FAFC',
                          boxShadow: '0 12px 28px -6px rgba(0, 0, 0, 0.6)',
                        }}
                        itemStyle={{ color: '#F8FAFC', fontWeight: 600, padding: 0 }}
                        labelStyle={{ color: '#CBD5E1', marginBottom: '2px' }}
                        formatter={(val: number) => formatINR(val)}
                      />
                    )}
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="mt-4 w-full space-y-2.5 text-xs">
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-900/60">
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  Received
                </span>
                <span className="font-semibold text-[#0F172A] tabular-nums dark:text-white">
                  {formatINR(cohortCollectedPaise, {
                    decimals: cohortCollectedPaise % 100 === 0 ? 0 : 2,
                  })}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-900/60">
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="h-2 w-2 rounded-full bg-amber-500" />
                  Pending Due
                </span>
                <span className="font-semibold text-[#0F172A] tabular-nums dark:text-white">
                  {formatINR(cohortOutstandingPaise, {
                    decimals: cohortOutstandingPaise % 100 === 0 ? 0 : 2,
                  })}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-center text-xs dark:border-slate-800/80">
            <button
              type="button"
              onClick={() => navigate('/receipts?paymentStatus=PAID')}
              className="rounded-lg bg-emerald-500/8 py-2 transition hover:bg-emerald-500/15"
            >
              <div className="text-base font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                {summary?.paidReceiptsCount ?? 0}
              </div>
              <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                Paid
              </div>
            </button>
            <button
              type="button"
              onClick={() => navigate('/receipts?paymentStatus=PARTIALLY_PAID')}
              className="rounded-lg bg-amber-500/8 py-2 transition hover:bg-amber-500/15"
            >
              <div className="text-base font-bold text-amber-600 tabular-nums dark:text-amber-400">
                {summary?.partiallyPaidReceiptsCount ?? 0}
              </div>
              <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                Partial
              </div>
            </button>
            <button
              type="button"
              onClick={() => navigate('/receipts?paymentStatus=UNPAID')}
              className="rounded-lg bg-red-500/8 py-2 transition hover:bg-red-500/15"
            >
              <div className="text-base font-bold text-red-600 tabular-nums dark:text-red-400">
                {summary?.unpaidReceiptsCount ?? 0}
              </div>
              <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                Unpaid
              </div>
            </button>
          </div>
        </Card>
      </div>

      {/* Row 2.5: Cumulative Business Progress Graph (Desktop & Mobile) */}
      <Card className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F] sm:p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#C6A75E] dark:text-[#F5D76E]" />
              <h2 className="text-sm font-semibold tracking-tight text-[#0F172A] dark:text-white sm:text-base">
                Business Progress
              </h2>
              <span className="rounded-full border border-[#C6A75E]/30 bg-[#C6A75E]/10 px-2 py-0.5 text-[10px] font-medium text-[#8A6D29] dark:text-[#F5D76E]">
                {progressPeriodLabel}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {progressMode === 'revenue'
                ? 'Cumulative billed sales vs cumulative collections growth (INR)'
                : 'Cumulative receipts completed over time'}
            </p>
          </div>
          <div className="flex gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-900/80">
            <button
              type="button"
              onClick={() => setProgressMode('revenue')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition sm:px-3 sm:text-xs ${
                progressMode === 'revenue'
                  ? 'bg-white text-[#0F172A] shadow-sm dark:bg-[#1E293B] dark:text-[#F5D76E]'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Revenue
            </button>
            <button
              type="button"
              onClick={() => setProgressMode('receipts')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition sm:px-3 sm:text-xs ${
                progressMode === 'receipts'
                  ? 'bg-white text-[#0F172A] shadow-sm dark:bg-[#1E293B] dark:text-[#F5D76E]'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Receipts
            </button>
          </div>
        </div>

        {/* Compact Live Summary Strip */}
        <div className="mb-3 grid grid-cols-3 gap-2 text-xs sm:gap-3">
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2 dark:border-slate-800/80 dark:bg-slate-900/60">
            <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Peak
            </div>
            <div className="mt-0.5 truncate text-xs font-bold text-[#0F172A] tabular-nums dark:text-white sm:text-sm">
              {peakPoint && peakPoint.salesInPaise > 0
                ? formatINR(peakPoint.salesInPaise, {
                    decimals: peakPoint.salesInPaise % 100 === 0 ? 0 : 2,
                  })
                : '₹0'}
            </div>
            {peakPoint && peakPoint.salesInPaise > 0 && (
              <div className="truncate text-[10px] text-slate-400">{peakPoint.label}</div>
            )}
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2 dark:border-slate-800/80 dark:bg-slate-900/60">
            <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Average
            </div>
            <div className="mt-0.5 truncate text-xs font-bold text-[#0F172A] tabular-nums dark:text-white sm:text-sm">
              {formatINR(avgProgressPaise, { decimals: avgProgressPaise % 100 === 0 ? 0 : 2 })}
            </div>
            <div className="truncate text-[10px] text-slate-400">
              {rawProgressSource.length} active {granularity === 'monthly' && !needsFallbackProgress ? 'mo' : 'day'}
              {rawProgressSource.length === 1 ? '' : 's'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2 dark:border-slate-800/80 dark:bg-slate-900/60">
            <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Collection Pace
            </div>
            <div className="mt-0.5 text-xs font-bold text-emerald-600 tabular-nums dark:text-emerald-400 sm:text-sm">
              {progressPacePct}%
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-300 transition-all duration-500"
                style={{ width: `${progressPacePct}%` }}
              />
            </div>
          </div>
        </div>

        {progressChartData.length === 0 ? (
          <div className="py-8">
            <EmptyState
              icon={TrendingUp}
              title="No progress data yet"
              description="Create and finalize receipts to visualize your business growth curve."
            />
          </div>
        ) : (
          <>
            <div className="h-[220px] w-full sm:h-[250px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={progressChartData}
                  margin={{ top: 10, right: 12, left: 0, bottom: 2 }}
                >
                  <defs>
                    <linearGradient id="srProgressGold" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F5D76E" stopOpacity={0.38} />
                      <stop offset="95%" stopColor="#F5D76E" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="srProgressGreen" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#34D399" stopOpacity={0.34} />
                      <stop offset="95%" stopColor="#34D399" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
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
                    tick={{ fontSize: 11, fill: '#94A3B8' }}
                    dy={4}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={
                      progressMode === 'revenue' ? formatCompactINR : (v: number) => String(Math.round(v))
                    }
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    width={progressMode === 'revenue' ? 52 : 36}
                  />
                  <Tooltip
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
                    formatter={(val: number, name: string) =>
                      progressMode === 'revenue'
                        ? [`₹${val.toLocaleString('en-IN')}`, name]
                        : [val.toLocaleString('en-IN'), name]
                    }
                  />
                  {progressMode === 'revenue' ? (
                    <>
                      <Area
                        type="monotone"
                        dataKey="cumulativeSales"
                        name="Cumulative Sales"
                        stroke="#F5D76E"
                        strokeWidth={2.5}
                        fill="url(#srProgressGold)"
                        activeDot={{ r: 4, fill: '#F5D76E', stroke: '#0B121E', strokeWidth: 2 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="cumulativeReceived"
                        name="Cumulative Received"
                        stroke="#34D399"
                        strokeWidth={2.5}
                        fill="url(#srProgressGreen)"
                        activeDot={{ r: 4, fill: '#34D399', stroke: '#0B121E', strokeWidth: 2 }}
                      />
                    </>
                  ) : (
                    <Area
                      type="monotone"
                      dataKey="cumulativeReceipts"
                      name="Cumulative Receipts"
                      stroke="#F5D76E"
                      strokeWidth={2.5}
                      fill="url(#srProgressGold)"
                      activeDot={{ r: 4, fill: '#F5D76E', stroke: '#0B121E', strokeWidth: 2 }}
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-5 text-[11px] text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#F5D76E]" />
                <span>
                  {progressMode === 'revenue' ? 'Cumulative Sales' : 'Cumulative Receipts'}
                </span>
              </div>
              {progressMode === 'revenue' && (
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#34D399]" />
                  <span>Cumulative Received</span>
                </div>
              )}
            </div>
          </>
        )}
      </Card>

      {/* Row 3: 12-Column Operational Bento (Recent Receipts + Insights Stack) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="hidden overflow-hidden rounded-2xl border border-slate-200/90 bg-white dark:border-slate-800/90 dark:bg-[#0D131F] sm:block lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-3.5 dark:border-slate-800/80">
            <div className="flex items-center gap-2">
              <ReceiptText className="h-4 w-4 text-[#C6A75E] dark:text-[#F5D76E]" />
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                Recent Receipts
              </h3>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 tabular-nums dark:bg-slate-800 dark:text-slate-300">
                {(recent?.recentReceipts ?? []).length}
              </span>
            </div>
            <Link
              to="/receipts"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#9A7B32] hover:underline dark:text-[#F5D76E]"
            >
              View all <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-2.5">Receipt #</th>
                  <th className="px-4 py-2.5">Customer</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                  <th className="px-4 py-2.5 text-right">Due</th>
                  <th className="px-5 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {(recent?.recentReceipts ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-slate-400">
                      No finalized receipts yet.
                    </td>
                  </tr>
                ) : (
                  recent.recentReceipts.map((r: any) => (
                    <tr
                      key={r.id}
                      onClick={() => navigate(`/receipts?search=${encodeURIComponent(r.receiptNumber)}`)}
                      className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                        {r.receiptNumber}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {r.customerName}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {r.finalizedAt ? formatDisplayDateTime(r.finalizedAt) : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#0F172A] dark:text-white">
                        {formatINR(r.grandTotalInPaise)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-amber-600 dark:text-amber-400">
                        {r.dueAmountInPaise > 0 ? formatINR(r.dueAmountInPaise) : '—'}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <StatusBadge status={r.paymentStatus} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-4 lg:col-span-5">
          {/* Category / Item Sales Breakdown */}
          <Card className="hidden rounded-2xl border border-slate-200/90 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F] sm:block">
            <div className="mb-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#C6A75E] dark:text-[#F5D76E]" />
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Sales by Item Group
                </h3>
              </div>
              <Link
                to="/items"
                className="text-xs font-medium text-[#9A7B32] hover:underline dark:text-[#F5D76E]"
              >
                Manage
              </Link>
            </div>
            {categoryRows.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">No item sales yet.</p>
            ) : (
              <div className="space-y-3">
                {categoryRows.slice(0, 5).map((c) => {
                  const widthPct = Math.max(3, Math.round((c.salesInPaise / maxCategorySales) * 100));
                  return (
                    <div key={c.id}>
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="truncate pr-2 font-medium text-slate-700 dark:text-slate-200">
                          {c.name}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums text-[#0F172A] dark:text-white">
                          {formatINR(c.salesInPaise, {
                            decimals: c.salesInPaise % 100 === 0 ? 0 : 2,
                          })}
                        </span>
                      </div>
                      <div className="h-[6px] w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#C6A75E] to-[#F5D76E] transition-all duration-500"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Payment Methods + Top Dues side-by-side on desktop */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <Card className="rounded-2xl border border-slate-200/90 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F]">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Payment Methods
                </h3>
                <CreditCard className="h-3.5 w-3.5 text-slate-400" />
              </div>
              {(payOverview?.methods ?? []).length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-400">No payments yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {payOverview.methods.map((m: any, idx: number) => {
                    const max = Math.max(...payOverview.methods.map((x: any) => x.amountInPaise), 1);
                    const pct = Math.max(5, Math.round((m.amountInPaise / max) * 100));
                    return (
                      <div key={m.method}>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {m.method.replace('_', ' ')} ({m.count})
                          </span>
                          <span className="font-semibold tabular-nums">
                            {formatINR(m.amountInPaise, {
                              decimals: m.amountInPaise % 100 === 0 ? 0 : 2,
                            })}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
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

            <Card className="rounded-2xl border border-slate-200/90 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F]">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Top Pending Dues
                </h3>
                <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
              </div>
              {(outstandingData?.topOutstandingCustomers ?? []).length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-400">All dues settled.</p>
              ) : (
                <div className="space-y-2">
                  {outstandingData.topOutstandingCustomers.slice(0, 4).map((d: any, i: number) => (
                    <div
                      key={d.customerId ?? i}
                      onClick={() => navigate('/dues')}
                      className="flex cursor-pointer items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs transition hover:bg-slate-100 dark:bg-slate-900/60 dark:hover:bg-slate-800/60"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                          {d.name}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {d.receiptCount} open
                        </div>
                      </div>
                      <span className="shrink-0 font-semibold text-amber-600 tabular-nums dark:text-amber-400">
                        {formatINR(d.dueInPaise, {
                          decimals: d.dueInPaise % 100 === 0 ? 0 : 2,
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      </div>

    </div>
  );
}
