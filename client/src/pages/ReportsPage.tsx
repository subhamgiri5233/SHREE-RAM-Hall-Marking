import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Download, Printer } from 'lucide-react';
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
import { Button, Card, EmptyState, PageHeader, Select } from '@/components/ui';

const REPORT_TABS = [
  { key: 'sales', label: 'Sales' },
  { key: 'collections', label: 'Collections' },
  { key: 'categories', label: 'Categories' },
  { key: 'services', label: 'Services' },
  { key: 'customers', label: 'Customers' },
  { key: 'employees', label: 'Employees' },
  { key: 'dues', label: 'Dues' },
] as const;

type ReportKey = (typeof REPORT_TABS)[number]['key'];

export function ReportsPage() {
  const { can, isOwner } = useAuth();
  const [tab, setTab] = useState<ReportKey>('sales');
  const [period, setPeriod] = useState<DashboardPeriodPreset>('THIS_MONTH');

  const { data, isLoading } = useQuery({
    queryKey: ['report', tab, period],
    queryFn: async () => (await api.get(`/reports/${tab}?period=${period}`)).data.data,
  });

  const exportCsv = async () => {
    try {
      const exportType = tab === 'collections' || tab === 'dues' ? tab : 'sales';
      const res = await api.get(`/reports/export?type=${exportType}&period=${period}`, {
        responseType: 'blob',
      });
      triggerBlobDownload(res.data, `srhm-${exportType}-${period.toLowerCase()}.csv`);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const rows = (data?.rows ?? []) as any[];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Reports & Business Analytics"
        subtitle="Sales represent billed revenue, not profit. Export CSV files are formula-injection protected."
        actions={
          <>
            <Select
              value={period}
              onChange={(e) => setPeriod(e.target.value as DashboardPeriodPreset)}
              className="w-44"
            >
              <option value="TODAY">Today</option>
              <option value="THIS_WEEK">This Week</option>
              <option value="THIS_MONTH">This Month</option>
              <option value="LAST_MONTH">Last Month</option>
              <option value="THIS_FY">This Financial Year</option>
              <option value="ALL_TIME">All Time</option>
            </Select>
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> Print
            </Button>
            {(isOwner || can(PERMISSIONS.REPORTS_EXPORT)) && (
              <Button onClick={() => void exportCsv()}>
                <Download className="h-4 w-4" /> Export CSV
              </Button>
            )}
          </>
        }
      />

      <div className="no-print no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-[#111A2E] sm:flex-wrap">
        {REPORT_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === t.key
                ? 'bg-[#0F172A] text-white dark:bg-[#C6A75E] dark:text-[#0F172A]'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {data?.allocationNote && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
          {data.allocationNote}
        </div>
      )}

      {data?.summary && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {tab === 'sales' && (
            <>
              <Card className="p-3.5"><div className="text-[11px] text-slate-500">Receipts</div><div className="text-lg font-bold tabular-nums">{data.summary.count}</div></Card>
              <Card className="p-3.5"><div className="text-[11px] text-slate-500">Grand Total (Sales)</div><div className="text-lg font-bold tabular-nums">{formatINR(data.summary.grandTotalInPaise)}</div></Card>
              <Card className="p-3.5"><div className="text-[11px] text-slate-500">Paid Against Cohort</div><div className="text-lg font-bold text-[#16A34A] tabular-nums">{formatINR(data.summary.paidInPaise)}</div></Card>
              <Card className="p-3.5"><div className="text-[11px] text-slate-500">Cohort Due</div><div className="text-lg font-bold text-[#D97706] tabular-nums">{formatINR(data.summary.dueInPaise)}</div></Card>
            </>
          )}
          {tab === 'collections' && (
            <>
              <Card className="p-3.5"><div className="text-[11px] text-slate-500">Transactions</div><div className="text-lg font-bold tabular-nums">{data.summary.count}</div></Card>
              <Card className="p-3.5"><div className="text-[11px] text-slate-500">Net Collected</div><div className="text-lg font-bold text-[#16A34A] tabular-nums">{formatINR(data.summary.netCollectedInPaise)}</div></Card>
              <Card className="p-3.5"><div className="text-[11px] text-slate-500">Refunded / Reversed</div><div className="text-lg font-bold text-[#DC2626] tabular-nums">{formatINR(data.summary.totalRefundedInPaise)}</div></Card>
            </>
          )}
        </div>
      )}

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-400">Generating report...</div>
        ) : rows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={BarChart3}
              title="No report rows"
              description="No matching records found for the selected period."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-900">
                <tr>
                  {tab === 'sales' && (
                    <>
                      <th className="px-4 py-3">Receipt #</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-4 py-3 text-right">Paid</th>
                      <th className="px-4 py-3 text-right">Due</th>
                    </>
                  )}
                  {tab === 'collections' && (
                    <>
                      <th className="px-4 py-3">Payment #</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Method</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3">Status</th>
                    </>
                  )}
                  {tab === 'categories' && (
                    <>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3 text-right">Receipts</th>
                      <th className="px-4 py-3 text-right">Line Items</th>
                      <th className="px-4 py-3 text-right">Sales</th>
                    </>
                  )}
                  {tab === 'services' && (
                    <>
                      <th className="px-4 py-3">Code</th>
                      <th className="px-4 py-3">Service</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3 text-right">Line Items</th>
                      <th className="px-4 py-3 text-right">Sales</th>
                    </>
                  )}
                  {(tab === 'customers' || tab === 'employees') && (
                    <>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3 text-right">Receipts</th>
                      <th className="px-4 py-3 text-right">Sales</th>
                      <th className="px-4 py-3 text-right">Collected</th>
                      <th className="px-4 py-3 text-right">Due</th>
                    </>
                  )}
                  {tab === 'dues' && (
                    <>
                      <th className="px-4 py-3">Receipt #</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3 text-right">Billed</th>
                      <th className="px-4 py-3 text-right">Due</th>
                      <th className="px-4 py-3 text-right">Days Open</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((r, i) => (
                  <tr key={r.id ?? r._id ?? i}>
                    {tab === 'sales' && (
                      <>
                        <td className="px-4 py-2.5 font-semibold">{r.receiptNumber}</td>
                        <td className="px-4 py-2.5">{formatDisplayDateTime(r.date)}</td>
                        <td className="px-4 py-2.5">{r.customerName}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(r.grandTotalInPaise)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-[#16A34A]">{formatINR(r.paidAmountInPaise)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-[#D97706]">{formatINR(r.dueAmountInPaise)}</td>
                      </>
                    )}
                    {tab === 'collections' && (
                      <>
                        <td className="px-4 py-2.5 font-mono font-semibold">{r.paymentNumber}</td>
                        <td className="px-4 py-2.5">{formatDisplayDateTime(r.date)}</td>
                        <td className="px-4 py-2.5">{r.customerName}</td>
                        <td className="px-4 py-2.5">{r.paymentMethod}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#16A34A]">{formatINR(r.amountInPaise)}</td>
                        <td className="px-4 py-2.5">{r.status}</td>
                      </>
                    )}
                    {tab === 'categories' && (
                      <>
                        <td className="px-4 py-2.5 font-medium">{r.categoryName}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{r.receiptCount}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{r.lineItemsCount}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatINR(r.salesInPaise)}</td>
                      </>
                    )}
                    {tab === 'services' && (
                      <>
                        <td className="px-4 py-2.5 font-mono">{r.serviceCode}</td>
                        <td className="px-4 py-2.5 font-medium">{r.serviceName}</td>
                        <td className="px-4 py-2.5">{r.categoryName}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{r.lineItemsCount}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatINR(r.salesInPaise)}</td>
                      </>
                    )}
                    {(tab === 'customers' || tab === 'employees') && (
                      <>
                        <td className="px-4 py-2.5 font-medium">{r.customerName || r.employeeName}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{r.receiptCount}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(r.salesInPaise)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-[#16A34A]">{formatINR(r.collectedInPaise)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-[#D97706]">{formatINR(r.dueInPaise)}</td>
                      </>
                    )}
                    {tab === 'dues' && (
                      <>
                        <td className="px-4 py-2.5 font-semibold">{r.receiptNumber}</td>
                        <td className="px-4 py-2.5">{r.customerName}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(r.grandTotalInPaise)}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#D97706]">{formatINR(r.dueAmountInPaise)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{r.outstandingDays}d</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
