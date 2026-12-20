import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { BrowserRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import type { AuthUser, Invoice, Language } from '../shared/types';
import { translations } from './i18n';
import { canViewCost, hasPermission } from '../shared/permissions';
import { AppNavRail, type NavSection } from './components/AppNavRail';
import { AuthView } from './components/AuthView';
import { PosTerminalView } from './features/pos/PosTerminalView';
import type { ReportsSettingsSubTab } from './features/settings/InvoicesSettingsView';
import { InvoiceReceiptModal } from './components/InvoiceReceiptModal';
import { PublicInvoicePage } from './components/PublicInvoicePage';
import { readStoredDarkMode, storeDarkMode } from './theme';
import { createApiClient } from './api/client';
import { allowedRoutes, allowedSections, pathForSection, pathForTab, routeFor } from './routes';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmProvider } from './ui/ConfirmDialog';
import { Toast, type ToastMessage } from './ui/controls';
import { BrandLoader } from './ui/BrandLoader';
import { LanguageContext } from './i18n-context';
import { lazyScreen } from './stale-build';
import { useWorkspace } from './app/workspace';
import { useTillFullscreen } from './app/useTillFullscreen';
import { salesActions } from './features/sales/actions';
import { inventoryActions } from './features/inventory/actions';
import { purchasesActions } from './features/purchases/actions';
import { usersActions } from './features/users/actions';
import { settingsActions } from './features/settings/actions';
import { productionActions } from './features/production/actions';
import { shiftsActions } from './features/shifts/actions';
import { paperFor } from './features/shifts/ShiftReport';
import { useTillShift } from './features/shifts/useTillShift';

/**
 * Screens loaded when first opened (R4.2, owner's option): the till starts
 * without the code of the reports (over 3,000 lines), sales, stock and
 * purchases screens, which matters on the SUNMI's older Chrome. A page left
 * open across a deploy reloads itself into the new build (src/stale-build.ts).
 */
const DashboardView = lazyScreen(() => import('./features/dashboard/DashboardView').then((m) => m.DashboardView));
const SalesView = lazyScreen(() => import('./features/sales/SalesView').then((m) => m.SalesView));
const InventoryView = lazyScreen(() => import('./features/inventory/InventoryView').then((m) => m.InventoryView));
const PurchasesView = lazyScreen(() => import('./features/purchases/PurchasesView').then((m) => m.PurchasesView));
const ProductionView = lazyScreen(() => import('./features/production/ProductionView').then((m) => m.ProductionView));
const ShiftsView = lazyScreen(() => import('./features/shifts/ShiftsView').then((m) => m.ShiftsView));
const InvoicesSettingsView = lazyScreen(() => import('./features/settings/InvoicesSettingsView').then((m) => m.InvoicesSettingsView));

/**
 * Server data lives in TanStack Query's cache (R4.1). The till does not
 * refetch behind the cashier's back: no retries, no refetch on window focus;
 * the screens refresh by what each save answers, as before.
 */
function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 30_000 }, mutations: { retry: false } },
  });
}

