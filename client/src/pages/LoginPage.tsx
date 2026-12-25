import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/app/AuthContext';
import { api } from '@/lib/api';
import { getApiErrorMessage } from '@/lib/utils';
import { Button, Card, Input, Label } from '@/components/ui';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>('login');
  const [usernameOrEmail, setUsernameOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await login({
        usernameOrEmail: usernameOrEmail.trim(),
        password,
        ...(needsTotp && totpCode.trim() ? { totpCode: totpCode.trim() } : {}),
      });
      toast.success('Signed in successfully.');
      navigate('/');
    } catch (err: any) {
      const code = err?.response?.data?.code;
      if (code === 'TOTP_REQUIRED') {
        setNeedsTotp(true);
        toast.info('Please enter your 6-digit authenticator code or recovery code.');
      } else {
        toast.error(getApiErrorMessage(err, 'Invalid username or password.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.post('/auth/forgot-password', { email: resetEmail.trim() });
      toast.success(res.data.data.message);
      if (res.data.data.debugToken) {
        setResetToken(res.data.data.debugToken);
        toast.info('Development reset token pre-filled below.');
      }
      setMode('reset');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post('/auth/reset-password', { token: resetToken.trim(), newPassword });
      toast.success('Password reset complete. You may now sign in.');
      setMode('login');
      setPassword('');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-[#0F172A]">
      {/* Left branding panel */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden border-r border-slate-800 bg-gradient-to-br from-[#020617] via-[#0F172A] to-[#1E293B] p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-[#C6A75E]/10 blur-3xl" />
        <div className="relative z-10 flex items-center gap-3">
          <img src="/branding/sr-mark.svg" alt="SR" className="h-12 w-12 rounded-xl" />
          <div>
            <div className="font-serif text-xl font-bold tracking-wider">SREE RAM</div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C6A75E]">
              Assay &amp; Hallmarking Centre
            </div>
          </div>
        </div>

        <div className="relative z-10 max-w-md space-y-4">
          <h1 className="text-3xl font-bold leading-tight tracking-tight">
            Enterprise Billing, Thermal Receipts &amp; Financial Control.
          </h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Manage dynamic hallmarking categories, services, atomic sequential receipts, customer
            ledgers, partial payments, and executive analytics — built with exact paise accounting
            and role-based security.
          </p>
          <div className="flex items-center gap-2 pt-2 text-xs text-slate-400">
            <ShieldCheck className="h-4 w-4 text-[#C6A75E]" />
            <span>Argon2id hashing · In-memory JWT · HttpOnly refresh rotation</span>
          </div>
        </div>

        <div className="relative z-10 text-xs text-slate-500">
          © {new Date().getFullYear()} SREE RAM ASSAY AND HALLMARKING CENTRE. Authorized personnel only.
        </div>
      </div>

      {/* Right login card */}
      <div className="flex flex-1 items-center justify-center bg-[#F8FAFC] p-4 dark:bg-[#0B1120] sm:p-6">
        <Card className="w-full max-w-md p-5 sm:p-7">
          <div className="mb-5 flex flex-col items-center text-center sm:mb-6">
            <img
              src="/branding/sr-mark.svg"
              alt="SR Logo"
              className="mb-2.5 h-14 w-14 rounded-xl shadow-sm lg:hidden"
            />
            <div className="mb-3 lg:hidden">
              <div className="font-serif text-base font-bold tracking-wider text-[#0F172A] dark:text-white">
                SREE RAM
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8A6D29] dark:text-[#C6A75E]">
                Assay &amp; Hallmarking Centre
              </div>
            </div>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-[#0F172A]/5 text-[#0F172A] dark:bg-slate-800 dark:text-[#C6A75E]">
              <Lock className="h-4 w-4" />
            </div>
            <h2 className="text-xl font-bold text-[#0F172A] dark:text-white">
              {mode === 'login' && 'Sign in to your account'}
              {mode === 'forgot' && 'Reset your password'}
              {mode === 'reset' && 'Set a new password'}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {mode === 'login' && 'Enter your assigned username or email and password.'}
              {mode === 'forgot' && 'Request a single-use expiring password reset token.'}
              {mode === 'reset' && 'Enter the reset token and a new 12+ character password.'}
            </p>
          </div>

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <Label htmlFor="usernameOrEmail">Username or Email</Label>
                <Input
                  id="usernameOrEmail"
                  name="username"
                  autoComplete="username"
                  required
                  value={usernameOrEmail}
                  onChange={(e) => setUsernameOrEmail(e.target.value)}
                  placeholder="Enter username or email"
                />
              </div>

              <div>
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {needsTotp && (
                <div>
                  <Label htmlFor="totpCode">2FA Code / Recovery Code</Label>
                  <Input
                    id="totpCode"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="123456 or XXXX-XXXX"
                    autoFocus
                  />
                </div>
              )}

              <Button type="submit" className="w-full" size="lg" isLoading={submitting}>
                Sign In
              </Button>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => setMode('forgot')}
                  className="text-xs font-medium text-slate-500 hover:text-[#0F172A] dark:hover:text-[#C6A75E]"
                >
                  Forgot password?
                </button>
              </div>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgot} className="space-y-4">
              <div>
                <Label htmlFor="resetEmail">Registered Email</Label>
                <Input
                  id="resetEmail"
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="owner@business.com"
                />
              </div>
              <Button type="submit" className="w-full" isLoading={submitting}>
                Send Reset Token
              </Button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="block w-full text-center text-xs text-slate-500 hover:text-slate-900"
              >
                Back to sign in
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <form onSubmit={handleReset} className="space-y-4">
              <div>
                <Label htmlFor="resetToken">Reset Token</Label>
                <Input
                  id="resetToken"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="newPassword">New Password (min 12 chars)</Label>
                <Input
                  id="newPassword"
                  type="password"
                  minLength={12}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full" isLoading={submitting}>
                Update Password
              </Button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="block w-full text-center text-xs text-slate-500 hover:text-slate-900"
              >
                Back to sign in
              </button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
