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
import { PostersPage } from '@/pages/PostersPage';
import { EmployeesPage } from '@/pages/EmployeesPage';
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
      <div className="flex min-h-screen items-center justify-center bg-[#070B14]">
        <div
          className="h-7 w-7 animate-spin rounded-full border-2 border-slate-700 border-t-[#DFC16E]"
          aria-label="Loading"
        />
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
            </BrowserRouter>
            <Toaster position="top-right" richColors closeButton />
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
export default App;