export default function App() {
  const [queryClient] = useState(createQueryClient);
  return (
    <ErrorBoundary lang="ar">
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          {/* The receipt QR's page: no session, the same link as always. */}
          <Route path="/i/:uuid" element={<PublicInvoiceRoute />} />
          <Route path="*" element={<AppShell />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
    </ErrorBoundary>
  );
}

function PublicInvoiceRoute() {
  const { uuid = '' } = useParams();
  return <PublicInvoicePage uuid={uuid} />;
}

function AppShell() {
  const queryClient = useQueryClient();
  const [lang, setLang] = useState<Language>('ar');
  const [darkMode, setDarkMode] = useState(readStoredDarkMode);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  // Asking the server who is signed in, before showing the sign-in screen.
  const [checkingSession, setCheckingSession] = useState(true);

  /**
   * The session is the httpOnly cookie (R4.3): a reload, or Chrome closed and
   * opened again on the till, keeps the cashier signed in (12 hours after the
   * last use, 7 days at most). No session: the sign-in screen.
   */
  useEffect(() => {
    let active = true;
    createApiClient({ onUnauthorized: () => undefined })
      .request<{ user?: AuthUser }>('/api/auth/me')
      .then((body) => {
        if (active && body?.user) setAuthUser(body.user);
      })
      .catch(() => {
        // No session, or no server: the sign-in screen says what follows.
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    storeDarkMode(darkMode);
  }, [darkMode]);

  if (checkingSession) {
    return <BrandLoader label={translations[lang].loading} />;
  }

  if (!authUser) {
    return (
      <AuthView
        lang={lang}
        darkMode={darkMode}
        onToggleLang={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
        // The token in the answer is for API clients; the browser keeps the cookie (R4.3).
        onAuthSuccess={(_token, user) => {
          setAuthUser(user);
        }}
      />
    );
  }

  return (
    <LanguageContext.Provider value={lang}>
    <ConfirmProvider lang={lang}>
    <PosWorkspace
      lang={lang}
      darkMode={darkMode}
      authUser={authUser}
      onToggleLang={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
      onToggleDarkMode={() => setDarkMode((prev) => !prev)}
      onAuthUserUpdated={(nextUser) => {
        setAuthUser(nextUser);
      }}
      onSessionExpired={() => {
        setAuthUser(null);
        // Nothing of this session stays in memory for the next one.
        queryClient.clear();
      }}
    />
    </ConfirmProvider>
    </LanguageContext.Provider>
  );
}

interface PosWorkspaceProps {
  lang: Language;
  darkMode: boolean;
  authUser: AuthUser;
  onToggleLang: () => void;
  onToggleDarkMode: () => void;
  onAuthUserUpdated: (user: AuthUser) => void;
  onSessionExpired: () => void;
}

/**
 * The signed-in app: the navigation, the screen the link opens, the receipt
 * window and the message line. Each screen's saves live with the screen
 * (src/features/<screen>/actions.ts, R4.6e) over one WorkspaceApi.
 */
function PosWorkspace({
  lang,
  darkMode,
  authUser,
  onToggleLang,
  onToggleDarkMode,
  onAuthUserUpdated,
  onSessionExpired,
}: PosWorkspaceProps) {
  /**
   * The link decides the screen (R4.2): /pos, /sales, ... (src/routes.ts).
   * A link this user may not open, or none of ours, shows their first screen
   * and is replaced by its link, as the side navigation used to fall back.
   */
  const location = useLocation();
  const navigate = useNavigate();
  const route = routeFor(location.pathname);
  const permitted = useMemo(() => allowedRoutes(authUser), [authUser]);
  const current = route && route.allowed(authUser) ? route : permitted[0];
  const section: NavSection = current?.section ?? 'pos';
  const settingsTab: ReportsSettingsSubTab = current?.tab ?? 'reports';
  const setSection = useCallback(
    (key: NavSection) => {
      const path = pathForSection(authUser, key);
      if (path) navigate(path);
    },
    [authUser, navigate]
  );
  useEffect(() => {
    if (current && current.path !== route?.path) navigate(current.path, { replace: true });
  }, [current, route, navigate]);

  const [receiptInvoice, setReceiptInvoice] = useState<Invoice | null>(null);
  const [autoPrintModal, setAutoPrintModal] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const till = useTillFullscreen();

  const t = translations[lang];
  const isAr = lang === 'ar';

  // The same permissions as the links (src/routes.ts), one entry per section.
  const navItems = useMemo(() => {
    const labels: Record<NavSection, string> = {
      dashboard: t.navDashboard,
      pos: t.navPos,
      sales: t.navSales,
      shifts: t.navShifts,
      inventory: t.navInventory,
      purchases: t.navPurchases,
      production: t.navProduction,
      invoices: t.navInvoices,
    };
    return allowedSections(authUser).map((key) => [key, labels[key]] as const);
  }, [authUser, t]);

  const isSellOnlyFullscreen = section === 'pos' && till.fullscreen;
  const tillFillsScreen = section === 'pos';

  const notify = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, text, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 3400);
  }, []);

  const openReceipt = useCallback((invoice: Invoice, autoPrint: boolean) => {
    setAutoPrintModal(autoPrint);
    setReceiptInvoice(invoice);
  }, []);

  const { api, client, data, loading, error, reload } = useWorkspace({ userId: authUser.id, lang, notify, onSessionExpired });
  const sales = salesActions(api, openReceipt);
  const inventory = inventoryActions(api);
  const purchases = purchasesActions(api);
  const production = productionActions(api);
  const accounts = usersActions(api, onAuthUserUpdated);
  const settingsSaves = settingsActions(api);
  const shiftSaves = shiftsActions(api);
  // The shift report is printed on the till's roll, with the restaurant's name on top.
  const shiftPaper = paperFor(data?.settings.thermal_width_mm);
  const restaurantName = (isAr ? data?.settings.name_ar : data?.settings.name_en) ?? '';
  const tillShift = useTillShift({ user: authUser, enabled: section === 'pos', actions: shiftSaves, paper: shiftPaper, restaurantName, midnightClose: data?.settings.shift_midnight_close === 1 });

  const handleLogout = async () => {
    try {
      await client.request('/api/auth/logout', { method: 'POST' });
    } catch {
      // Signed out here either way.
    } finally {
      onSessionExpired();
    }
  };

  useEffect(() => {
    const level = data?.settings.font_size;
    document.documentElement.dataset.fontSize =
      level === 'small' || level === 'large' ? level : 'medium';
  }, [data?.settings.font_size]);

  return (
    // On the till (large screens) the app is exactly the screen's height and
    // never scrolls as a page: the products and the cart scroll inside their
    // own panels. `h-full` follows html/body/#root (100%), which on Android
    // Chrome is the height actually visible; `100vh` there can be taller by
    // the address bar and would hide the checkout button under it.
    <div
      className={`min-h-full flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 ${
        tillFillsScreen ? 'lg:h-full' : ''
      } ${isSellOnlyFullscreen ? '' : 'md:ps-22'}`}
    >
      {!isSellOnlyFullscreen && (
        <AppNavRail
          brand={t.brand}
          navLabel={t.mainNavigation}
          items={navItems}
          active={section}
          onSelect={setSection}
          userName={authUser.full_name}
          userDetail={`${isAr ? authUser.role_name_ar : authUser.role_name_en} · ${
            authUser.permissions.length
          }`}
          accountLabel={t.account}
          userOpensSettings={hasPermission(authUser, 'users.manage')}
          usersLabel={t.usersAndPermissions}
          onUserClick={() => {
            if (hasPermission(authUser, 'users.manage')) {
              navigate(pathForTab('users'));
            }
          }}
          darkMode={darkMode}
          themeLabel={darkMode ? t.themeLight : t.themeDark}
          onToggleDarkMode={onToggleDarkMode}
          langLabel={t.langToggle}
          onToggleLang={onToggleLang}
          logoutLabel={t.logout}
          onLogout={() => void handleLogout()}
        />
      )}

      <main
        className={
          tillFillsScreen
            ? 'flex-1 w-full flex flex-col px-3 py-3 lg:min-h-0'
            : 'flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5'
        }
      >
        {/* The restaurant's name and VAT number; left out of the till to give
            its height to the products and the cart. */}
        {data && !tillFillsScreen && (
          <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {isAr ? data.settings.name_ar : data.settings.name_en}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{data.settings.vat_number}</span>
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 h-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
            <div className="lg:col-span-4 h-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
          </div>
        ) : error || !data ? (
          <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-xl p-8 text-center space-y-3">
            <div className="text-sm font-semibold text-red-600 dark:text-red-400">
              {error || 'Unable to load application data.'}
            </div>
            <button
              type="button"
              onClick={reload}
              className="px-4 py-2 text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-lg"
            >
              {t.retry}
            </button>
          </div>
        ) : (
          // A screen that fails shows a message instead of blanking the page;
          // another screen starts afresh (R4.5).
          <ErrorBoundary
            // The resolved screen, not the address: / turning into /pos must not
            // remount the till (and empty a cart being filled).
            key={current?.path ?? 'none'}
            lang={lang}
            onGoHome={section !== 'pos' && pathForSection(authUser, 'pos') ? () => setSection('pos') : undefined}
          >
          <Suspense fallback={<BrandLoader size="inline" label={t.loading} />}>
            {section === 'dashboard' && <DashboardView pageSize={data.settings.table_page_size || 10} onLoad={settingsSaves.loadSalesSummary} />}

            {section === 'pos' && (
              <PosTerminalView
                lang={lang}
                currentUser={authUser}
                products={data.products ?? []}
                categories={data.categories ?? []}
                customers={data.customers ?? []}
                heldCarts={data.heldCarts ?? []}
                isFullscreen={isSellOnlyFullscreen}
                onToggleFullscreen={till.toggle}
                onCheckout={sales.checkout}
                onHoldCart={sales.holdCart}
                onDeleteHeldCart={sales.deleteHeldCart}
                onCreateCustomer={sales.createCustomer}
                onReorderProducts={inventory.reorderProducts}
                onReorderCategories={inventory.reorderCategories}
                onNotify={notify}
                shift={tillShift}
              />
            )}

            {section === 'sales' && (
              <SalesView
                lang={lang}
                currentUser={authUser}
                settings={data.settings}
                products={data.products ?? []}
                customers={data.customers ?? []}
                invoices={data.invoices ?? []}
                canViewCost={canViewCost(authUser)}
                onLoadInvoices={sales.loadInvoices}
                onExportInvoices={sales.exportInvoices}
                onLoadSummary={sales.loadInvoiceSummary}
                onLoadAnalytics={sales.loadInvoiceAnalytics}
                onLoadCustomerTotals={sales.loadCustomerTotals}
                onCreateSale={sales.checkout}
                onCreditNote={sales.creditNote}
                onCreateCustomer={sales.createCustomer}
                onUpdateCustomer={sales.updateCustomer}
                onOpenReceipt={(inv) => openReceipt(inv, false)}
                onNotify={notify}
              />
            )}

            {section === 'inventory' && (
              <InventoryView
                lang={lang}
                currentUser={authUser}
                products={data.products ?? []}
                categories={data.categories ?? []}
                units={data.units ?? []}
                movements={data.movements ?? []}
                pageSize={data.settings.table_page_size || 10}
                canViewCost={canViewCost(authUser)}
                onCreateProduct={inventory.createProduct}
                onUpdateProduct={inventory.updateProduct}
                onStockMovement={inventory.stockMovement}
                onRecordWaste={inventory.recordWaste}
                onSetProductActive={inventory.setProductActive}
                onDeleteProduct={inventory.deleteProduct}
                onLoadInactiveProducts={inventory.loadInactiveProducts}
                onCreateCategory={inventory.createCategory}
                onUpdateCategory={inventory.updateCategory}
                onDeleteCategory={inventory.deleteCategory}
                onReorderCategories={inventory.reorderCategories}
                onCreateUnit={inventory.createUnit}
                onUpdateUnit={inventory.updateUnit}
                onPreviewImport={(csv) => inventory.importProducts(csv, true)}
                onImportProducts={(csv) => inventory.importProducts(csv, false)}
              />
            )}

            {section === 'purchases' && (
              <PurchasesView
                lang={lang}
                currentUser={authUser}
                products={data.products ?? []}
                units={data.units ?? []}
                suppliers={data.suppliers ?? []}
                pageSize={data.settings.table_page_size || 10}
                onLoadPurchases={purchases.loadPurchases}
                onLoadPurchaseSummary={purchases.loadPurchaseSummary}
                onLoadSupplierTotals={purchases.loadSupplierTotals}
                onCreatePurchase={purchases.createPurchase}
                onPayPurchase={purchases.payPurchase}
                onVoidPurchase={purchases.voidPurchase}
                onCreateSupplier={purchases.createSupplier}
                onNotify={notify}
              />
            )}

            {section === 'shifts' && (
              <ShiftsView
                lang={lang}
                pageSize={data.settings.table_page_size || 10}
                paper={shiftPaper}
                restaurantName={restaurantName}
                loadShifts={shiftSaves.loadShifts}
                loadShift={shiftSaves.loadShift}
                addCashMovement={shiftSaves.addCashMovement}
                saveShiftNote={shiftSaves.saveShiftNote}
              />
            )}

            {section === 'production' && (
              <ProductionView
                lang={lang}
                products={data.products ?? []}
                units={data.units ?? []}
                pageSize={data.settings.table_page_size || 10}
                canViewCost={canViewCost(authUser)}
                {...production}
              />
            )}

            {section === 'invoices' && (
              <InvoicesSettingsView
                lang={lang}
                currentUser={authUser}
                tab={settingsTab}
                onTabChange={(tab) => navigate(pathForTab(tab))}
                settings={data.settings}
                invoices={data.invoices ?? []}
                products={data.products ?? []}
                customers={data.customers ?? []}
                suppliers={data.suppliers ?? []}
                purchases={data.purchases ?? []}
                movements={data.movements ?? []}
                vouchers={data.vouchers ?? []}
                users={data.users ?? []}
                roles={data.roles ?? []}
                onCreateVoucher={settingsSaves.createVoucher}
                onVoidVoucher={settingsSaves.voidVoucher}
                onRecordWaste={inventory.recordWaste}
                units={data.units ?? []}
                onUpdateSettings={settingsSaves.updateSettings}
                onCreateUser={accounts.createUser}
                onUpdateUser={accounts.updateUser}
                onDeleteUser={accounts.deleteUser}
                onCreateRole={accounts.createRole}
                onUpdateRole={accounts.updateRole}
                onDeleteRole={accounts.deleteRole}
                onUploadLogo={settingsSaves.uploadLogo}
                onRemoveLogo={settingsSaves.removeLogo}
                onLoadAuditLogs={settingsSaves.loadAuditLogs}
                onLoadReport={settingsSaves.loadReport}
                onDownloadBackup={settingsSaves.downloadBackup}
                onLoadBackupStatus={settingsSaves.loadBackupStatus}
                onNotify={notify}
              />
            )}
          </Suspense>
          </ErrorBoundary>
        )}
      </main>

      {/* The receipt of a sale or a credit note, or one opened from the sales list. */}
      {data && receiptInvoice && (
        <InvoiceReceiptModal
          invoice={receiptInvoice}
          settings={data.settings}
          lang={lang}
          currentUser={authUser}
          autoPrint={autoPrintModal}
          onClose={() => {
            setReceiptInvoice(null);
            setAutoPrintModal(false);
          }}
          onCreditNote={sales.creditNote}
          onNotify={notify}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}
