import { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Boxes,
  Briefcase,
  CheckSquare,
  CreditCard,
  FileSpreadsheet,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Printer,
  Receipt,
  Settings,
  ShoppingBag,
  Store,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { GlobalSearch } from './components/GlobalSearch.tsx';
import { HistoryModal } from './components/HistoryModal.tsx';
import { JobFormModal } from './components/JobFormModal.tsx';
import { useToast } from './components/ToastProvider.tsx';
import { ActivityPage } from './pages/ActivityPage.tsx';
import { AdminSettingsPage } from './pages/AdminSettingsPage.tsx';
import { Customer360Page } from './pages/Customer360Page.tsx';
import { CustomersPage } from './pages/CustomersPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { ExpensesPage } from './pages/ExpensesPage.tsx';
import { FollowUpsPage } from './pages/FollowUpsPage.tsx';
import { ImportPage } from './pages/ImportPage.tsx';
import { JobDetailPage } from './pages/JobDetailPage.tsx';
import { JobsPage } from './pages/JobsPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { PurchasesPage } from './pages/PurchasesPage.tsx';
import { ReceiptsPage } from './pages/ReceiptsPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { StockPage } from './pages/StockPage.tsx';
import { TrashPage } from './pages/TrashPage.tsx';
import { VendorPaymentsPage } from './pages/VendorPaymentsPage.tsx';
import { VendorsPage } from './pages/VendorsPage.tsx';
import type { AuthUser, PageKey } from './types.ts';
import { apiFetch } from './utils/api.ts';
import type { StockStatusFilter } from './utils/stock.ts';
import type { PurchaseAlertFilter } from './utils/vendorAlerts.ts';

interface NavItem {
  id: PageKey;
  label: string;
  icon: any;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'jobs', label: 'Job Orders', icon: Briefcase },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'receipts', label: 'Customer Receipts', icon: IndianRupee },
  { id: 'follow-ups', label: 'Follow-ups / Tasks', icon: CheckSquare },
  { id: 'vendors', label: 'Vendors', icon: Store },
  { id: 'purchases', label: 'Purchases', icon: ShoppingBag },
  { id: 'vendor-payments', label: 'Vendor Payments', icon: CreditCard },
  { id: 'expenses', label: 'Expenses', icon: Receipt },
  { id: 'stock', label: 'Stock', icon: Boxes },
  { id: 'reports', label: 'Reports', icon: BarChart3, adminOnly: true },
  { id: 'activity', label: 'Live Activity Log', icon: Activity },
  { id: 'trash', label: 'Trash & Restore', icon: Trash2, adminOnly: true },
  { id: 'import', label: 'Excel Import', icon: FileSpreadsheet, adminOnly: true },
  { id: 'admin', label: 'Backups & Users', icon: Settings, adminOnly: true },
];

const VALID_PAGES = new Set<PageKey>(NAV_ITEMS.map((n) => n.id));

