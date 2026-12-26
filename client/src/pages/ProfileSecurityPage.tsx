import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, LogOut, Monitor, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { formatDisplayDateTime } from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { api } from '@/lib/api';
import { getApiErrorMessage } from '@/lib/utils';
import { Badge, Button, Card, Input, Label, PageHeader } from '@/components/ui';

function parseDeviceLabel(uaRaw?: string): { label: string; isMobile: boolean } {
  const ua = uaRaw || '';
  const isAndroid = /Android/i.test(ua);
  const isIPhone = /iPhone/i.test(ua);
  const isIPad = /iPad/i.test(ua);
  const isWindows = /Windows/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua) && !isIPhone && !isIPad;
  const isLinux = /Linux/i.test(ua) && !isAndroid;

  const isMobile = isAndroid || isIPhone || isIPad || /Mobile/i.test(ua);

  const device = isIPhone
    ? 'iPhone'
    : isIPad
      ? 'iPad'
      : isAndroid
        ? 'Android Phone'
        : isWindows
          ? 'Windows PC'
          : isMac
            ? 'Mac'
            : isLinux
              ? 'Linux PC'
              : isMobile
                ? 'Mobile Device'
                : 'Desktop Device';

  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /OPR\//i.test(ua)
      ? 'Opera'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Chrome\//i.test(ua)
          ? 'Chrome'
          : /Safari\//i.test(ua)
            ? 'Safari'
            : 'Browser';

  return { label: `${device} · ${browser}`, isMobile };
}

