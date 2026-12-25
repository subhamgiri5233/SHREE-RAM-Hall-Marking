import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Edit3, History, Layers, Plus, Power, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_BILLING_UNITS,
  formatDisplayDateTime,
  formatINR,
  percentToBps,
  PERMISSIONS,
  type ServiceDTO,
} from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { api } from '@/lib/api';
import { getApiErrorMessage, paiseToRupeesInput, rupeesInputToPaise } from '@/lib/utils';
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

const EMPTY_FORM = {
  name: '',
  code: '',
  priceRupees: '',
  billingUnit: 'Piece',
  allowDecimalQuantity: false,
  taxEnabled: false,
  taxLabel: 'GST',
  taxPercent: '0',
};

export function ServicesPage() {
  const { can, isOwner } = useAuth();
  const canManage = isOwner || can(PERMISSIONS.SERVICES_MANAGE);
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceDTO | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [historySvc, setHistorySvc] = useState<ServiceDTO | null>(null);

  const { data: services = [], isLoading } = useQuery({
    queryKey: ['services', debouncedSearch],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const qs = debouncedSearch.trim() ? `?search=${encodeURIComponent(debouncedSearch.trim())}` : '';
      return (await api.get(`/services${qs}`)).data.data as ServiceDTO[];
    },
  });

  const { data: priceHistory = [] } = useQuery({
    queryKey: ['service-price-history', historySvc?.id],
    enabled: Boolean(historySvc),
    queryFn: async () =>
      (await api.get(`/services/${historySvc!.id}/price-history`)).data.data as any[],
  });

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (svc: ServiceDTO) => {
    setEditing(svc);
    setForm({
      name: svc.name,
      code: svc.code,
      priceRupees: paiseToRupeesInput(svc.priceInPaise),
      billingUnit: svc.billingUnit,
      allowDecimalQuantity: svc.allowDecimalQuantity,
      taxEnabled: svc.taxConfiguration?.enabled ?? false,
      taxLabel: svc.taxConfiguration?.label ?? 'GST',
      taxPercent: String((svc.taxConfiguration?.rateBps ?? 0) / 100),
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        priceInPaise: rupeesInputToPaise(form.priceRupees),
        billingUnit: form.billingUnit.trim() || 'Piece',
        allowDecimalQuantity: form.allowDecimalQuantity,
        taxConfiguration: {
          enabled: form.taxEnabled,
          label: form.taxLabel.trim() || 'GST',
          rateBps: form.taxEnabled ? percentToBps(form.taxPercent || '0') : 0,
        },
      };
      if (editing) {
        await api.patch(`/services/${editing.id}`, payload);
        toast.success('Item updated.');
      } else {
        await api.post('/services', payload);
        toast.success('Item added.');
      }
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['services'] });
      queryClient.invalidateQueries({ queryKey: ['services-active'] });
      queryClient.invalidateQueries({ queryKey: ['categories-active'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const duplicateItem = async (svc: ServiceDTO) => {
    try {
      await api.post(`/services/${svc.id}/duplicate`);
      toast.success('Item duplicated.');
      queryClient.invalidateQueries({ queryKey: ['services'] });
      queryClient.invalidateQueries({ queryKey: ['services-active'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const toggleStatus = async (svc: ServiceDTO) => {
    try {
      await api.patch(`/services/${svc.id}/status`, { isActive: !svc.isActive });
      toast.success(svc.isActive ? 'Item disabled.' : 'Item enabled.');
      queryClient.invalidateQueries({ queryKey: ['services'] });
      queryClient.invalidateQueries({ queryKey: ['services-active'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const deleteItem = async (svc: ServiceDTO) => {
    if (!window.confirm(`Remove "${svc.name}" from billing items? Old receipts remain intact.`)) return;
    try {
      await api.delete(`/services/${svc.id}`);
      toast.success('Item removed.');
      queryClient.invalidateQueries({ queryKey: ['services'] });
      queryClient.invalidateQueries({ queryKey: ['services-active'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Items & Pricing"
        subtitle="One simple list for all billable hallmarking items and their rates in ₹."
        actions={
          canManage && (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> Add Item
            </Button>
          )
        }
      />

      <Card className="p-3">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search item name or code..."
          className="w-full sm:w-72"
        />
      </Card>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading items...</div>
        ) : services.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Layers}
              title="No items added yet"
              description="Add billable items like HM (₹100.00), CARD (₹80.00), or HUID (₹88.50)."
              action={canManage ? <Button onClick={openCreate}>Add Item</Button> : undefined}
            />
          </div>
        ) : (
          <>
          {/* Mobile Item Cards */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
            {services.map((s) => (
              <div key={s.id} className="space-y-2.5 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#0F172A] dark:text-slate-100">
                        {s.code}
                      </span>
                      <Badge variant={s.isActive ? 'success' : 'neutral'}>
                        {s.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <div className="mt-0.5 truncate text-sm font-medium text-slate-800 dark:text-slate-200">
                      {s.name}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Unit: {s.billingUnit}
                      {s.taxConfiguration?.enabled
                        ? ` · ${s.taxConfiguration.label} ${(s.taxConfiguration.rateBps / 100).toFixed(2)}%`
                        : ''}
                    </div>
                  </div>
                  <div className="shrink-0 text-right text-base font-bold text-[#0F172A] tabular-nums dark:text-[#C6A75E]">
                    {formatINR(s.priceInPaise)}
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-1.5">
                  <button
                    type="button"
                    title="Price History"
                    onClick={() => setHistorySvc(s)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                  >
                    <History className="h-4 w-4" />
                  </button>
                  {canManage && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => openEdit(s)}>
                        <Edit3 className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <button
                        type="button"
                        title="Duplicate"
                        onClick={() => void duplicateItem(s)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        title={s.isActive ? 'Disable' : 'Enable'}
                        onClick={() => void toggleStatus(s)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                      >
                        <Power className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        title="Delete"
                        onClick={() => void deleteItem(s)}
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
                  <th className="px-4 py-3">Item Name</th>
                  <th className="px-4 py-3 text-right">Price (₹)</th>
                  <th className="px-4 py-3">Unit</th>
                  <th className="px-4 py-3">Tax</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {services.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono font-semibold text-[#0F172A] dark:text-slate-100">
                      {s.code}
                    </td>
                    <td className="px-4 py-3 font-medium">{s.name}</td>
                    <td className="px-4 py-3 text-right text-sm font-bold text-[#0F172A] tabular-nums dark:text-[#C6A75E]">
                      {formatINR(s.priceInPaise)}
                    </td>
                    <td className="px-4 py-3 text-slate-500">{s.billingUnit}</td>
                    <td className="px-4 py-3 text-slate-500">
                      {s.taxConfiguration?.enabled
                        ? `${s.taxConfiguration.label} ${(s.taxConfiguration.rateBps / 100).toFixed(2)}%`
                        : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={s.isActive ? 'success' : 'neutral'}>
                        {s.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          title="Price History"
                          onClick={() => setHistorySvc(s)}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                        >
                          <History className="h-3.5 w-3.5" />
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              title="Edit"
                              onClick={() => openEdit(s)}
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Duplicate"
                              onClick={() => void duplicateItem(s)}
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title={s.isActive ? 'Disable' : 'Enable'}
                              onClick={() => void toggleStatus(s)}
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete"
                              onClick={() => void deleteItem(s)}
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Item' : 'Add Item'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Item Name *</Label>
              <Input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g., Hallmarking"
              />
            </div>
            <div>
              <Label>Code *</Label>
              <Input
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                placeholder="e.g., HM"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Price (₹) *</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.priceRupees}
                onChange={(e) => setForm({ ...form, priceRupees: e.target.value })}
                placeholder="100.00"
                className="font-semibold tabular-nums"
              />
            </div>
            <div>
              <Label>Billing Unit</Label>
              <Input
                list="billing-units"
                value={form.billingUnit}
                onChange={(e) => setForm({ ...form, billingUnit: e.target.value })}
                placeholder="Piece"
              />
              <datalist id="billing-units">
                {DEFAULT_BILLING_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={form.allowDecimalQuantity}
              onChange={(e) => setForm({ ...form, allowDecimalQuantity: e.target.checked })}
            />
            Allow decimal quantity (e.g., grams)
          </label>
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={form.taxEnabled}
                onChange={(e) => setForm({ ...form, taxEnabled: e.target.checked })}
              />
              Enable tax (GST)
            </label>
            {form.taxEnabled && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Input
                  value={form.taxLabel}
                  onChange={(e) => setForm({ ...form, taxLabel: e.target.value })}
                  placeholder="GST"
                />
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={form.taxPercent}
                  onChange={(e) => setForm({ ...form, taxPercent: e.target.value })}
                  placeholder="18"
                />
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={submitting}>
              {editing ? 'Save Changes' : 'Add Item'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(historySvc)}
        onClose={() => setHistorySvc(null)}
        title={`Price History — ${historySvc?.name || ''}`}
      >
        {priceHistory.length === 0 ? (
          <p className="text-xs text-slate-500">No price history recorded yet.</p>
        ) : (
          <div className="space-y-2 text-xs">
            {priceHistory.map((h) => (
              <div
                key={h.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 p-2.5 dark:border-slate-700"
              >
                <div>
                  <div className="font-medium">
                    {formatINR(h.previousPriceInPaise)} → {formatINR(h.newPriceInPaise)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {h.changedByName}
                  </div>
                </div>
                <span className="text-[11px] text-slate-400">
                  {formatDisplayDateTime(h.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
