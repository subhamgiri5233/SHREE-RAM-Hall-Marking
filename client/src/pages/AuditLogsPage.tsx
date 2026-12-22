import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatDisplayDateTime } from '@shree-ram/shared';
import { api } from '@/lib/api';
import { Badge, Button, Card, Input, PageHeader } from '@/components/ui';

export function AuditLogsPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const { data, isLoading } = useQuery({
    queryKey: ['audit-logs', search, page],
    queryFn: async () =>
      (await api.get(`/audit-logs?page=${page}&limit=30&search=${encodeURIComponent(search)}`)).data,
  });

  const logs = (data?.data ?? []) as any[];
  const meta = data?.meta;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Security & Financial Audit Logs"
        subtitle="Tamper-evident record of authentication events, price changes, voids, refunds, and permission updates."
      />
      <Card className="p-3">
        <Input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search action, entity, user..."
          className="w-full sm:w-80"
        />
      </Card>
      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading audit logs...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-900">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">
                      {formatDisplayDateTime(l.timestamp)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">
                      {l.userSnapshot || 'system'}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge variant={l.action.includes('FAIL') || l.action.includes('VOID') || l.action.includes('REUSE') ? 'danger' : 'navy'}>
                        {l.action}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                      {l.entityType} {l.entityId ? `· ${l.entityId.slice(-6)}` : ''}
                    </td>
                    <td className="max-w-sm truncate px-4 py-2.5 font-mono text-[10px] text-slate-500">
                      {JSON.stringify(l.sanitizedChanges)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {meta && meta.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs">
            <span>Page {meta.page} of {meta.totalPages}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <Button size="sm" variant="secondary" disabled={page >= meta.totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