export function ProfileSecurityPage({ securityTab = false }: { securityTab?: boolean }) {
  const { user, isOwner, logout, refreshProfile } = useAuth();
  const queryClient = useQueryClient();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [totpSetup, setTotpSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disablePass, setDisablePass] = useState('');
  const [loggingOutAll, setLoggingOutAll] = useState(false);

  const { data: sessions = [] } = useQuery({
    queryKey: ['my-sessions'],
    queryFn: async () => (await api.get('/auth/sessions')).data.data as any[],
  });

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/auth/change-password', { currentPassword, newPassword });
      toast.success('Password updated. Please sign in again.');
      await logout();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const revokeSession = async (id: string) => {
    try {
      await api.delete(`/auth/sessions/${id}`);
      toast.success('Session revoked.');
      queryClient.invalidateQueries({ queryKey: ['my-sessions'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const start2fa = async () => {
    try {
      const res = await api.post('/auth/2fa/setup');
      setTotpSetup(res.data.data);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const enable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.post('/auth/2fa/enable', { code: totpCode.trim() });
      setRecoveryCodes(res.data.data.recoveryCodes);
      setTotpSetup(null);
      setTotpCode('');
      await refreshProfile();
      toast.success('Two-factor authentication enabled. Save your recovery codes!');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const disable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/auth/2fa/disable', { password: disablePass });
      setDisablePass('');
      await refreshProfile();
      toast.success('2FA disabled.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={securityTab ? 'Account Security' : 'My Profile'}
        subtitle="Manage your password, active sessions, and optional TOTP two-factor authentication."
      />

      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#0F172A] text-lg font-bold text-[#C6A75E]">
              {user?.name?.charAt(0).toUpperCase()}
            </div>
            <div>
              <div className="text-base font-bold text-slate-900 dark:text-white">{user?.name}</div>
              <div className="text-xs text-slate-500">
                @{user?.username} · {user?.email}
              </div>
            </div>
          </div>
          <Badge variant={user?.role === 'OWNER' ? 'gold' : 'navy'}>{user?.role}</Badge>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card className="p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="h-4 w-4 text-[#C6A75E]" /> Change Password
          </div>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <div>
              <Label>Current Password</Label>
              <Input type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            </div>
            <div>
              <Label>New Password (min 12 chars)</Label>
              <Input type="password" minLength={12} required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </div>
            <Button type="submit">Update Password</Button>
          </form>
        </Card>

        {isOwner && (
          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck className="h-4 w-4 text-[#C6A75E]" /> Two-Factor Authentication (TOTP)
              </div>
              <Badge variant={user?.totpEnabled ? 'success' : 'neutral'}>
                {user?.totpEnabled ? 'Enabled' : 'Disabled'}
              </Badge>
            </div>

            {!user?.totpEnabled && !totpSetup && (
              <Button variant="secondary" onClick={() => void start2fa()}>
                Set Up Authenticator App
              </Button>
            )}

            {totpSetup && (
              <form onSubmit={enable2fa} className="space-y-3">
                <img src={totpSetup.qrDataUrl} alt="2FA QR Code" className="h-40 w-40 rounded border p-1 bg-white" />
                <div className="text-[11px] text-slate-500">
                  Manual key: <code className="font-mono font-semibold">{totpSetup.secret}</code>
                </div>
                <Input
                  placeholder="Enter 6-digit code"
                  maxLength={6}
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                />
                <Button type="submit" variant="success">Verify &amp; Enable 2FA</Button>
              </form>
            )}

            {recoveryCodes && (
              <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                <div className="mb-1 font-semibold">Save these single-use recovery codes securely:</div>
                <div className="grid grid-cols-2 gap-1 font-mono">
                  {recoveryCodes.map((c) => <span key={c}>{c}</span>)}
                </div>
              </div>
            )}

            {user?.totpEnabled && (
              <form onSubmit={disable2fa} className="mt-3 space-y-2">
                <Label>Confirm password to disable 2FA</Label>
                <Input type="password" required value={disablePass} onChange={(e) => setDisablePass(e.target.value)} />
                <Button type="submit" variant="danger" size="sm">Disable 2FA</Button>
              </form>
            )}
          </Card>
        )}
      </div>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">
              {isOwner ? 'Member Login Sessions' : 'My Login Sessions'}
            </h3>
            <p className="text-[11px] text-slate-500">
              {isOwner
                ? 'Active & logged-out devices across all members.'
                : 'Your active and recent login devices.'}
            </p>
          </div>
          <Button
            size="sm"
            variant="danger"
            isLoading={loggingOutAll}
            onClick={async () => {
              if (loggingOutAll) return;
              setLoggingOutAll(true);
              try {
                await api.post('/auth/logout-all');
                toast.success('Signed out from all devices.');
                await logout();
              } catch (err) {
                toast.error(getApiErrorMessage(err));
              } finally {
                setLoggingOutAll(false);
              }
            }}
          >
            <LogOut className="h-3.5 w-3.5" /> Logout All Devices
          </Button>
        </div>

        <div className="space-y-2 text-xs">
          {sessions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-slate-400 dark:border-slate-700">
              No login sessions found.
            </div>
          ) : (
            sessions.map((s) => {
              const dev = parseDeviceLabel(s.userAgent);
              const DeviceIcon = dev.isMobile ? Smartphone : Monitor;
              const isActive = s.status === 'ACTIVE' || s.isActive;
              return (
                <div
                  key={s.id}
                  className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-[#C6A75E]">
                      <DeviceIcon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                        <span>{dev.label}</span>
                        {s.isCurrent && <Badge variant="gold">Current</Badge>}
                        <Badge variant={isActive ? 'success' : 'neutral'}>
                          {isActive ? 'Active' : s.status === 'EXPIRED' ? 'Expired' : 'Logged Out'}
                        </Badge>
                      </div>
                      <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        Logged in as{' '}
                        <strong className="font-medium text-slate-700 dark:text-slate-200">
                          {s.userName || user?.name || user?.username}
                        </strong>{' '}
                        ({s.userRole || user?.role})
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 pl-12 sm:justify-end sm:pl-0">
                    <div className="grid grid-cols-2 gap-x-4 text-[11px] sm:text-right">
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Login Time</div>
                        <div className="font-medium text-slate-700 tabular-nums dark:text-slate-200">
                          {formatDisplayDateTime(s.loginAt || s.createdAt)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Logout Time</div>
                        <div className="font-medium text-slate-700 tabular-nums dark:text-slate-200">
                          {s.logoutAt ? formatDisplayDateTime(s.logoutAt) : isActive ? '—' : 'Expired'}
                        </div>
                      </div>
                    </div>
                    {isActive && !s.isCurrent && (
                      <button
                        type="button"
                        title="Sign out this device"
                        onClick={() => void revokeSession(s.id)}
                        className="shrink-0 rounded p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>
    </div>
  );
}
