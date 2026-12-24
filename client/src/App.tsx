import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from '@/app/AuthContext';
import { ThemeProvider } from '@/app/ThemeContext';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { AppLayout } from '@/layouts/AppLayout';
import { LoginPage } from '@/pages/LoginPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { CreateReceiptPage } from '@/pages/CreateReceiptPage';
import { ReceiptsPage } from '@/pages/ReceiptsPage';
import { ServicesPage } from '@/pages/ServicesPage';
import { CustomersPage } from '@/pages/CustomersPage';
import { PaymentsPage } from '@/pages/PaymentsPage';
import { DuesPage } from '@/pages/DuesPage';
import { ReportsPage } from '@/pages/ReportsPage';
import { EmployeesPage } from '@/pages/EmployeesPage';
import { AuditLogsPage } from '@/pages/AuditLogsPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { ProfileSecurityPage } from '@/pages/ProfileSecurityPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120]">
        <div className="flex flex-col items-center gap-3">
          <img src="/branding/sr-mark.svg" alt="SR" className="h-12 w-12 animate-pulse rounded-xl" />
          <p className="text-xs font-medium text-slate-500">Loading SHREE RAM HALL MARKING...</p>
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
                  <Route path="receipts/drafts" element={<ReceiptsPage draftsOnly />} />
                  <Route path="receipts" element={<ReceiptsPage />} />
                  <Route path="customers" element={<CustomersPage />} />
                  <Route path="ledger" element={<CustomersPage ledgerMode />} />
                  <Route path="items" element={<ServicesPage />} />
                  <Route path="categories" element={<ServicesPage />} />
                  <Route path="services" element={<ServicesPage />} />
                  <Route path="payments" element={<PaymentsPage />} />
                  <Route path="dues" element={<DuesPage />} />
                  <Route path="reports" element={<ReportsPage />} />
                  <Route path="employees" element={<EmployeesPage />} />
                  <Route path="audit-logs" element={<AuditLogsPage />} />
                  <Route path="settings" element={<SettingsPage />} />
                  <Route path="profile" element={<ProfileSecurityPage />} />
                  <Route path="security" element={<ProfileSecurityPage securityTab />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </BrowserRouter>
            <Toaster position="top-right" richColors closeButton />
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
export default App;
