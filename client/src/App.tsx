import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from '@/app/AuthContext';
import { ThemeProvider } from '@/app/ThemeContext';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { AppLayout } from '@/layouts/AppLayout';
import { LoginPage } from '@/pages/LoginPage';

// Lazy-load authenticated route chunks so /login loads instantaneously without downloading charts/PDF editors.
const DashboardPage = lazy(() =>
  import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const CreateReceiptPage = lazy(() =>
  import('@/pages/CreateReceiptPage').then((m) => ({ default: m.CreateReceiptPage })),
);
const ReceiptsPage = lazy(() =>
  import('@/pages/ReceiptsPage').then((m) => ({ default: m.ReceiptsPage })),
);
const ServicesPage = lazy(() =>
  import('@/pages/ServicesPage').then((m) => ({ default: m.ServicesPage })),
);
const CustomersPage = lazy(() =>
  import('@/pages/CustomersPage').then((m) => ({ default: m.CustomersPage })),
);
const PaymentsPage = lazy(() =>
  import('@/pages/PaymentsPage').then((m) => ({ default: m.PaymentsPage })),
);
const DuesPage = lazy(() =>
  import('@/pages/DuesPage').then((m) => ({ default: m.DuesPage })),
);
const ReportsPage = lazy(() =>
  import('@/pages/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const PostersPage = lazy(() =>
  import('@/pages/PostersPage').then((m) => ({ default: m.PostersPage })),
);
const EmployeesPage = lazy(() =>
  import('@/pages/EmployeesPage').then((m) => ({ default: m.EmployeesPage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const ProfileSecurityPage = lazy(() =>
  import('@/pages/ProfileSecurityPage').then((m) => ({ default: m.ProfileSecurityPage })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 10 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function RouteFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-[#C6A75E] dark:border-slate-700 dark:border-t-[#F5D76E]" />
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, isSlowBoot } = useAuth();
  if (isLoading) {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#070B14]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute h-72 w-72 rounded-full bg-[#C6A75E]/15 blur-[90px]"
        />
        <div className="relative z-10 flex flex-col items-center gap-4 px-6 text-center">
          <img
            src="/branding/sr-mark.png"
            alt="SREE RAM"
            width={88}
            height={88}
            decoding="async"
            className="h-[88px] w-[88px] rounded-[20px] shadow-2xl shadow-black/60"
          />
          <div>
            <div className="font-serif text-lg font-bold tracking-[0.14em] text-white">
              SREE RAM
            </div>
            <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#DFC16E]">
              Assay &amp; Hallmarking Centre
            </div>
          </div>
          <div className="h-1 w-32 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-gradient-to-r from-[#A8863C] via-[#F5D76E] to-[#A8863C]" />
          </div>
          {isSlowBoot && (
            <p className="max-w-xs text-[11px] text-slate-400">
              Waking up server… this takes ~30 seconds after inactivity.
            </p>
          )}
        </div>
      </div>
    );
  }
  return isAuthenticated ? <>{children}</> : <Navigate to="/login" replace />;
}

export function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <BrowserRouter>
              <Suspense fallback={<RouteFallback />}>
                <Routes>
                  <Route path="/login" element={<LoginPage />} />
                  <Route
                    path="/"
                    element={
                      <ProtectedRoute>
                        <AppLayout />
                      </ProtectedRoute>
                    }
                  >
                    <Route index element={<DashboardPage />} />
                    <Route path="receipts/new" element={<CreateReceiptPage />} />
                    <Route path="receipts" element={<ReceiptsPage />} />
                    <Route path="customers" element={<CustomersPage />} />
                    <Route path="ledger" element={<CustomersPage ledgerMode />} />
                    <Route path="items" element={<ServicesPage />} />
                    <Route path="categories" element={<ServicesPage />} />
                    <Route path="services" element={<ServicesPage />} />
                    <Route path="payments" element={<PaymentsPage />} />
                    <Route path="dues" element={<DuesPage />} />
                    <Route path="reports" element={<ReportsPage />} />
                    <Route path="posters" element={<PostersPage />} />
                    <Route path="employees" element={<EmployeesPage />} />
                    <Route path="settings" element={<SettingsPage />} />
                    <Route path="profile" element={<ProfileSecurityPage />} />
                  </Route>
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
            <Toaster position="top-right" richColors closeButton />
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
export default App;
