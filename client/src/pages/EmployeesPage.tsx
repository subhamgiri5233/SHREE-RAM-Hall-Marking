import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, LogOut, Plus, Power, Shield, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_EMPLOYEE_PERMISSIONS,
  formatDisplayDateTime,
  PERMISSION_GROUPS,
  type Permission,
  type UserDTO,
} from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { api } from '@/lib/api';
import { getApiErrorMessage } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  Modal,
  PageHeader,
} from '@/components/ui';

export function EmployeesPage() {
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [permTarget, setPermTarget] = useState<UserDTO | null>(null);
  const [selectedPerms, setSelectedPerms] = useState<Permission[]>([]);
  const [resetTarget, setResetTarget] = useState<UserDTO | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<UserDTO | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    username: '',
    email: '',
    phone: '',
    password: '',
  });

  const { data: users = [], isLoading } = useQuery({
    queryKey: ['users'],
    queryFn: async () => (await api.get('/users')).data.data as UserDTO[],
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await api.post('/users', {
        ...form,
        role: 'EMPLOYEE',
        permissions: DEFAULT_EMPLOYEE_PERMISSIONS,
        mustChangePassword: true,
      });
      toast.success('Employee account created.');
      setCreateOpen(false);
      setForm({ name: '', username: '', email: '', phone: '', password: '' });
      queryClient.invalidateQueries({ queryKey: ['users'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const savePermissions = async () => {
    if (!permTarget || saving) return;
    setSaving(true);
    try {
      await api.patch(`/users/${permTarget.id}/permissions`, { permissions: selectedPerms });
      toast.success('Permissions updated and audited.');
      setPermTarget(null);
      queryClient.invalidateQueries({ queryKey: ['users'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (u: UserDTO) => {
    try {
      await api.patch(`/users/${u.id}/status`, { isActive: !u.isActive });
      toast.success(u.isActive ? 'Account disabled & sessions revoked.' : 'Account enabled.');
      queryClient.invalidateQueries({ queryKey: ['users'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || saving) return;
    setSaving(true);
    try {
      await api.post(`/users/${resetTarget.id}/reset-password`, {
        newPassword,
        mustChangePassword: true,
      });
      toast.success('Password reset and sessions revoked.');
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const revokeSessions = async (u: UserDTO) => {
    try {
      await api.post(`/users/${u.id}/revoke-sessions`);
      toast.success(`All sessions revoked for ${u.name}.`);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Employees & Permissions"
        subtitle="Owner-only access control. Every permission change is recorded in the audit log."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> Create Employee
          </Button>
        }
      />

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading accounts...</div>
        ) : (
          <>
          {/* Mobile Employee Cards */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
            {users.map((u) => (
              <div key={u.id} className="space-y-2.5 p-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-slate-900 dark:text-white">
                      {u.name}
                    </div>
                    <div className="truncate font-mono text-[11px] text-slate-500">{u.username}</div>
                    <div className="truncate text-[11px] text-slate-400">{u.email}</div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge variant={u.role === 'OWNER' ? 'gold' : 'navy'}>{u.role}</Badge>
                    <Badge variant={u.isActive ? 'success' : 'danger'}>
                      {u.isActive ? 'Active' : 'Disabled'}
                    </Badge>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    {u.lastLoginAt ? formatDisplayDateTime(u.lastLoginAt) : 'Never logged in'}
                  </span>
                  <div className="flex items-center gap-1">
                    {u.role !== 'OWNER' && (
                      <button
                        type="button"
                        title="Configure Permissions"
                        onClick={() => {
                          setPermTarget(u);
                          setSelectedPerms(u.permissions);
                        }}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 text-[#0F172A] dark:border-slate-700 dark:text-[#C6A75E]"
                      >
                        <Shield className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      title="Reset Password"
                      onClick={() => setResetTarget(u)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 text-slate-500 dark:border-slate-700 dark:text-slate-300"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Revoke All Sessions"
                      onClick={() => void revokeSessions(u)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 text-slate-500 dark:border-slate-700 dark:text-slate-300"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title={u.isActive ? 'Disable' : 'Enable'}
                      onClick={() => void toggleStatus(u)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-300 text-amber-500 dark:border-amber-800/60"
                    >
                      <Power className="h-3.5 w-3.5" />
                    </button>
                    {u.id !== currentUser?.id && (
                      <button
                        type="button"
                        title="Delete Account"
                        onClick={() => setDeleteTarget(u)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 text-red-500 dark:border-red-900/60"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-900">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Username / Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Last Login</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-semibold">{u.name}</td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-[11px]">{u.username}</div>
                      <div className="text-[10px] text-slate-400">{u.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={u.role === 'OWNER' ? 'gold' : 'navy'}>{u.role}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={u.isActive ? 'success' : 'danger'}>
                        {u.isActive ? 'Active' : 'Disabled'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {u.lastLoginAt ? formatDisplayDateTime(u.lastLoginAt) : 'Never'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        {u.role !== 'OWNER' && (
                          <button
                            type="button"
                            title="Configure Permissions"
                            onClick={() => {
                              setPermTarget(u);
                              setSelectedPerms(u.permissions);
                            }}
                            className="rounded p-1.5 text-[#0F172A] hover:bg-slate-100 dark:text-[#C6A75E]"
                          >
                            <Shield className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Reset Password"
                          onClick={() => setResetTarget(u)}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Revoke All Sessions"
                          onClick={() => void revokeSessions(u)}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title={u.isActive ? 'Disable' : 'Enable'}
                          onClick={() => void toggleStatus(u)}
                          className="rounded p-1.5 text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                        >
                          <Power className="h-3.5 w-3.5" />
                        </button>
                        {u.id !== currentUser?.id && (
                          <button
                            type="button"
                            title="Delete Account"
                            onClick={() => setDeleteTarget(u)}
                            className="rounded p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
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

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Employee Account" maxWidth="max-w-md">
        <form onSubmit={handleCreate} className="space-y-3">
          <div>
            <Label>Full Name *</Label>
            <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Username *</Label>
              <Input required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })} />
            </div>
            <div>
              <Label>Phone</Label>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
          </div>
          <div>
            <Label>Email *</Label>
            <Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div>
            <Label>Temporary Password (min 12 chars) *</Label>
            <Input type="password" minLength={12} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" disabled={saving} onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" isLoading={saving}>Create Account</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(permTarget)}
        onClose={() => setPermTarget(null)}
        title={`Permissions — ${permTarget?.name || ''}`}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          {PERMISSION_GROUPS.map((group) => (
            <div key={group.label} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <div className="mb-2 text-xs font-semibold text-slate-900 dark:text-white">{group.label}</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {group.permissions.map((perm) => {
                  const checked = selectedPerms.includes(perm.key);
                  return (
                    <label key={perm.key} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedPerms((prev) =>
                            checked ? prev.filter((p) => p !== perm.key) : [...prev, perm.key],
                          )
                        }
                      />
                      <span>{perm.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={saving} onClick={() => setPermTarget(null)}>Cancel</Button>
            <Button isLoading={saving} onClick={() => void savePermissions()}>Save Permissions</Button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(resetTarget)} onClose={() => setResetTarget(null)} title={`Reset Password — ${resetTarget?.name || ''}`} maxWidth="max-w-md">
        <form onSubmit={handleResetPassword} className="space-y-3">
          <div>
            <Label>New Password (min 12 chars)</Label>
            <Input type="password" minLength={12} required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" disabled={saving} onClick={() => setResetTarget(null)}>Cancel</Button>
            <Button type="submit" variant="danger" isLoading={saving}>Reset &amp; Revoke Sessions</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        title={`Delete Account — ${deleteTarget?.name || ''}`}
        description="This permanently removes the login account and revokes all its active sessions. Historical receipt snapshots stay preserved."
        maxWidth="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-900">
              <div><strong>Name:</strong> {deleteTarget.name}</div>
              <div><strong>Username:</strong> <span className="font-mono">{deleteTarget.username}</span></div>
              <div><strong>Role:</strong> {deleteTarget.role}</div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={deleting}
                onClick={async () => {
                  setDeleting(true);
                  try {
                    await api.delete(`/users/${deleteTarget.id}`);
                    toast.success(`Deleted account "${deleteTarget.name}".`);
                    setDeleteTarget(null);
                    queryClient.invalidateQueries({ queryKey: ['users'] });
                  } catch (err) {
                    toast.error(getApiErrorMessage(err));
                  } finally {
                    setDeleting(false);
                  }
                }}
              >
                Delete Permanently
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
