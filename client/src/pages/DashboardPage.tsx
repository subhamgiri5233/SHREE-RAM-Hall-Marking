import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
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
  Calendar,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  CreditCard,
  FilePlus2,
  FileText,
  Hourglass,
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
    <div className="space-y-4 pb-6 sm:space-y-7">
      {/* Header Row — exact compact single-line mobile bar matching reference */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center justify-between gap-2 sm:block">
          <h1 className="truncate text-lg font-bold tracking-tight text-[#0F172A] dark:text-white sm:text-xl sm:font-semibold">
            Business Overview
          </h1>
          <p className="mt-0.5 hidden text-xs text-slate-500 dark:text-slate-400 sm:block">
            Live data from MongoDB · {summary?.period?.timeZone || 'Asia/Kolkata'} · Indian FY (Apr 1 – Mar 31)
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

        {/* Desktop filter controls */}
        <div className="hidden sm:flex sm:flex-wrap sm:items-center sm:gap-2">
          <div className="relative flex items-center">
            <Calendar className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
            <Select
              value={period}
              onChange={(e) => setPeriod(e.target.value as DashboardPeriodPreset)}
              className="h-8 w-40 pl-8 text-xs font-medium"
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
                className="h-8 w-32 text-xs"
              />
              <span className="shrink-0 text-xs text-slate-400">to</span>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-8 w-32 text-xs"
              />
            </div>
          )}
          <Select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="h-8 w-36 text-xs"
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
            className="h-8 w-32 text-xs"
          >
            <option value="">All Methods</option>
            <option value="CASH">Cash</option>
            <option value="UPI">UPI</option>
            <option value="CARD">Card</option>
            <option value="BANK_TRANSFER">Bank</option>
          </Select>
          <Link to="/receipts/new">
            <Button size="sm" variant="gold">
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
                  {formatINR(totalOutstandingPaise, { decimals: totalOutstandingPaise % 100 === 0 ? 0 : 2 })}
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

      {/* Desktop Primary 2x2 KPI Grid */}
      <div className="hidden sm:grid sm:grid-cols-2 sm:gap-4">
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

      {/* Sales and collections — Grouped Bar Chart (desktop) */}
      <section className="hidden space-y-3 border-t border-slate-200 pt-6 dark:border-slate-800/80 sm:block">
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

      {/* Payment overview — Donut with center % + right legend (desktop) */}
      <section className="hidden space-y-3 border-t border-slate-200 pt-6 dark:border-slate-800/80 sm:block">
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
        <Card className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D111A] sm:block xl:col-span-2">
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
