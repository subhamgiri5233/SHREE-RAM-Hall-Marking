import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  FilePlus2,
  FileText,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Sun,
  User,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { PERMISSIONS, type Permission } from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { useTheme } from '@/app/ThemeContext';
import { cn } from '@/lib/utils';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: Permission;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, permission: PERMISSIONS.DASHBOARD_VIEW }],
  },
  {
    label: 'Billing',
    items: [
      { to: '/receipts/new', label: 'Create Receipt', icon: FilePlus2, permission: PERMISSIONS.RECEIPTS_CREATE },
      { to: '/receipts/drafts', label: 'Draft Receipts', icon: FileText, permission: PERMISSIONS.RECEIPTS_CREATE },
      { to: '/receipts', label: 'Receipt History', icon: Clock },
    ],
  },
  {
    label: 'Business',
    items: [
      { to: '/customers', label: 'Customers', icon: Users, permission: PERMISSIONS.CUSTOMERS_VIEW },
      { to: '/categories', label: 'Categories', icon: FolderKanban, permission: PERMISSIONS.CATEGORIES_VIEW },
      { to: '/services', label: 'Services', icon: Wrench, permission: PERMISSIONS.SERVICES_VIEW },
    ],
  },
  {
    label: 'Finance',
    items: [
      { to: '/payments', label: 'Payments', icon: CreditCard, permission: PERMISSIONS.PAYMENTS_VIEW },
      { to: '/dues', label: 'Outstanding Dues', icon: Wallet, permission: PERMISSIONS.DUES_VIEW },
      { to: '/ledger', label: 'Customer Ledger', icon: BookOpen, permission: PERMISSIONS.CUSTOMERS_LEDGER_VIEW },
    ],
  },
  {
    label: 'Analytics',
    items: [{ to: '/reports', label: 'Reports', icon: BarChart3, permission: PERMISSIONS.REPORTS_VIEW }],
  },
  {
    label: 'Administration',
    items: [
      { to: '/employees', label: 'Employees', icon: Users, permission: PERMISSIONS.USERS_MANAGE },
      { to: '/audit-logs', label: 'Audit Logs', icon: Shield, permission: PERMISSIONS.AUDIT_VIEW },
      { to: '/settings', label: 'Shop Settings', icon: Settings, permission: PERMISSIONS.SETTINGS_MANAGE },
    ],
  },
  {
    label: 'Account',
    items: [
      { to: '/profile', label: 'Profile', icon: User },
      { to: '/security', label: 'Security', icon: ShieldCheck },
    ],
  },
];

export function AppLayout() {
  const { user, settings, logout, can } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = globalQuery.trim();
    if (!q) return;
    navigate(`/receipts?search=${encodeURIComponent(q)}`);
    setGlobalQuery('');
  };

  const breadcrumbs = location.pathname
    .split('/')
    .filter(Boolean)
    .map((segment) => segment.replace(/-/g, ' '));

  const SidebarContent = (
    <div className="flex h-full flex-col bg-[#0F172A] text-slate-200">
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between border-b border-slate-800 px-3">
        <Link to="/" className="flex items-center gap-2.5 overflow-hidden">
          <img src="/branding/sr-mark.svg" alt="SR" className="h-9 w-9 shrink-0 rounded-lg" />
          {!collapsed && (
            <div className="min-w-0">
              <div className="truncate font-serif text-sm font-bold tracking-wide text-white">
                SHREE RAM
              </div>
              <div className="truncate text-[9px] font-medium uppercase tracking-[0.2em] text-[#C6A75E]">
                Hall Marking
              </div>
            </div>
          )}
        </Link>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label="Toggle sidebar"
          className="hidden rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:inline-flex"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close menu"
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-4">
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter((i) => !i.permission || can(i.permission));
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.label}>
              {!collapsed && (
                <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === '/' || item.to === '/receipts'}
                      onClick={() => setMobileOpen(false)}
                      title={collapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors',
                          isActive
                            ? 'bg-[#1E293B] text-white ring-1 ring-[#C6A75E]/40'
                            : 'text-slate-300 hover:bg-slate-800/70 hover:text-white',
                          collapsed && 'justify-center px-2',
                        )
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0 text-[#C6A75E]" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer Logout */}
      <div className="border-t border-slate-800 p-2.5">
        <button
          type="button"
          onClick={async () => {
            await logout();
            navigate('/login');
          }}
          className={cn(
            'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-slate-300 transition-colors hover:bg-red-950/60 hover:text-red-300',
            collapsed && 'justify-center px-2',
          )}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!collapsed && <span>Logout</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120]">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'no-print sticky top-0 hidden h-screen shrink-0 transition-all duration-200 lg:block',
          collapsed ? 'w-[68px]' : 'w-[244px]',
        )}
      >
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 h-full w-[250px]">{SidebarContent}</aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur dark:border-slate-800 dark:bg-[#0F172A]/95 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden items-center gap-1.5 text-xs text-slate-500 sm:flex">
              <span className="font-semibold text-[#0F172A] dark:text-slate-100">
                {settings?.shopName || 'SHREE RAM HALL MARKING'}
              </span>
              {breadcrumbs.length > 0 && (
                <>
                  <span>/</span>
                  <span className="capitalize text-slate-600 dark:text-slate-300">
                    {breadcrumbs.join(' / ')}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <form onSubmit={handleGlobalSearch} className="relative hidden md:block">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder="Search receipts, customers..."
                className="h-8 w-56 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#C6A75E] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 lg:w-64"
              />
            </form>

            {can(PERMISSIONS.RECEIPTS_CREATE) && (
              <Link
                to="/receipts/new"
                className="hidden items-center gap-1.5 rounded-lg bg-[#0F172A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1E293B] dark:bg-[#C6A75E] dark:text-[#0F172A] sm:inline-flex"
              >
                <FilePlus2 className="h-3.5 w-3.5" /> New Bill
              </Link>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <Link
              to="/profile"
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70"
            >
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0F172A] text-[10px] font-bold text-[#C6A75E]">
                {user?.name?.charAt(0).toUpperCase() || 'U'}
              </div>
              <div className="hidden text-left leading-tight sm:block">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {user?.name}
                </div>
                <div className="text-[10px] font-medium text-[#8A6D29] dark:text-[#C6A75E]">
                  {user?.role}
                </div>
              </div>
            </Link>
          </div>
        </header>

        {/* Page body */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
