import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AuthUser,
  BootstrapPayload,
  Category,
  Invoice,
  InvoiceSubtype,
  Language,
  OrganizationSettings,
  PaymentMethod,
  PermissionKey,
  Purchase,
  PurchasePaymentStatus,
  RoleRecord,
  AuditLogEntry,
  Voucher,
  VoucherChannel,
  VoucherType,
} from '../shared/types';
import { translations } from './i18n';
import type { ImportReport } from '../shared/schemas/product-import';
import { canViewCost, hasAnyPermission, hasPermission } from '../shared/permissions';
import { AppNavRail, type NavSection } from './components/AppNavRail';
import type { AuditLogPage, AuditLogQuery } from './components/AuditLogView';
import { AuthView } from './components/AuthView';
import { PosTerminalView } from './components/PosTerminalView';
import type { ReportsSettingsSubTab } from './components/InvoicesSettingsView';
import { InvoiceReceiptModal } from './components/InvoiceReceiptModal';
import { PublicInvoicePage } from './components/PublicInvoicePage';
import { readStoredDarkMode, storeDarkMode } from './theme';
import { ApiError, createApiClient, errorMessage, jsonRequest } from './api/client';
import { allowedRoutes, pathForSection, pathForTab, routeFor } from './routes';

/**
 * Screens loaded when first opened (R4.2, owner's option): the till starts
 * without the code of the reports (over 3,000 lines), sales, stock and
 * purchases screens, which matters on the SUNMI's older Chrome.
 */
const SalesView = lazy(() => import('./components/SalesView').then((m) => ({ default: m.SalesView })));
const InventoryView = lazy(() => import('./components/InventoryView').then((m) => ({ default: m.InventoryView })));
const PurchasesView = lazy(() => import('./components/PurchasesView').then((m) => ({ default: m.PurchasesView })));
const InvoicesSettingsView = lazy(() =>
  import('./components/InvoicesSettingsView').then((m) => ({ default: m.InvoicesSettingsView }))
);

type ActiveSection = NavSection;

interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'error';
}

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
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          {/* The receipt QR's page: no session, the same link as always. */}
          <Route path="/i/:uuid" element={<PublicInvoiceRoute />} />
          <Route path="*" element={<AppShell />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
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
    return (
      <div role="status" className="min-h-full flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500 dark:text-slate-400">
        {lang === 'ar' ? 'جاري التحميل...' : 'Loading...'}
      </div>
    );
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
  const section: ActiveSection = current?.section ?? 'pos';
  const settingsTab: ReportsSettingsSubTab = current?.tab ?? 'reports';
  const setSection = useCallback(
    (key: ActiveSection) => {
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
  const [posFullscreen, setPosFullscreen] = useState(false);
  const nativeFullscreenEnteredRef = useRef(false);

  const t = translations[lang];
  const isAr = lang === 'ar';

  const allowedNavItems = useMemo(() => {
    const items: Array<[ActiveSection, string]> = [];
    if (hasPermission(authUser, 'pos.access')) {
      items.push(['pos', t.navPos]);
    }
    if (hasAnyPermission(authUser, ['sales.view', 'sales.return', 'customers.manage'])) {
      items.push(['sales', t.navSales]);
    }
    if (hasAnyPermission(authUser, ['inventory.view', 'inventory.manage', 'inventory.adjust'])) {
      items.push(['inventory', t.navInventory]);
    }
    if (hasAnyPermission(authUser, ['purchases.view', 'purchases.manage'])) {
      items.push(['purchases', t.navPurchases]);
    }
    if (hasAnyPermission(authUser, ['reports.view', 'settings.manage', 'users.manage', 'audit.view'])) {
      items.push(['invoices', t.navInvoices]);
    }
    return items;
  }, [authUser, t]);

  const isSellOnlyFullscreen = section === 'pos' && posFullscreen;
  const tillFillsScreen = section === 'pos';

  const togglePosFullscreen = useCallback(() => {
    const next = !posFullscreen;
    setPosFullscreen(next);
    if (next) {
      try {
        const req = document.documentElement.requestFullscreen?.();
        if (req && typeof req.then === 'function') {
          req
            .then(() => {
              nativeFullscreenEnteredRef.current = true;
            })
            .catch(() => {
              nativeFullscreenEnteredRef.current = false;
            });
        }
      } catch {
        nativeFullscreenEnteredRef.current = false;
      }
    } else {
      nativeFullscreenEnteredRef.current = false;
      try {
        if (document.fullscreenElement) {
          void document.exitFullscreen?.();
        }
      } catch {
        // Ignore browser fullscreen exit errors
      }
    }
  }, [posFullscreen]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      if (nativeFullscreenEnteredRef.current && !document.fullscreenElement) {
        nativeFullscreenEnteredRef.current = false;
        setPosFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      if (nativeFullscreenEnteredRef.current && document.fullscreenElement) {
        nativeFullscreenEnteredRef.current = false;
        try {
          void document.exitFullscreen?.();
        } catch {
          // Ignore browser fullscreen exit errors
        }
      }
    };
  }, []);

  const notify = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, text, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 3400);
  }, []);

  // R4.1: every request goes through one client; a 401 ends the session.
  // R4.3: the session is the cookie; writes carry the CSRF token.
  const client = useMemo(() => createApiClient({ onUnauthorized: onSessionExpired }), [onSessionExpired]);
  const queryClient = useQueryClient();

  /**
   * The workspace (GET /api/bootstrap) in the query cache, per user (R4.1).
   * Each save puts the lists the server answered into it with setData, so
   * the screens see the same data, in the same shape, as before.
   */
  const workspaceKey = useMemo(() => ['workspace', authUser.id] as const, [authUser.id]);
  const workspace = useQuery({
    queryKey: workspaceKey,
    queryFn: () => client.request<BootstrapPayload>('/api/bootstrap'),
  });
  const data = workspace.data ?? null;
  const loading = workspace.isPending;
  const error = workspace.isError ? errorMessage(workspace.error, lang, 'Failed to load workspace data.') : null;
  const fetchBootstrap = () => void workspace.refetch();
  const setData = useCallback(
    (update: (prev: BootstrapPayload | null) => BootstrapPayload | null) => {
      queryClient.setQueryData<BootstrapPayload>(workspaceKey, (prev) => update(prev ?? null) ?? prev);
    },
    [queryClient, workspaceKey]
  );

  /** A failure the user should hear about: everything but a 401, which already ended the session. */
  const reportFailure = useCallback(
    (err: unknown, fallback: string) => {
      if (err instanceof ApiError && err.status === 401) return;
      notify(errorMessage(err, lang, fallback), 'error');
    },
    [notify, lang]
  );

  /** One page of the audit log (R3.4, GET /api/v1/audit-logs); null after a failure, already reported. */
  const handleLoadAuditLogs = useCallback(
    async (query: AuditLogQuery): Promise<AuditLogPage | null> => {
      const params = new URLSearchParams({ page: String(query.page), pageSize: String(query.pageSize) });
      if (query.from) params.set('from', query.from);
      if (query.to) params.set('to', query.to);
      if (query.userId) params.set('user_id', String(query.userId));
      if (query.action) params.set('action', query.action);
      try {
        const body = await client.request<{ data: AuditLogEntry[]; meta?: { total?: number } }>(`/api/v1/audit-logs?${params.toString()}`);
        return { rows: body.data, total: body.meta?.total ?? body.data.length };
      } catch (err) {
        reportFailure(err, isAr ? 'تعذّر تحميل سجل التدقيق' : 'Could not load the audit log');
        return null;
      }
    },
    [client, reportFailure, isAr]
  );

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

  /**
   * One contract for every mutation (R1.6, H1): a failure (HTTP error, bad JSON
   * or no network) is reported here and the caller gets null. Screens rely on
   * the boolean/number the handlers return and only clear carts, forms or
   * modals after a confirmed success.
   */
  const callApi = async <T extends object>(
    url: string,
    init: RequestInit,
    fallbackError: string
  ): Promise<T | null> => {
    try {
      const body = await client.request<T | null>(url, init);
      // An answer without a body is a failure for a save (as before R4.1).
      if (body === null) notify(fallbackError, 'error');
      return body;
    } catch (err) {
      // Known error codes are shown in the user's language (R1.10), in either
      // error shape (the current routes', API v1's).
      reportFailure(err, fallbackError);
      return null;
    }
  };

  const handleCheckout = async ({
    idempotency_key: idempotencyKey,
    ...payload
  }: {
    items: Array<{ product_id: number; qty: number }>;
    invoice_subtype: InvoiceSubtype;
    payment_method: PaymentMethod;
    cash_amount: number;
    discount_total: number;
    customer_id: number | null;
    idempotency_key: string;
  }): Promise<boolean> => {
    // R2.5a: the key goes in the Idempotency-Key header, not in the sale itself.
    const body = await callApi<{
      invoice?: Invoice;
      settings?: OrganizationSettings;
      products?: BootstrapPayload['products'];
      invoices?: BootstrapPayload['invoices'];
      movements?: BootstrapPayload['movements'];
    }>('/api/invoices', jsonRequest('POST', payload, { 'Idempotency-Key': idempotencyKey }), 'Checkout failed');
    if (!body) return false;
    setData((prev) =>
      prev
        ? {
            ...prev,
            settings: body.settings ?? prev.settings,
            products: body.products ?? prev.products,
            invoices: body.invoices ?? prev.invoices,
            movements: body.movements ?? prev.movements,
          }
        : prev
    );
    if (body.invoice) {
      const shouldAutoPrint = (body.settings?.auto_print_receipt ?? data?.settings.auto_print_receipt) === 1;
      setAutoPrintModal(shouldAutoPrint);
      setReceiptInvoice(body.invoice);
      notify(
        isAr
          ? `تم إصدار الفاتورة ${body.invoice.invoice_number}`
          : `Issued ${body.invoice.invoice_number}`
      );
    }
    return true;
  };

  const handleHoldCart = async (payload: {
    label: string;
    items: Array<{ product_id: number; qty: number }>;
    discount: number;
    customer_id: number | null;
    invoice_subtype: InvoiceSubtype;
  }): Promise<boolean> => {
    const body = await callApi<{ heldCarts?: BootstrapPayload['heldCarts'] }>(
      '/api/carts/hold',
      jsonRequest('POST', payload),
      'Failed to hold the order'
    );
    if (!body) return false;
    if (body.heldCarts) {
      setData((prev) => (prev ? { ...prev, heldCarts: body.heldCarts! } : prev));
    }
    return true;
  };

  const handleDeleteHeldCart = async (id: number): Promise<boolean> => {
    const body = await callApi<{ heldCarts?: BootstrapPayload['heldCarts'] }>(
      `/api/carts/hold/${id}`,
      { method: 'DELETE' },
      'Failed to remove the held order'
    );
    if (!body) return false;
    if (body.heldCarts) {
      setData((prev) => (prev ? { ...prev, heldCarts: body.heldCarts! } : prev));
    }
    return true;
  };

  /** Returns the new customer's id, or 0 when it was not saved. */
  const handleCreateCustomer = async (payload: {
    name_ar: string;
    name_en: string;
    vat_number: string;
    cr_number: string;
    address_ar: string;
    phone: string;
  }): Promise<number> => {
    const body = await callApi<{
      customerId?: number;
      customers?: BootstrapPayload['customers'];
    }>('/api/customers', jsonRequest('POST', payload), 'Failed to add customer');
    if (!body) return 0;
    if (body.customers) {
      setData((prev) => (prev ? { ...prev, customers: body.customers! } : prev));
    }
    notify(isAr ? 'تمت إضافة العميل' : 'Customer added');
    return body.customerId ?? 0;
  };

  const handleUpdateCustomer = async (
    id: number,
    payload: {
      name_ar: string;
      name_en: string;
      vat_number: string;
      cr_number: string;
      address_ar: string;
      phone: string;
    }
  ): Promise<boolean> => {
    const body = await callApi<{ customers?: BootstrapPayload['customers'] }>(
      `/api/customers/${id}`,
      jsonRequest('PUT', payload),
      'Failed to update customer'
    );
    if (!body) return false;
    if (body.customers) {
      setData((prev) => (prev ? { ...prev, customers: body.customers! } : prev));
    }
    notify(isAr ? 'تم تحديث بيانات العميل' : 'Customer updated');
    return true;
  };

  /** Product and category responses may carry either list; merge what came back. */
  const mergeCatalog = (body: {
    products?: BootstrapPayload['products'];
    categories?: BootstrapPayload['categories'];
    movements?: BootstrapPayload['movements'];
  }) =>
    setData((prev) =>
      prev
        ? {
            ...prev,
            products: body.products ?? prev.products,
            categories: body.categories ?? prev.categories,
            movements: body.movements ?? prev.movements,
          }
        : prev
    );

  const handleCreateProduct = async (payload: Record<string, unknown>): Promise<boolean> => {
    const body = await callApi<{
      products?: BootstrapPayload['products'];
      categories?: BootstrapPayload['categories'];
      movements?: BootstrapPayload['movements'];
    }>('/api/products', jsonRequest('POST', payload), 'Failed to add product');
    if (!body) return false;
    mergeCatalog(body);
    notify(isAr ? 'تمت إضافة الصنف بنجاح' : 'Product added');
    return true;
  };

  const handleUpdateProduct = async (
    id: number,
    payload: Record<string, unknown>
  ): Promise<boolean> => {
    const body = await callApi<{
      products?: BootstrapPayload['products'];
      categories?: BootstrapPayload['categories'];
    }>(`/api/products/${id}`, jsonRequest('PUT', payload), 'Failed to update product');
    if (!body) return false;
    mergeCatalog(body);
    notify(isAr ? 'تم تحديث بيانات الصنف' : 'Product updated');
    return true;
  };

  /**
   * CSV import (R2.4a): `dryRun` asks for the preview report; otherwise all rows
   * are added at once. A rejected file comes back as 400 IMPORT_INVALID.
   */
  const handleImportProducts = async (csv: string, dryRun: boolean): Promise<ImportReport | null> => {
    const body = await callApi<
      ImportReport & {
        products?: BootstrapPayload['products'];
        categories?: BootstrapPayload['categories'];
        movements?: BootstrapPayload['movements'];
      }
    >('/api/products/import', jsonRequest('POST', { csv, dryRun }), 'Import failed');
    if (!body) return null;
    if (!dryRun) {
      mergeCatalog(body);
      notify(isAr ? `تم استيراد ${body.imported} صنف` : `${body.imported} products imported`);
    }
    return body;
  };

  // Product categories (R1.11c).
  const handleCreateCategory = async (payload: { name_ar: string; name_en: string }): Promise<number> => {
    const body = await callApi<{
      category?: Category;
      categories?: BootstrapPayload['categories'];
    }>('/api/categories', jsonRequest('POST', payload), 'Failed to add category');
    if (!body) return 0;
    mergeCatalog(body);
    notify(isAr ? 'تمت إضافة التصنيف' : 'Category added');
    return body.category?.id ?? 0;
  };

  const handleUpdateCategory = async (
    id: number,
    payload: { name_ar: string; name_en: string }
  ): Promise<boolean> => {
    const body = await callApi<{
      categories?: BootstrapPayload['categories'];
      products?: BootstrapPayload['products'];
    }>(`/api/categories/${id}`, jsonRequest('PUT', payload), 'Failed to update category');
    if (!body) return false;
    mergeCatalog(body);
    notify(isAr ? 'تم تحديث التصنيف وأصنافه' : 'Category and its products updated');
    return true;
  };

  const handleDeleteCategory = async (id: number): Promise<boolean> => {
    const body = await callApi<{ categories?: BootstrapPayload['categories'] }>(
      `/api/categories/${id}`,
      { method: 'DELETE' },
      'Failed to delete category'
    );
    if (!body) return false;
    mergeCatalog(body);
    notify(isAr ? 'تم حذف التصنيف' : 'Category deleted');
    return true;
  };

  const handleReorderCategories = async (ids: number[]): Promise<boolean> => {
    const body = await callApi<{ categories?: BootstrapPayload['categories'] }>(
      '/api/categories/order',
      jsonRequest('POST', { ids }),
      'Failed to reorder categories'
    );
    if (!body) return false;
    mergeCatalog(body);
    return true;
  };

  const handleStockMovement = async (payload: {
    product_id: number;
    type: 'purchase' | 'adjustment' | 'return';
    qty: number;
    notes: string;
    reference_no?: string;
  }): Promise<boolean> => {
    const body = await callApi<{
      products?: BootstrapPayload['products'];
      movements?: BootstrapPayload['movements'];
    }>('/api/inventory/movement', jsonRequest('POST', payload), 'Movement failed');
    if (!body) return false;
    setData((prev) =>
      prev
        ? {
            ...prev,
            products: body.products ?? prev.products,
            movements: body.movements ?? prev.movements,
          }
        : prev
    );
    notify(isAr ? 'تم تحديث الرصيد المخزني' : 'Stock updated');
    return true;
  };

  /** Returns the new supplier's id, or 0 when it was not saved. */
  const handleCreateSupplier = async (payload: {
    name_ar: string;
    name_en: string;
    vat_number: string;
    cr_number: string;
    phone: string;
    email: string;
    address_ar: string;
  }): Promise<number> => {
    const body = await callApi<{
      supplierId?: number;
      suppliers?: BootstrapPayload['suppliers'];
    }>('/api/suppliers', jsonRequest('POST', payload), 'Failed to add supplier');
    if (!body) return 0;
    if (body.suppliers) {
      setData((prev) => (prev ? { ...prev, suppliers: body.suppliers! } : prev));
    }
    notify(isAr ? 'تمت إضافة المورد بنجاح' : 'Supplier added');
    return body.supplierId ?? 0;
  };

  const handleCreatePurchase = async (payload: {
    supplier_id: number;
    supplier_invoice_no: string;
    payment_status: PurchasePaymentStatus;
    paid_amount: number;
    notes: string;
    items: Array<{ product_id: number; qty: number; unit_cost: number; tax_rate: number }>;
  }): Promise<boolean> => {
    const body = await callApi<{
      purchase?: Purchase;
      purchases?: BootstrapPayload['purchases'];
      products?: BootstrapPayload['products'];
      movements?: BootstrapPayload['movements'];
    }>('/api/purchases', jsonRequest('POST', payload), 'Failed to record purchase');
    if (!body) return false;
    setData((prev) =>
      prev
        ? {
            ...prev,
            purchases: body.purchases ?? prev.purchases,
            products: body.products ?? prev.products,
            movements: body.movements ?? prev.movements,
          }
        : prev
    );
    notify(
      isAr
        ? `تم تسجيل فاتورة المشتريات ${body.purchase?.purchase_number ?? ''} وتحديث المخزون`
        : `Purchase ${body.purchase?.purchase_number ?? ''} recorded & stock updated`
    );
    return true;
  };

  const handlePayPurchase = async (purchaseId: number, amount: number): Promise<boolean> => {
    const body = await callApi<{ purchases?: BootstrapPayload['purchases'] }>(
      `/api/purchases/${purchaseId}/pay`,
      jsonRequest('POST', { amount }),
      'Payment failed'
    );
    if (!body) return false;
    if (body.purchases) {
      setData((prev) => (prev ? { ...prev, purchases: body.purchases! } : prev));
    }
    notify(isAr ? 'تم تسجيل دفعة السداد للمورد' : 'Supplier payment recorded');
    return true;
  };

  const handleCreateVoucher = async (payload: {
    voucher_type: VoucherType;
    payment_channel: VoucherChannel;
    party_name: string;
    category: string;
    amount: number;
    notes: string;
    voucher_date: string;
  }): Promise<boolean> => {
    const body = await callApi<{ vouchers?: Voucher[] }>(
      '/api/vouchers',
      jsonRequest('POST', payload),
      'Failed to save voucher'
    );
    if (!body) return false;
    if (body.vouchers) {
      setData((prev) => (prev ? { ...prev, vouchers: body.vouchers! } : prev));
    }
    notify(isAr ? 'تم حفظ السند بنجاح' : 'Voucher saved');
    return true;
  };

  // Vouchers are voided with a reason, never deleted (R1.8).
  const handleVoidVoucher = async (id: number, reason: string): Promise<boolean> => {
    const body = await callApi<{ vouchers?: Voucher[] }>(
      `/api/vouchers/${id}/void`,
      jsonRequest('POST', { reason }),
      'Failed to void voucher'
    );
    if (!body) return false;
    if (body.vouchers) {
      setData((prev) => (prev ? { ...prev, vouchers: body.vouchers! } : prev));
    }
    notify(isAr ? 'تم إلغاء السند' : 'Voucher voided');
    return true;
  };

  const handleUpdateSettings = async (
    payload: Partial<OrganizationSettings>
  ): Promise<boolean> => {
    const body = await callApi<{ settings?: OrganizationSettings }>(
      '/api/settings',
      jsonRequest('PUT', payload),
      'Failed to update settings'
    );
    if (!body) return false;
    if (body.settings) {
      setData((prev) => (prev ? { ...prev, settings: body.settings! } : prev));
    }
    notify(isAr ? 'تم حفظ الإعدادات' : 'Settings saved');
    return true;
  };

  /** The restaurant's logo (owner, 2026-11-30): its own API v1 routes; the answer is the settings. */
  const handleUploadLogo = async (image: string): Promise<boolean> => {
    const body = await callApi<{ data?: OrganizationSettings }>(
      '/api/v1/settings/logo',
      jsonRequest('PUT', { image }),
      isAr ? 'تعذّر حفظ الشعار' : 'Could not save the logo'
    );
    if (!body?.data) return false;
    const settings = body.data;
    setData((prev) => (prev ? { ...prev, settings } : prev));
    notify(isAr ? 'تم حفظ الشعار' : 'Logo saved');
    return true;
  };

  const handleRemoveLogo = async (): Promise<boolean> => {
    const body = await callApi<{ data?: OrganizationSettings }>(
      '/api/v1/settings/logo',
      { method: 'DELETE' },
      isAr ? 'تعذّر حذف الشعار' : 'Could not remove the logo'
    );
    if (!body?.data) return false;
    const settings = body.data;
    setData((prev) => (prev ? { ...prev, settings } : prev));
    notify(isAr ? 'تم حذف الشعار' : 'Logo removed');
    return true;
  };

  const handleCreditNote = async (invoiceId: number): Promise<boolean> => {
    const body = await callApi<{
      invoice?: Invoice;
      settings?: OrganizationSettings;
      products?: BootstrapPayload['products'];
      invoices?: Invoice[];
      movements?: BootstrapPayload['movements'];
    }>(`/api/invoices/${invoiceId}/credit-note`, { method: 'POST' }, 'Credit note failed');
    if (!body) return false;
    setData((prev) =>
      prev
        ? {
            ...prev,
            settings: body.settings ?? prev.settings,
            products: body.products ?? prev.products,
            invoices: body.invoices ?? prev.invoices,
            movements: body.movements ?? prev.movements,
          }
        : prev
    );
    if (body.invoice) {
      notify(
        isAr
          ? `تم إصدار إشعار دائن ${body.invoice.invoice_number}`
          : `Issued Credit Note ${body.invoice.invoice_number}`
      );
      // Show the credit note's receipt; it is printed on demand, never automatically.
      setAutoPrintModal(false);
      setReceiptInvoice(body.invoice);
    }
    return true;
  };

  const handleCreateUser = async (payload: {
    full_name: string;
    email: string;
    phone: string;
    password: string;
    role_id: number;
    is_active: boolean;
  }): Promise<boolean> => {
    const body = await callApi<{
      users?: BootstrapPayload['users'];
      roles?: BootstrapPayload['roles'];
    }>('/api/users', jsonRequest('POST', payload), 'Failed to create user');
    if (!body) return false;
    setData((prev) =>
      prev
        ? {
            ...prev,
            users: body.users ?? prev.users,
            roles: body.roles ?? prev.roles,
          }
        : prev
    );
    notify(isAr ? 'تمت إضافة المستخدم بنجاح' : 'User created successfully');
    return true;
  };

  const handleUpdateUser = async (
    id: number,
    payload: {
      full_name: string;
      email: string;
      phone: string;
      password?: string;
      role_id: number;
      is_active: boolean;
    }
  ): Promise<boolean> => {
    const body = await callApi<{
      users?: BootstrapPayload['users'];
      roles?: BootstrapPayload['roles'];
      currentUser?: AuthUser;
    }>(`/api/users/${id}`, jsonRequest('PUT', payload), 'Failed to update user');
    if (!body) return false;
    setData((prev) =>
      prev
        ? {
            ...prev,
            users: body.users ?? prev.users,
            roles: body.roles ?? prev.roles,
          }
        : prev
    );
    if (body.currentUser) {
      onAuthUserUpdated(body.currentUser);
    }
    notify(isAr ? 'تم تحديث بيانات المستخدم' : 'User updated');
    return true;
  };

  const handleDeleteUser = async (id: number): Promise<boolean> => {
    const body = await callApi<{
      users?: BootstrapPayload['users'];
      roles?: BootstrapPayload['roles'];
    }>(`/api/users/${id}`, { method: 'DELETE' }, 'Failed to delete user');
    if (!body) return false;
    setData((prev) =>
      prev
        ? {
            ...prev,
            users: body.users ?? prev.users,
            roles: body.roles ?? prev.roles,
          }
        : prev
    );
    notify(isAr ? 'تم حذف المستخدم' : 'User deleted');
    return true;
  };

  const handleCreateRole = async (payload: {
    name_ar: string;
    name_en: string;
    description_ar: string;
    description_en: string;
    permissions: PermissionKey[];
  }): Promise<RoleRecord | null> => {
    const body = await callApi<{
      role?: RoleRecord;
      roles?: BootstrapPayload['roles'];
    }>('/api/roles', jsonRequest('POST', payload), 'Failed to create role');
    if (!body) return null;
    setData((prev) =>
      prev
        ? {
            ...prev,
            roles: body.roles ?? prev.roles,
          }
        : prev
    );
    notify(isAr ? 'تم إنشاء الدور الوظيفي' : 'Role created');
    return body.role ?? null;
  };

  const handleUpdateRole = async (
    id: number,
    payload: {
      name_ar: string;
      name_en: string;
      description_ar: string;
      description_en: string;
      permissions: PermissionKey[];
    }
  ): Promise<boolean> => {
    const body = await callApi<{
      roles?: BootstrapPayload['roles'];
      users?: BootstrapPayload['users'];
      currentUser?: AuthUser;
    }>(`/api/roles/${id}`, jsonRequest('PUT', payload), 'Failed to update role');
    if (!body) return false;
    setData((prev) =>
      prev
        ? {
            ...prev,
            roles: body.roles ?? prev.roles,
            users: body.users ?? prev.users,
          }
        : prev
    );
    if (body.currentUser) {
      onAuthUserUpdated(body.currentUser);
    }
    notify(isAr ? 'تم حفظ صلاحيات الدور بنجاح' : 'Role permissions saved');
    return true;
  };

  const handleDeleteRole = async (id: number): Promise<boolean> => {
    const body = await callApi<{ roles?: BootstrapPayload['roles'] }>(
      `/api/roles/${id}`,
      { method: 'DELETE' },
      'Failed to delete role'
    );
    if (!body) return false;
    setData((prev) =>
      prev
        ? {
            ...prev,
            roles: body.roles ?? prev.roles,
          }
        : prev
    );
    notify(isAr ? 'تم حذف الدور' : 'Role deleted');
    return true;
  };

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
          items={allowedNavItems}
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

      {/* Main Content */}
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
              onClick={fetchBootstrap}
              className="px-4 py-2 text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-lg"
            >
              {isAr ? 'إعادة المحاولة' : 'Retry'}
            </button>
          </div>
        ) : (
          <Suspense
            fallback={
              <div role="status" className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
                {isAr ? 'جاري التحميل...' : 'Loading...'}
              </div>
            }
          >
            {section === 'pos' && (
              <PosTerminalView
                lang={lang}
                currentUser={authUser}
                products={data.products ?? []}
                categories={data.categories ?? []}
                customers={data.customers ?? []}
                heldCarts={data.heldCarts ?? []}
                isFullscreen={isSellOnlyFullscreen}
                onToggleFullscreen={togglePosFullscreen}
                onCheckout={handleCheckout}
                onHoldCart={handleHoldCart}
                onDeleteHeldCart={handleDeleteHeldCart}
                onCreateCustomer={handleCreateCustomer}
                onNotify={notify}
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
                onCreateSale={handleCheckout}
                onCreditNote={handleCreditNote}
                onCreateCustomer={handleCreateCustomer}
                onUpdateCustomer={handleUpdateCustomer}
                onOpenReceipt={(inv) => {
                  setAutoPrintModal(false);
                  setReceiptInvoice(inv);
                }}
                onNotify={notify}
              />
            )}

            {section === 'inventory' && (
              <InventoryView
                lang={lang}
                currentUser={authUser}
                products={data.products ?? []}
                categories={data.categories ?? []}
                movements={data.movements ?? []}
                pageSize={data.settings.table_page_size || 10}
                canViewCost={canViewCost(authUser)}
                onCreateProduct={handleCreateProduct}
                onUpdateProduct={handleUpdateProduct}
                onStockMovement={handleStockMovement}
                onCreateCategory={handleCreateCategory}
                onUpdateCategory={handleUpdateCategory}
                onDeleteCategory={handleDeleteCategory}
                onReorderCategories={handleReorderCategories}
                onPreviewImport={(csv) => handleImportProducts(csv, true)}
                onImportProducts={(csv) => handleImportProducts(csv, false)}
              />
            )}

            {section === 'purchases' && (
              <PurchasesView
                lang={lang}
                currentUser={authUser}
                products={data.products ?? []}
                suppliers={data.suppliers ?? []}
                purchases={data.purchases ?? []}
                pageSize={data.settings.table_page_size || 10}
                onCreatePurchase={handleCreatePurchase}
                onPayPurchase={handlePayPurchase}
                onCreateSupplier={handleCreateSupplier}
                onNotify={notify}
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
                onCreateVoucher={handleCreateVoucher}
                onVoidVoucher={handleVoidVoucher}
                onStockMovement={handleStockMovement}
                onUpdateSettings={handleUpdateSettings}
                onCreateUser={handleCreateUser}
                onUpdateUser={handleUpdateUser}
                onDeleteUser={handleDeleteUser}
                onCreateRole={handleCreateRole}
                onUpdateRole={handleUpdateRole}
                onDeleteRole={handleDeleteRole}
                onUploadLogo={handleUploadLogo}
                onRemoveLogo={handleRemoveLogo}
                onLoadAuditLogs={handleLoadAuditLogs}
                onNotify={notify}
              />
            )}
          </Suspense>
        )}
      </main>

      {/* Receipt Print Modal */}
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
          onCreditNote={handleCreditNote}
          onNotify={notify}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        // Taps pass through: on the till this corner is the checkout button.
        <div className="fixed bottom-5 end-5 z-50 max-w-sm pointer-events-none">
          <div
            className={`px-4 py-3 rounded-xl border text-xs font-medium shadow-md ${
              toast.tone === 'error'
                ? 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                : 'bg-slate-900 dark:bg-white border-slate-800 dark:border-slate-200 text-white dark:text-slate-900'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}
    </div>
  );
}
