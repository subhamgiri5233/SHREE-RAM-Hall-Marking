import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Eye,
  EyeOff,
  Lock,
  MapPin,
  ReceiptText,
  ShieldCheck,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/app/AuthContext';
import { api } from '@/lib/api';
import { getApiErrorMessage } from '@/lib/utils';
import { Button, Input, Label } from '@/components/ui';
import { GoldTickerTape } from '@/components/common/GoldTickerTape';
import './LoginPage.css';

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

  // Minimal UI-only state for the Staff Login popup modal
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);
  const initialFocusRef = useRef<HTMLInputElement>(null);

  const openLoginModal = (e: React.MouseEvent<HTMLButtonElement>) => {
    lastTriggerRef.current = e.currentTarget;
    setLoginModalOpen(true);
  };

  const closeLoginModal = () => {
    setLoginModalOpen(false);
    requestAnimationFrame(() => {
      lastTriggerRef.current?.focus();
    });
  };

  // Accessible Escape handling, body scroll lock, focus entry, and Tab focus trap
  useEffect(() => {
    if (!loginModalOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      if (mode === 'login') {
        initialFocusRef.current?.focus();
      } else {
        const firstFocusable = modalRef.current?.querySelector<HTMLElement>(
          'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        firstFocusable?.focus();
      }
    }, 30);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeLoginModal();
        return;
      }
      if (e.key === 'Tab' && modalRef.current) {
        const focusable = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [loginModalOpen, mode]);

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
    <div className="sr-login-page">
      {/* Full-bleed background photography & focused left readability gradient */}
      <div className="sr-login-bg-frame" aria-hidden="true">
        <div className="sr-login-bg" />
      </div>
      <div className="sr-login-overlay" aria-hidden="true" />

      {/* Header */}
      <header className="sr-login-header">
        <div className="sr-login-brand">
          <div className="sr-login-logo-frame">
            <img
              src="/branding/sr-mark.png"
              alt="SREE RAM Logo"
              className="h-9 w-9 rounded-[7px] sm:h-10 sm:w-10"
            />
          </div>
          <span className="sr-login-brand-divider" aria-hidden="true" />
          <span className="sr-login-brand-name">SREE RAM ASSAY &amp; HALLMARKING CENTRE</span>
        </div>

        <span className="sr-login-header-rule" aria-hidden="true" />

        <button
          type="button"
          onClick={openLoginModal}
          className="sr-login-nav-btn"
          aria-haspopup="dialog"
          aria-expanded={loginModalOpen}
        >
          <Lock className="h-3.5 w-3.5 text-[#E5C36D]" strokeWidth={2} />
          <span>Staff Login</span>
        </button>
      </header>

      {/* Official free TradingView Ticker Tape (indicative / delayed) */}
      <GoldTickerTape />

      {/* Main Hero */}
      <main className="sr-login-main">
        <div className="sr-login-hero">
          <h1 className="sr-login-title">
            Your Gold. Our Precision.{' '}
            <span className="sr-login-title-accent">Your Trust.</span>
          </h1>

          <div className="sr-login-accent-rule" aria-hidden="true" />

          <p className="sr-login-subtitle">
            We verify <span className="sr-sub-purity">purity</span> with{' '}
            <span className="sr-sub-precision">precision</span>,
            <br />
            so you can <span className="sr-sub-trust">trust</span>{' '}
            <span className="sr-sub-mark">every mark</span>.
          </p>

          <button
            type="button"
            onClick={openLoginModal}
            className="sr-login-cta"
            aria-haspopup="dialog"
            aria-expanded={loginModalOpen}
          >
            <Lock className="h-5 w-5" strokeWidth={2} />
            <span>Staff Login</span>
            <ArrowRight className="sr-login-cta-arrow h-5 w-5" strokeWidth={2} />
          </button>
        </div>
      </main>

      {/* Minimal Features Strip + Footer */}
      <div className="sr-login-bottom">
        <div className="sr-login-features" aria-label="Key capabilities">
          <div className="sr-login-feature-item">
            <ReceiptText className="sr-login-feature-icon h-5 w-5" strokeWidth={1.6} />
            <span>Billing &amp; Receipts</span>
          </div>
          <span className="sr-login-feature-sep" aria-hidden="true" />
          <div className="sr-login-feature-item">
            <Wallet className="sr-login-feature-icon h-5 w-5" strokeWidth={1.6} />
            <span>Customer Ledgers</span>
          </div>
          <span className="sr-login-feature-sep" aria-hidden="true" />
          <div className="sr-login-feature-item">
            <BarChart3 className="sr-login-feature-icon h-5 w-5" strokeWidth={1.6} />
            <span>Live Reports</span>
          </div>
        </div>

        <footer className="sr-login-footer">
          <span className="sr-login-footer-line" aria-hidden="true" />
          <div className="sr-login-footer-content">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#C7A04B]" />
              <span>
                Kakdwip Purba Bajar, Baidyanath Market, South 24 Parganas, West Bengal - 743347
              </span>
            </span>
            <span className="sr-login-footer-sep" aria-hidden="true">
              |
            </span>
            <span>
              © {new Date().getFullYear()} SREE RAM ASSAY AND HALLMARKING CENTRE. All rights reserved.
            </span>
          </div>
          <span className="sr-login-footer-line sr-login-footer-line--right" aria-hidden="true" />
        </footer>
        <div className="sr-login-credit">
          Developed by <span className="sr-login-credit-name">Subham</span>
        </div>
      </div>

      {/* Staff Login Popup Modal (hidden by default) */}
      {loginModalOpen && (
        <div
          className="sr-login-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeLoginModal();
          }}
        >
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="sr-login-modal-heading"
            className="sr-login-modal"
          >
            <div className="sr-login-modal-accent" aria-hidden="true" />

            <button
              type="button"
              onClick={closeLoginModal}
              aria-label="Close login modal"
              className="sr-login-modal-close"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="p-6 sm:p-8">
              <div className="mb-6 flex flex-col items-center text-center">
                <img
                  src="/branding/sr-mark.png"
                  alt="SR Logo"
                  className="mb-3 h-14 w-14 rounded-xl"
                />
                <div className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#E5C96F]">
                  Sree Ram Assay &amp; Hallmarking Centre
                </div>

                <h2
                  id="sr-login-modal-heading"
                  className="text-2xl font-bold tracking-tight text-white"
                >
                  {mode === 'login' && 'Welcome back'}
                  {mode === 'forgot' && 'Reset password'}
                  {mode === 'reset' && 'Set new password'}
                </h2>
                <p className="mt-1.5 text-xs text-slate-400">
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
                        ref={initialFocusRef}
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
                        className="text-[11px] font-medium text-[#E5C96F] hover:underline"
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
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition hover:text-slate-200"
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
                    className="sr-login-modal-submit mt-2 h-11 w-full rounded-xl text-sm font-bold transition"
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
                    className="sr-login-modal-submit h-11 w-full rounded-xl font-bold"
                    isLoading={submitting}
                  >
                    Send Reset Token
                  </Button>
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="block w-full text-center text-xs font-medium text-slate-400 hover:text-white"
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
                    className="sr-login-modal-submit h-11 w-full rounded-xl font-bold"
                    isLoading={submitting}
                  >
                    Update Password
                  </Button>
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="block w-full text-center text-xs font-medium text-slate-400 hover:text-white"
                  >
                    Back to sign in
                  </button>
                </form>
              )}
            </div>

            <div className="sr-login-modal-footer flex items-center justify-center gap-2 px-6 py-3 text-[11px]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#C6A75E]" />
              <span>Protected access · Authorized centre staff only</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