function parseRouteFromHash(): {
  page: PageKey;
  customerId: number | null;
  jobId: number | null;
  vendorId: number | null;
} {
  if (typeof window === 'undefined') {
    return { page: 'dashboard', customerId: null, jobId: null, vendorId: null };
  }
  const raw = window.location.hash.replace(/^#\/?/, '');
  const custMatch = raw.match(/^customers\/(\d+)$/);
  if (custMatch) {
    return { page: 'customers', customerId: Number(custMatch[1]), jobId: null, vendorId: null };
  }
  const jobMatch = raw.match(/^jobs\/(\d+)$/);
  if (jobMatch) {
    return { page: 'jobs', customerId: null, jobId: Number(jobMatch[1]), vendorId: null };
  }
  const vendMatch = raw.match(/^vendors\/(\d+)$/);
  if (vendMatch) {
    return { page: 'vendors', customerId: null, jobId: null, vendorId: Number(vendMatch[1]) };
  }
  const candidate = raw as PageKey;
  return {
    page: VALID_PAGES.has(candidate) ? candidate : 'dashboard',
    customerId: null,
    jobId: null,
    vendorId: null,
  };
}

export default function App() {
  const initialRoute = parseRouteFromHash();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [page, setPageState] = useState<PageKey>(initialRoute.page);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(initialRoute.customerId);
  const [selectedJobId, setSelectedJobId] = useState<number | null>(initialRoute.jobId);
  const [selectedVendorId, setSelectedVendorId] = useState<number | null>(initialRoute.vendorId);
  const [purchasesAlertState, setPurchasesAlertState] = useState<{ filter: PurchaseAlertFilter; nonce: number }>({
    filter: 'all',
    nonce: 0,
  });
  const [stockStatusState, setStockStatusState] = useState<{ status: StockStatusFilter; nonce: number }>({
    status: 'all',
    nonce: 0,
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [quickJobOpen, setQuickJobOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('murugan_crm_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const { showSuccess } = useToast();

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark');
    }
    try {
      localStorage.setItem('murugan_crm_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  const [historyTarget, setHistoryTarget] = useState<{
    table: string;
    id: number | string;
    label: string;
  } | null>(null);

  const navigateTo = (next: PageKey) => {
    setSelectedCustomerId(null);
    setSelectedJobId(null);
    setSelectedVendorId(null);
    setPurchasesAlertState((prev) => ({ filter: 'all', nonce: prev.nonce + 1 }));
    setStockStatusState((prev) => ({ status: 'all', nonce: prev.nonce + 1 }));
    setPageState(next);
    if (typeof window !== 'undefined' && window.location.hash !== `#${next}`) {
      window.location.hash = next;
    }
  };

  const openStockWithStatus = (status: StockStatusFilter) => {
    setSelectedCustomerId(null);
    setSelectedJobId(null);
    setSelectedVendorId(null);
    setStockStatusState((prev) => ({ status, nonce: prev.nonce + 1 }));
    setPageState('stock');
    if (typeof window !== 'undefined' && window.location.hash !== '#stock') {
      window.location.hash = 'stock';
    }
  };

  const openPurchasesWithAlert = (filter: PurchaseAlertFilter) => {
    setSelectedCustomerId(null);
    setSelectedJobId(null);
    setSelectedVendorId(null);
    setPurchasesAlertState((prev) => ({ filter, nonce: prev.nonce + 1 }));
    setPageState('purchases');
    if (typeof window !== 'undefined' && window.location.hash !== '#purchases') {
      window.location.hash = 'purchases';
    }
  };

  const openCustomer360 = (customerId: number) => {
    setSelectedCustomerId(customerId);
    setSelectedJobId(null);
    setSelectedVendorId(null);
    setPageState('customers');
    if (typeof window !== 'undefined' && window.location.hash !== `#customers/${customerId}`) {
      window.location.hash = `customers/${customerId}`;
    }
  };

  const openJobDetail = (jobId: number) => {
    setSelectedJobId(jobId);
    setSelectedCustomerId(null);
    setSelectedVendorId(null);
    setPageState('jobs');
    if (typeof window !== 'undefined' && window.location.hash !== `#jobs/${jobId}`) {
      window.location.hash = `jobs/${jobId}`;
    }
  };

  const openVendor = (vendorId: number | null) => {
    setSelectedVendorId(vendorId);
    setSelectedCustomerId(null);
    setSelectedJobId(null);
    setPageState('vendors');
    const nextHash = vendorId ? `vendors/${vendorId}` : 'vendors';
    if (typeof window !== 'undefined' && window.location.hash !== `#${nextHash}`) {
      window.location.hash = nextHash;
    }
  };

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseRouteFromHash();
      setPageState(parsed.page);
      setSelectedCustomerId(parsed.customerId);
      setSelectedJobId(parsed.jobId);
      setSelectedVendorId(parsed.vendorId);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    apiFetch<{ user: AuthUser }>('/api/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setSelectedCustomerId(null);
    setSelectedJobId(null);
    setSelectedVendorId(null);
    if (typeof window !== 'undefined') {
      window.location.hash = '';
    }
    setPageState('dashboard');
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <div className="animate-pulse h-5 w-44 rounded bg-slate-200 dark:bg-slate-700" />
          <div className="animate-pulse h-4 w-full rounded bg-slate-200 dark:bg-slate-700" />
          <div className="animate-pulse h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-700" />
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLogin={setUser} />;
  }

  const visibleNav = NAV_ITEMS.filter((item) => !item.adminOnly || user.role === 'Admin');
  const activePage: PageKey = visibleNav.some((n) => n.id === page) ? page : 'dashboard';
  const currentTitle =
    activePage === 'customers' && selectedCustomerId
      ? 'Customer 360'
      : activePage === 'jobs' && selectedJobId
        ? 'Job Detail'
        : activePage === 'vendors' && selectedVendorId
          ? 'Vendor Detail'
          : NAV_ITEMS.find((n) => n.id === activePage)?.label || 'Dashboard';

  const openHistory = (table: string, id: number | string, label: string) => {
    setHistoryTarget({ table, id, label });
  };

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="no-print fixed inset-0 bg-slate-900/40 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`no-print fixed lg:static inset-y-0 left-0 z-40 w-64 bg-slate-900 text-slate-100 flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-4 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-indigo-600 flex items-center justify-center shrink-0">
              <Printer className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-bold leading-tight">Murugan Enterprise</div>
              <div className="text-[11px] text-slate-400">Foil &amp; Print CRM · Mumbai</div>
            </div>
          </div>
          <button type="button" onClick={() => setSidebarOpen(false)} className="lg:hidden text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-2.5 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  navigateTo(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800 text-xs">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-semibold text-white">{user.full_name}</div>
              <div className="text-[11px] text-slate-400">
                @{user.username} · <span className="text-indigo-300">{user.role}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Log out"
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="no-print bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-2.5 sticky top-0 z-20">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="lg:hidden p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{currentTitle}</h2>
            </div>

            <div className="flex items-center gap-2 sm:order-3">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 shrink-0"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
                <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
              </button>
              <button
                type="button"
                onClick={() => setQuickJobOpen(true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs sm:text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 shrink-0"
              >
                <Plus className="w-4 h-4" /> New Job
              </button>
            </div>

            <div className="w-full sm:w-auto sm:order-2 sm:ml-auto">
              <GlobalSearch
                refreshTick={refreshTick}
                onSelectCustomer={(c) => {
                  openCustomer360(c.id);
                }}
                onSelectJob={(j) => {
                  openJobDetail(j.id);
                }}
              />
            </div>
          </div>
        </header>

        <main className="p-4 sm:p-6 flex-1 print:p-0">
          {activePage === 'dashboard' && (
            <DashboardPage
              key={`dash-${refreshTick}`}
              onNavigate={navigateTo}
              onOpenPurchasesAlert={openPurchasesWithAlert}
              onOpenStockStatus={openStockWithStatus}
            />
          )}
          {activePage === 'customers' && selectedCustomerId ? (
            <Customer360Page
              customerId={selectedCustomerId}
              refreshTick={refreshTick}
              onBack={() => navigateTo('customers')}
              onOpenJobDetail={openJobDetail}
              onDataChanged={() => setRefreshTick((n) => n + 1)}
            />
          ) : (
            activePage === 'customers' && (
              <CustomersPage
                role={user.role}
                onOpenHistory={openHistory}
                onOpenCustomer360={openCustomer360}
                refreshTick={refreshTick}
              />
            )
          )}
          {activePage === 'jobs' && selectedJobId ? (
            <JobDetailPage
              jobId={selectedJobId}
              role={user.role}
              refreshTick={refreshTick}
              onBack={() => navigateTo('jobs')}
              onOpenCustomer360={openCustomer360}
              onDataChanged={() => setRefreshTick((n) => n + 1)}
              onDeleted={() => {
                setRefreshTick((n) => n + 1);
                navigateTo('jobs');
              }}
            />
          ) : (
            activePage === 'jobs' && (
              <JobsPage
                role={user.role}
                username={user.username}
                onOpenHistory={openHistory}
                onOpenJobDetail={openJobDetail}
                refreshTick={refreshTick}
              />
            )
          )}
          {activePage === 'receipts' && <ReceiptsPage key={`rcp-${refreshTick}`} role={user.role} onOpenHistory={openHistory} />}
          {activePage === 'vendors' && (
            <VendorsPage
              role={user.role}
              selectedVendorId={selectedVendorId}
              onSelectVendor={openVendor}
              onOpenHistory={openHistory}
              refreshTick={refreshTick}
            />
          )}
          {activePage === 'purchases' && (
            <PurchasesPage
              role={user.role}
              onOpenHistory={openHistory}
              initialAlertState={purchasesAlertState}
            />
          )}
          {activePage === 'vendor-payments' && <VendorPaymentsPage role={user.role} onOpenHistory={openHistory} />}
          {activePage === 'expenses' && (
            <ExpensesPage
              role={user.role}
              refreshTick={refreshTick}
              onOpenHistory={openHistory}
              onDataChanged={() => setRefreshTick((n) => n + 1)}
            />
          )}
          {activePage === 'stock' && (
            <StockPage
              role={user.role}
              refreshTick={refreshTick}
              initialStatusState={stockStatusState}
              onOpenHistory={openHistory}
              onDataChanged={() => setRefreshTick((n) => n + 1)}
            />
          )}
          {activePage === 'follow-ups' && <FollowUpsPage key={`fu-${refreshTick}`} role={user.role} onOpenHistory={openHistory} />}
          {activePage === 'reports' && user.role === 'Admin' && (
            <ReportsPage
              role={user.role}
              refreshTick={refreshTick}
              onOpenCustomer360={openCustomer360}
              onOpenVendor={(vendorId) => openVendor(vendorId)}
            />
          )}
          {activePage === 'activity' && <ActivityPage role={user.role} onOpenHistory={openHistory} />}
          {activePage === 'trash' && user.role === 'Admin' && <TrashPage />}
          {activePage === 'import' && user.role === 'Admin' && <ImportPage />}
          {activePage === 'admin' && user.role === 'Admin' && <AdminSettingsPage />}
        </main>
      </div>

      {/* Top-bar "+ New Job" Modal */}
      <JobFormModal
        open={quickJobOpen}
        onClose={() => setQuickJobOpen(false)}
        userRole={user.role}
        onSaved={({ jobNo }) => {
          setRefreshTick((n) => n + 1);
          showSuccess(jobNo ? `Job ${jobNo} created` : 'Job saved');
        }}
      />

      <HistoryModal target={historyTarget} onClose={() => setHistoryTarget(null)} />
    </div>
  );
}
