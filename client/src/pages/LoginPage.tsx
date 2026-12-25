import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Eye,
  EyeOff,
  Lock,
  MapPin,
  Printer,
  ShieldCheck,
  User,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/app/AuthContext';
import { api } from '@/lib/api';
import { getApiErrorMessage } from '@/lib/utils';
import { Button, Input, Label } from '@/components/ui';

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
    <div className="flex min-h-screen bg-[#070B14] text-slate-100">
      {/* Left Luxury Editorial Brand Panel */}
      <div className="relative hidden w-[52%] flex-col justify-between overflow-hidden border-r border-slate-800/80 bg-[#060A13] p-12 xl:p-16 lg:flex">
        {/* Subtle Gold Ambient Glows & Hairline Grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #C6A75E 1px, transparent 1px), linear-gradient(to bottom, #C6A75E 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-24 h-[420px] w-[420px] rounded-full bg-[#C6A75E]/12 blur-[110px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 right-0 h-[380px] w-[380px] rounded-full bg-[#1E3A5F]/35 blur-[110px]"
        />

        {/* Subtle Oversized SR Watermark */}
        <img
          src="/branding/sr-mark.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 top-1/2 h-[420px] w-[420px] -translate-y-1/2 rounded-full opacity-[0.035] grayscale select-none"
        />

        {/* Top Crest Header */}
        <div className="relative z-10 flex items-center gap-3.5">
          <div className="rounded-xl p-0.5 ring-1 ring-[#C6A75E]/60 shadow-lg shadow-black/40">
            <img src="/branding/sr-mark.png" alt="SR Logo" className="h-12 w-12 rounded-[10px]" />
          </div>
          <div>
            <div className="font-serif text-xl font-bold tracking-[0.12em] text-white">
              SREE RAM
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#DFC16E]">
              Assay &amp; Hallmarking Centre
            </div>
          </div>
        </div>

        {/* Center Hero Copy & Feature List */}
        <div className="relative z-10 max-w-lg space-y-7">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C6A75E]/35 bg-[#C6A75E]/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#E5C96F]">
              Business Management Suite
            </span>
            <h1 className="font-serif text-4xl font-bold leading-[1.15] tracking-tight text-white xl:text-[42px]">
              Precision Billing &amp;{' '}
              <span className="text-[#E5C96F]">Hallmarking</span> Operations.
            </h1>
            <p className="text-sm leading-relaxed text-slate-400">
              A dedicated workspace for daily hallmarking billing, thermal receipt printing,
              customer account management, and real-time revenue tracking.
            </p>
          </div>

          <div className="grid gap-3.5 border-t border-slate-800/80 pt-6">
            {[
              {
                icon: Printer,
                title: 'Thermal Receipts & PDF',
                desc: '58mm, 80mm, and A4 receipts with Bengali & English support.',
              },
              {
                icon: Wallet,
                title: 'Customer Ledgers & Dues',
                desc: 'Automatic customer tracking, partial payments, and aging.',
              },
              {
                icon: BarChart3,
                title: 'Live Reports & Notice Posters',
                desc: 'Daily collections, sales insights, and printable rate posters.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-3.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#C6A75E]/25 bg-[#C6A75E]/10 text-[#E5C96F]">
                    <Icon className="h-4 w-4" strokeWidth={1.8} />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-100">{item.title}</div>
                    <div className="text-xs text-slate-400">{item.desc}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom Location & Copyright */}
        <div className="relative z-10 space-y-2 border-t border-slate-800/70 pt-5 text-xs text-slate-500">
          <div className="flex items-center gap-2 text-slate-400">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#C6A75E]" />
            <span>
              Kakdwip Purba Bajar, Baidyanath Market, South 24 Parganas, West Bengal - 743347
            </span>
          </div>
          <div>
            © {new Date().getFullYear()} SREE RAM ASSAY AND HALLMARKING CENTRE. All rights reserved.
          </div>
        </div>
      </div>

      {/* Right Sign-In Column */}
      <div className="relative flex flex-1 flex-col items-center justify-center bg-[#F8FAFC] p-4 dark:bg-[#0B1120] sm:p-8">
        {/* Soft Ambient Backlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 h-[360px] w-[360px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#C6A75E]/10 blur-[100px]"
        />

        <div className="relative z-10 w-full max-w-[420px]">
          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl shadow-slate-950/10 dark:border-slate-800 dark:bg-[#0F172A] dark:shadow-black/50">
            {/* Subtle Gold Top Hairline Accent */}
            <div className="h-[3px] w-full bg-gradient-to-r from-[#8F702D] via-[#F5D76E] to-[#8F702D]" />

            <div className="p-6 sm:p-8">
              {/* Mobile Brand Header */}
              <div className="mb-6 flex flex-col items-center text-center">
                <div className="mb-3 rounded-xl p-0.5 ring-1 ring-[#C6A75E]/60 lg:hidden">
                  <img
                    src="/branding/sr-mark.png"
                    alt="SR Logo"
                    className="h-14 w-14 rounded-[10px]"
                  />
                </div>
                <div className="mb-4 lg:hidden">
                  <div className="font-serif text-lg font-bold tracking-[0.1em] text-[#0F172A] dark:text-white">
                    SREE RAM
                  </div>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#9A7B32] dark:text-[#E5C96F]">
                    Assay &amp; Hallmarking Centre
                  </div>
                </div>

                <h2 className="text-2xl font-bold tracking-tight text-[#0F172A] dark:text-white">
                  {mode === 'login' && 'Welcome back'}
                  {mode === 'forgot' && 'Reset password'}
                  {mode === 'reset' && 'Set new password'}
                </h2>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {mode === 'login' && 'Sign in to access your hallmarking workspace.'}
                  {mode === 'forgot' && 'Enter your registered email to receive a reset token.'}
                  {mode === 'reset' && 'Enter the reset token and a new password (12+ characters).'}
                </p>
              </div>

              {mode === 'login' && (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <Label htmlFor="usernameOrEmail" className="text-xs font-semibold">
                      Username or Email
                    </Label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input
                        id="usernameOrEmail"
                        name="username"
                        autoComplete="username"
                        required
                        value={usernameOrEmail}
                        onChange={(e) => setUsernameOrEmail(e.target.value)}
                        placeholder="Enter username or email"
                        className="h-11 rounded-xl pl-10"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <Label htmlFor="password" className="mb-0 text-xs font-semibold">
                        Password
                      </Label>
                      <button
                        type="button"
                        onClick={() => setMode('forgot')}
                        className="text-[11px] font-medium text-[#9A7B32] hover:underline dark:text-[#E5C96F]"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input
                        id="password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="h-11 rounded-xl pl-10 pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {needsTotp && (
                    <div>
                      <Label htmlFor="totpCode" className="text-xs font-semibold">
                        2FA Code / Recovery Code
                      </Label>
                      <Input
                        id="totpCode"
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value)}
                        placeholder="123456 or XXXX-XXXX"
                        className="h-11 rounded-xl font-mono tracking-wider"
                        autoFocus
                      />
                    </div>
                  )}

                  <Button
                    type="submit"
                    size="lg"
                    isLoading={submitting}
                    className="mt-2 h-11 w-full rounded-xl bg-gradient-to-r from-[#C6A75E] via-[#DFC16E] to-[#C6A75E] text-sm font-bold text-[#0F172A] shadow-md shadow-[#C6A75E]/20 transition hover:brightness-105"
                  >
                    Sign In
                    {!submitting && <ArrowRight className="h-4 w-4" />}
                  </Button>
                </form>
              )}

              {mode === 'forgot' && (
                <form onSubmit={handleForgot} className="space-y-4">
                  <div>
                    <Label htmlFor="resetEmail" className="text-xs font-semibold">
                      Registered Email
                    </Label>
                    <Input
                      id="resetEmail"
                      type="email"
                      required
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="owner@business.com"
                      className="h-11 rounded-xl"
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="gold"
                    size="lg"
                    className="h-11 w-full rounded-xl font-bold"
                    isLoading={submitting}
                  >
                    Send Reset Token
                  </Button>
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="block w-full text-center text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  >
                    Back to sign in
                  </button>
                </form>
              )}

              {mode === 'reset' && (
                <form onSubmit={handleReset} className="space-y-4">
                  <div>
                    <Label htmlFor="resetToken" className="text-xs font-semibold">
                      Reset Token
                    </Label>
                    <Input
                      id="resetToken"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      className="h-11 rounded-xl font-mono"
                    />
                  </div>
                  <div>
                    <Label htmlFor="newPassword" className="text-xs font-semibold">
                      New Password (min 12 chars)
                    </Label>
                    <Input
                      id="newPassword"
                      type="password"
                      minLength={12}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="h-11 rounded-xl"
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="gold"
                    size="lg"
                    className="h-11 w-full rounded-xl font-bold"
                    isLoading={submitting}
                  >
                    Update Password
                  </Button>
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="block w-full text-center text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  >
                    Back to sign in
                  </button>
                </form>
              )}
            </div>

            {/* Subtle Card Footer */}
            <div className="flex items-center justify-center gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-3 text-[11px] text-slate-500 dark:border-slate-800/80 dark:bg-slate-900/60 dark:text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-[#C6A75E]" />
              <span>Protected access · Authorized centre staff only</span>
            </div>
          </div>

          <p className="mt-5 text-center text-[11px] text-slate-500 lg:hidden">
            Kakdwip Purba Bajar, Baidyanath Market, South 24 Parganas, WB - 743347
          </p>
        </div>
      </div>
    </div>
  );
}
