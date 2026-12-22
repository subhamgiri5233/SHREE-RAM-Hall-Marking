import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Copy, Edit3, History, Plus, Power, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_BILLING_UNITS,
  formatDisplayDateTime,
  formatINR,
  percentToBps,
  PERMISSIONS,
  type CategoryDTO,
  type ServiceDTO,
} from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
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
  Select,
  Textarea,
} from '@/components/ui';

const EMPTY_FORM = {
  name: '',
  code: '',
  categoryId: '',
  description: '',
  priceRupees: '',
  billingUnit: 'Piece',
  minimumQuantity: 1,
  allowDecimalQuantity: false,
  taxEnabled: false,
  taxLabel: 'GST',
  taxPercent: '0',
  priceChangeReason: '',
};

export function ServicesPage() {
  const { can, isOwner } = useAuth();
  const canManage = isOwner || can(PERMISSIONS.SERVICES_MANAGE);
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceDTO | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [historySvc, setHistorySvc] = useState<ServiceDTO | null>(null);

  const { data: categories = [] } = useQuery({
    queryKey: ['categories-active'],
    queryFn: async () => (await api.get('/categories?status=active')).data.data as CategoryDTO[],
  });

  const { data: services = [], isLoading } = useQuery({
    queryKey: ['services', search, categoryFilter],
    queryFn: async () => {
      const qs = new URLSearchParams({
        ...(search ? { search } : {}),
        ...(categoryFilter ? { categoryId: categoryFilter } : {}),
      }).toString();
      return (await api.get(`/services?${qs}`)).data.data as ServiceDTO[];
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
    setForm({ ...EMPTY_FORM, categoryId: categories[0]?.id ?? '' });
    setModalOpen(true);
  };

  const openEdit = (svc: ServiceDTO) => {
    setEditing(svc);
    setForm({
      name: svc.name,
      code: svc.code,
      categoryId: svc.categoryId,
      description: svc.description,
      priceRupees: paiseToRupeesInput(svc.priceInPaise),
      billingUnit: svc.billingUnit,
      minimumQuantity: svc.minimumQuantity,
      allowDecimalQuantity: svc.allowDecimalQuantity,
      taxEnabled: svc.taxConfiguration?.enabled ?? false,
      taxLabel: svc.taxConfiguration?.label ?? 'GST',
      taxPercent: String((svc.taxConfiguration?.rateBps ?? 0) / 100),
      priceChangeReason: '',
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
        categoryId: form.categoryId,
        description: form.description.trim(),
        priceInPaise: rupeesInputToPaise(form.priceRupees),
        billingUnit: form.billingUnit,
        minimumQuantity: Number(form.minimumQuantity) || 1,
        allowDecimalQuantity: form.allowDecimalQuantity,
        taxConfiguration: {
          enabled: form.taxEnabled,
          label: form.taxLabel.trim() || 'GST',
          rateBps: form.taxEnabled ? percentToBps(form.taxPercent || '0') : 0,
        },
        ...(editing && form.priceChangeReason.trim()
          ? { priceChangeReason: form.priceChangeReason.trim() }
          : {}),
      };
      if (editing) {
        await api.patch(`/services/${editing.id}`, payload);
        toast.success('Service updated.');
      } else {
        await api.post('/services', payload);
        toast.success('Service created.');
      }
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['services'] });
      queryClient.invalidateQueries({ queryKey: ['services-active'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const duplicateService = async (svc: ServiceDTO) => {
    try {
      await api.post(`/services/${svc.id}/duplicate`);
      toast.success('Service duplicated.');
      queryClient.invalidateQueries({ queryKey: ['services'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const toggleStatus = async (svc: ServiceDTO) => {
    try {
      await api.patch(`/services/${svc.id}/status`, { isActive: !svc.isActive });
      toast.success(svc.isActive ? 'Service disabled.' : 'Service enabled.');
      queryClient.invalidateQueries({ queryKey: ['services'] });
      queryClient.invalidateQueries({ queryKey: ['services-active'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const archiveService = async (svc: ServiceDTO) => {
    if (!window.confirm(`Archive service "${svc.name}"? Historical receipts keep their original snapshot.`)) return;
    try {
      await api.delete(`/services/${svc.id}`);
      toast.success('Service archived.');
      queryClient.invalidateQueries({ queryKey: ['services'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Services & Catalog"
        subtitle="Manage billable hallmarking services, prices, units, taxes, and price history."
        actions={
          canManage && (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> New Service
            </Button>
          )
        }
      />

      <Card className="p-3">
        <div className="flex flex-wrap gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search service name or code..."
            className="w-full sm:w-64"
          />
          <Select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="w-48"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading services...</div>
        ) : services.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Wrench}
              title="No services found"
              description="Add billable services such as HM (₹100.00), CARD (₹80.00), or HUID (₹88.50)."
              action={canManage ? <Button onClick={openCreate}>Add Service</Button> : undefined}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-900">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Service Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Unit</th>
                  <th className="px-4 py-3 text-right">Price</th>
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
                    <td className="px-4 py-3">
                      <Badge variant="navy">{s.categoryName || '—'}</Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{s.billingUnit}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {formatINR(s.priceInPaise)}
                    </td>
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
                              onClick={() => void duplicateService(s)}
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
                              title="Archive"
                              onClick={() => void archiveService(s)}
                              className="rounded p-1.5 text-red-500 hover:bg-red-50"
                            >
                              <Archive className="h-3.5 w-3.5" />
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
        )}
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Service' : 'New Service'}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Service Name *</Label>
              <Input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g., Hallmarking (HM)"
              />
            </div>
            <div>
              <Label>Service Code *</Label>
              <Input
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                placeholder="e.g., HM"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Category *</Label>
              <Select
                required
                value={form.categoryId}
                onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
              >
                <option value="">Select category...</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Billing Unit *</Label>
              <Input
                list="billing-units"
                required
                value={form.billingUnit}
                onChange={(e) => setForm({ ...form, billingUnit: e.target.value })}
              />
              <datalist id="billing-units">
                {DEFAULT_BILLING_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Default Unit Price (₹) *</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.priceRupees}
                onChange={(e) => setForm({ ...form, priceRupees: e.target.value })}
              />
            </div>
            <div>
              <Label>Minimum Quantity</Label>
              <Input
                type="number"
                step="0.001"
                min="0.001"
                value={form.minimumQuantity}
                onChange={(e) => setForm({ ...form, minimumQuantity: Number(e.target.value) })}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={form.allowDecimalQuantity}
              onChange={(e) => setForm({ ...form, allowDecimalQuantity: e.target.checked })}
            />
            Allow decimal quantities (e.g., weight in grams)
          </label>
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={form.taxEnabled}
                onChange={(e) => setForm({ ...form, taxEnabled: e.target.checked })}
              />
              Enable service-specific tax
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
          {editing && (
            <div>
              <Label>Reason for price change (optional)</Label>
              <Input
                value={form.priceChangeReason}
                onChange={(e) => setForm({ ...form, priceChangeReason: e.target.value })}
              />
            </div>
          )}
          <div>
            <Label>Description</Label>
            <Textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={submitting}>
              {editing ? 'Save Changes' : 'Create Service'}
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
                    {h.reason} · by {h.changedByName}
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
