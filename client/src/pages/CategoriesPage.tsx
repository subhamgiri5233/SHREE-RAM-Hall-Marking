import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Edit3, FolderKanban, Plus, Power } from 'lucide-react';
import { toast } from 'sonner';
import { PERMISSIONS, type CategoryDTO } from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { api } from '@/lib/api';
import { getApiErrorMessage } from '@/lib/utils';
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
  description: '',
  parentCategoryId: '',
  color: '#0F172A',
  displayOrder: 0,
};

export function CategoriesPage() {
  const { can, isOwner } = useAuth();
  const canManage = isOwner || can(PERMISSIONS.CATEGORIES_MANAGE);
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryDTO | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);

  const { data: categories = [], isLoading } = useQuery({
    queryKey: ['categories', search, statusFilter],
    queryFn: async () => {
      const qs = new URLSearchParams({
        ...(search ? { search } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      }).toString();
      return (await api.get(`/categories?${qs}`)).data.data as CategoryDTO[];
    },
  });

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (cat: CategoryDTO) => {
    setEditing(cat);
    setForm({
      name: cat.name,
      code: cat.code,
      description: cat.description,
      parentCategoryId: cat.parentCategoryId ?? '',
      color: cat.color,
      displayOrder: cat.displayOrder,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        code: form.code.toUpperCase().trim(),
        parentCategoryId: form.parentCategoryId || null,
        displayOrder: Number(form.displayOrder) || 0,
      };
      if (editing) {
        await api.patch(`/categories/${editing.id}`, payload);
        toast.success('Category updated.');
      } else {
        await api.post('/categories', payload);
        toast.success('Category created.');
      }
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      queryClient.invalidateQueries({ queryKey: ['categories-active'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const toggleStatus = async (cat: CategoryDTO) => {
    try {
      await api.patch(`/categories/${cat.id}/status`, { isActive: !cat.isActive });
      toast.success(cat.isActive ? 'Category disabled.' : 'Category enabled.');
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      queryClient.invalidateQueries({ queryKey: ['categories-active'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const archiveCategory = async (cat: CategoryDTO) => {
    if (!window.confirm(`Archive category "${cat.name}"? Historical receipts remain intact.`)) return;
    try {
      await api.delete(`/categories/${cat.id}`);
      toast.success('Category archived.');
      queryClient.invalidateQueries({ queryKey: ['categories'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Categories"
        subtitle="Create unlimited custom categories & subcategories without modifying source code."
        actions={
          canManage && (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> New Category
            </Button>
          )
        }
      />

      <Card className="p-3">
        <div className="flex flex-wrap gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search categories..."
            className="w-full sm:w-64"
          />
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-36">
            <option value="">All Status</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        </div>
      </Card>

      {isLoading ? (
        <div className="p-8 text-center text-sm text-slate-400">Loading categories...</div>
      ) : categories.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={FolderKanban}
            title="No categories configured"
            description="Create your first category (e.g., Hallmarking, Hallmark Card, HUID) to organize services."
            action={canManage ? <Button onClick={openCreate}>Create Category</Button> : undefined}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {categories.map((cat) => (
            <Card key={cat.id} className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className="h-9 w-9 rounded-lg"
                    style={{ backgroundColor: cat.color || '#0F172A' }}
                  />
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{cat.name}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {cat.code} {cat.parentCategoryName ? `· under ${cat.parentCategoryName}` : ''}
                    </div>
                  </div>
                </div>
                <Badge variant={cat.isActive ? 'success' : 'neutral'}>
                  {cat.isActive ? 'Active' : 'Inactive'}
                </Badge>
              </div>
              {cat.description && (
                <p className="mt-2 line-clamp-2 text-xs text-slate-500">{cat.description}</p>
              )}
              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                <span className="text-slate-500">
                  {cat.serviceCount ?? 0} service{(cat.serviceCount ?? 0) === 1 ? '' : 's'} · Order {cat.displayOrder}
                </span>
                {canManage && (
                  <div className="flex gap-1">
                    <button
                      type="button"
                      title="Edit"
                      onClick={() => openEdit(cat)}
                      className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title={cat.isActive ? 'Disable' : 'Enable'}
                      onClick={() => void toggleStatus(cat)}
                      className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                    >
                      <Power className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Archive"
                      onClick={() => void archiveCategory(cat)}
                      className="rounded p-1.5 text-red-500 hover:bg-red-50"
                    >
                      <Archive className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Category' : 'New Category'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <Label>Category Name *</Label>
            <Input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g., Hallmarking"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Code *</Label>
              <Input
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                placeholder="e.g., HM"
              />
            </div>
            <div>
              <Label>Display Order</Label>
              <Input
                type="number"
                min={0}
                value={form.displayOrder}
                onChange={(e) => setForm({ ...form, displayOrder: Number(e.target.value) })}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Parent Category</Label>
              <Select
                value={form.parentCategoryId}
                onChange={(e) => setForm({ ...form, parentCategoryId: e.target.value })}
              >
                <option value="">None (Top level)</option>
                {categories
                  .filter((c) => c.id !== editing?.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </Select>
            </div>
            <div>
              <Label>Display Color</Label>
              <Input
                type="color"
                value={form.color}
                onChange={(e) => setForm({ ...form, color: e.target.value })}
                className="h-9 p-1"
              />
            </div>
          </div>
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
              {editing ? 'Update Category' : 'Create Category'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
