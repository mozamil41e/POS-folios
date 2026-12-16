// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App.tsx';
import type { BootstrapPayload, Invoice, OrganizationSettings, Product, SalesSummary, Shift } from '../../shared/types.ts';
import { admin, cashier, CATEGORIES, INVOICE, PRODUCT, SETTINGS, SHIFT } from './fixtures.ts';

// R4.1 safety net: the whole app against a fake server, written against the
// app as it was before the data layer moved to the API client and TanStack
// Query, and passing unchanged after the move: sign-in, the workspace load,
// a sale that updates stock and lists, a sale that fails and keeps the cart,
// saving settings, and a session that ends.
// R4.3: the session is the cookie. The first test now checks that no token
// is sent; the last three are new (reload, CSRF on writes, sign-out).

type Handler = (body: unknown) => { status: number; body?: unknown };

let routes: Record<string, Handler>;
const calls: string[] = [];

/** The dashboard's figures (owner, 2026-12-06): a period without documents. */
const EMPTY_SUMMARY: SalesSummary = {
  from: '2026-12-06',
  to: '2026-12-06',
  sales: { count: 0, total: 0, discount: 0, vat: 0, net: 0 },
  returns: { count: 0, total: 0, vat: 0, net: 0 },
  after_returns: { total: 0, vat: 0, net: 0 },
  payments: { cash: 0, card: 0 },
  purchases: { count: 0, net: 0, vat: 0, total: 0, unpaid: 0 },
  vouchers: { receipts: 0, payments: 0 },
  vat_due: 0,
  top_items: [],
  days: [],
  hours: [],
};

function json(status: number, body: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  // Each test opens the app at the site root (R4.2: the link decides the screen).
  window.history.replaceState(null, '', '/');
  calls.length = 0;
  const workspace: BootstrapPayload = {
    settings: SETTINGS,
    products: [{ ...PRODUCT, stock_qty: 5 }],
    categories: CATEGORIES,
    customers: [],
    invoices: [],
    heldCarts: [],
    movements: [],
  };
  routes = {
    // No session cookie yet: the sign-in screen.
    'GET /api/auth/me': () => ({ status: 401, body: { error: 'Authentication required.' } }),
    'GET /api/auth/status': () => ({ status: 200, body: { hasUsers: true, setupTokenRequired: false } }),
    'POST /api/auth/login': () => ({ status: 200, body: { token: 'token-1', user: admin() } }),
    'GET /api/bootstrap': () => ({ status: 200, body: workspace }),
    'GET /api/v1/reports/sales-summary': () => ({ status: 200, body: { data: EMPTY_SUMMARY } }),
    // The drawer's shift is open (owner, 2026-12-16): the till lets a sale go.
    'GET /api/v1/shifts/current': () => ({ status: 200, body: { data: SHIFT } }),
  };
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input), 'http://localhost');
    const key = `${(init?.method ?? 'GET').toUpperCase()} ${url.pathname}`;
    calls.push(key);
    const handler = routes[key];
    if (!handler) return json(404, { error: `no fake route for ${key}` });
    const parsed: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const { status, body } = handler(parsed);
    return json(status, body);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  document.cookie = 'mizan_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
});

async function signIn() {
  render(<App />);
  fireEvent.change(await screen.findByLabelText('البريد الإلكتروني'), { target: { value: 'admin@test.local' } });
  fireEvent.change(screen.getByLabelText('كلمة المرور'), { target: { value: 'admin-pass-123' } });
  fireEvent.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));
  // The manager starts on the dashboard (owner, 2026-12-06), then opens the
  // till, which shows the product of the workspace.
  await screen.findByRole('heading', { name: 'الرئيسية', level: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'نقطة البيع' }));
  return screen.findByRole('button', { name: new RegExp(PRODUCT.name_ar) });
}

const cartCount = () => within(screen.getByRole('heading', { name: 'فاتورة البيع الحالية' }).parentElement as HTMLElement).getByText(/^\d+$/).textContent;

describe('the app end to end (R4.1 safety net)', () => {
  it('signs in and loads the workspace on the session cookie, never sending the token (R4.3)', async () => {
    await signIn();
    expect(calls).toContain('GET /api/bootstrap');
    const bootstrap = vi.mocked(window.fetch).mock.calls.find(([input]) => String(input).includes('/api/bootstrap'));
    expect(new Headers(bootstrap?.[1]?.headers).has('Authorization')).toBe(false);
    expect(bootstrap?.[1]?.credentials).toBe('same-origin');
  });

  it('sells: the receipt opens, the stock and the lists follow the server, the cart empties', async () => {
    const sold: Invoice = { ...INVOICE, id: 30, invoice_number: 'INV-2026-00030' };
    let sent: unknown;
    let idempotencyKey: string | null = null;
    routes['POST /api/invoices'] = (body) => {
      sent = body;
      return {
        status: 201,
        body: { invoice: sold, products: [{ ...PRODUCT, stock_qty: 4 }], invoices: [sold], movements: [] },
      };
    };
    const card = await signIn();
    fireEvent.click(card);
    expect(cartCount()).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'سفري' }));
    fireEvent.click(screen.getByRole('button', { name: 'دفع نقدي' }));

    expect(await screen.findByText(`تم إصدار الفاتورة ${sold.invoice_number}`)).toBeTruthy();
    const sale = vi.mocked(window.fetch).mock.calls.find(([input]) => String(input).endsWith('/api/invoices'));
    idempotencyKey = new Headers(sale?.[1]?.headers).get('Idempotency-Key');
    expect(idempotencyKey).toMatch(/.{8,}/);
    expect(sent).toMatchObject({ items: [{ product_id: PRODUCT.id, qty: 1 }], payment_method: 'cash', order_type: 'takeaway' });
    await waitFor(() => expect(cartCount()).toBe('0'));
    expect(screen.getByText(new RegExp(`المخزون 4`))).toBeTruthy();
  });

  it('keeps the cart and says why in Arabic when the server refuses a sale', async () => {
    routes['POST /api/invoices'] = () => ({
      status: 400,
      body: { error: 'INSUFFICIENT_STOCK:x', code: 'INSUFFICIENT_STOCK', line: 1, field: 'qty', available: 0 },
    });
    fireEvent.click(await signIn());
    fireEvent.click(screen.getByRole('button', { name: 'محلي' }));
    fireEvent.click(screen.getByRole('button', { name: 'دفع شبكة' }));
    await waitFor(() => expect(calls).toContain('POST /api/invoices'));
    expect(await screen.findByText(/المخزون/, { selector: '.fixed *' })).toBeTruthy();
    expect(cartCount()).toBe('1');
  });

  it('saves the settings and shows the new name', async () => {
    let saved: Partial<OrganizationSettings> = {};
    routes['PUT /api/settings'] = (body) => {
      saved = body as Partial<OrganizationSettings>;
      return { status: 200, body: { settings: { ...SETTINGS, ...saved } } };
    };
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: 'التقارير والإعدادات' }));
    fireEvent.click(await screen.findByRole('tab', { name: /الإعدادات والطابعة/ }));
    const name = screen.getByDisplayValue(SETTINGS.name_ar);
    fireEvent.change(name, { target: { value: 'مطعم جديد' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ الإعدادات' }));
    expect(await screen.findByText('تم حفظ الإعدادات')).toBeTruthy();
    expect(saved.name_ar).toBe('مطعم جديد');
    expect(screen.getAllByText('مطعم جديد').length).toBeGreaterThan(0);
  });

  it('goes back to sign-in when the session has ended', async () => {
    routes['GET /api/bootstrap'] = () => ({ status: 401, body: { error: 'Authentication required.' } });
    render(<App />);
    fireEvent.change(await screen.findByLabelText('البريد الإلكتروني'), { target: { value: 'admin@test.local' } });
    fireEvent.change(screen.getByLabelText('كلمة المرور'), { target: { value: 'admin-pass-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));
    await waitFor(() => expect(calls).toContain('GET /api/bootstrap'));
    expect(await screen.findByRole('button', { name: 'تسجيل الدخول' })).toBeTruthy();
  });

  it('stays signed in after a reload: the cookie session opens the till directly (R4.3)', async () => {
    routes['GET /api/auth/me'] = () => ({ status: 200, body: { user: admin() } });
    window.history.replaceState(null, '', '/pos');
    render(<App />);
    expect(await screen.findByRole('button', { name: new RegExp(PRODUCT.name_ar) })).toBeTruthy();
    expect(calls).not.toContain('POST /api/auth/login');
  });

  it('sends the CSRF token from its cookie with a sale (R4.3)', async () => {
    document.cookie = 'mizan_csrf=csrf-abc';
    routes['GET /api/auth/me'] = () => ({ status: 200, body: { user: admin() } });
    routes['POST /api/invoices'] = () => ({ status: 201, body: { invoice: INVOICE, products: [PRODUCT], invoices: [INVOICE], movements: [] } });
    window.history.replaceState(null, '', '/pos');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(PRODUCT.name_ar) }));
    fireEvent.click(screen.getByRole('button', { name: 'سفري' }));
    fireEvent.click(screen.getByRole('button', { name: 'دفع نقدي' }));
    await waitFor(() => expect(calls).toContain('POST /api/invoices'));
    const sale = vi.mocked(window.fetch).mock.calls.find(([input]) => String(input).endsWith('/api/invoices'));
    expect(new Headers(sale?.[1]?.headers).get('X-CSRF-Token')).toBe('csrf-abc');
  });

  it('signs out through the server, which clears the cookie, and shows the sign-in screen (R4.3)', async () => {
    routes['GET /api/auth/me'] = () => ({ status: 200, body: { user: admin() } });
    routes['POST /api/auth/logout'] = () => ({ status: 200, body: { ok: true } });
    window.history.replaceState(null, '', '/pos');
    render(<App />);
    await screen.findByRole('button', { name: new RegExp(PRODUCT.name_ar) });
    fireEvent.click(screen.getByRole('button', { name: admin().full_name }));
    fireEvent.click(screen.getByRole('button', { name: 'خروج' }));
    expect(await screen.findByRole('button', { name: 'تسجيل الدخول' })).toBeTruthy();
    expect(calls).toContain('POST /api/auth/logout');
  });

  it('opens the shift before the first sale (owner, 2026-12-16): no open shift, no payment', async () => {
    let current: Shift | null = null;
    let opened: unknown;
    routes['GET /api/v1/shifts/current'] = () => ({ status: 200, body: { data: current } });
    routes['POST /api/v1/shifts'] = (body) => {
      opened = body;
      current = SHIFT;
      return { status: 201, body: { data: { ...SHIFT, movements: [] } } };
    };
    const card = await signIn();
    // The till finds no shift: the open window comes up by itself, and can be put off.
    const asked = await screen.findByRole('dialog', { name: 'فتح وردية جديدة' });
    fireEvent.click(within(asked).getByRole('button', { name: 'إلغاء' }));
    expect(screen.getByText('لا توجد وردية مفتوحة')).toBeTruthy();
    fireEvent.click(card);
    fireEvent.click(screen.getByRole('button', { name: 'سفري' }));
    expect(screen.getByText('افتح وردية أولاً لتفعيل أزرار الدفع')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'دفع نقدي' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'فتح وردية' }));
    const form = await screen.findByRole('dialog', { name: 'فتح وردية جديدة' });
    fireEvent.change(within(form).getByLabelText('الفكّة الافتتاحية'), { target: { value: '150' } });
    fireEvent.click(within(form).getByRole('button', { name: 'فتح وردية' }));
    expect(await screen.findByText('فُتحت الوردية SHF-2026-00007')).toBeTruthy();
    expect(opened).toEqual({ opening_float: 150 });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('الوردية \u2068SHF-2026-00007\u2069')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'دفع نقدي' }) as HTMLButtonElement).disabled).toBe(false);
    expect(cartCount()).toBe('1');
  });

  it('shows the products the server sends after a reload of the workspace', async () => {
    const other: Product = { ...PRODUCT, id: 99, name_ar: 'صنف آخر', sku: 'OTHER-1' };
    routes['GET /api/bootstrap'] = () => ({
      status: 200,
      body: { settings: SETTINGS, products: [other], categories: CATEGORIES, customers: [], invoices: [], heldCarts: [], movements: [] },
    });
    render(<App />);
    fireEvent.change(await screen.findByLabelText('البريد الإلكتروني'), { target: { value: 'admin@test.local' } });
    fireEvent.change(screen.getByLabelText('كلمة المرور'), { target: { value: 'admin-pass-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));
    // The first screen first: on a slow machine a click before it opens was undone by it (CI, 2026-12-12).
    await screen.findByRole('heading', { name: 'الرئيسية', level: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'نقطة البيع' }));
    expect(await screen.findByRole('button', { name: /صنف آخر/ })).toBeTruthy();
  });
});

describe('one link per screen (R4.2)', () => {
  const signedInAs = (user = admin()) => {
    routes['GET /api/auth/me'] = () => ({ status: 200, body: { user } });
  };

  it('opens the dashboard at /dashboard from the site root for whoever reads the reports (owner, 2026-12-06)', async () => {
    signedInAs();
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'الرئيسية', level: 1 })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
    expect(calls).toContain('GET /api/v1/reports/sales-summary');
  });

  it('sends a cashier who opens /dashboard to the till: the dashboard needs reports.view', async () => {
    signedInAs(cashier());
    window.history.replaceState(null, '', '/dashboard');
    render(<App />);
    await screen.findByRole('button', { name: new RegExp(PRODUCT.name_ar) });
    await waitFor(() => expect(window.location.pathname).toBe('/pos'));
    expect(screen.queryByRole('button', { name: 'الرئيسية' })).toBeNull();
    expect(calls).not.toContain('GET /api/v1/reports/sales-summary');
  });

  it('gives each screen its link, and the back button returns to the previous one', async () => {
    signedInAs();
    window.history.replaceState(null, '', '/pos');
    render(<App />);
    await screen.findByRole('button', { name: new RegExp(PRODUCT.name_ar) });
    fireEvent.click(screen.getByRole('button', { name: 'المبيعات' }));
    expect(await screen.findByText('إدارة المبيعات والعملاء')).toBeTruthy();
    expect(window.location.pathname).toBe('/sales');

    window.history.back();
    expect(await screen.findByRole('button', { name: new RegExp(PRODUCT.name_ar) })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/pos'));
  });

  it('opens a screen straight from its link, a reload included', async () => {
    signedInAs();
    window.history.replaceState(null, '', '/settings');
    render(<App />);
    expect(await screen.findByRole('button', { name: 'حفظ الإعدادات' })).toBeTruthy();
    expect(window.location.pathname).toBe('/settings');
  });

  it("sends a cashier who opens a screen they may not see to their first one, and an unknown link too", async () => {
    signedInAs(cashier());
    window.history.replaceState(null, '', '/settings');
    render(<App />);
    await screen.findByRole('button', { name: new RegExp(PRODUCT.name_ar) });
    await waitFor(() => expect(window.location.pathname).toBe('/pos'));
    expect(screen.queryByRole('button', { name: 'حفظ الإعدادات' })).toBeNull();
  });

  it('follows the links of the tabs, and the account menu opens /users', async () => {
    signedInAs();
    routes['GET /api/v1/audit-logs'] = () => ({ status: 200, body: { data: [], meta: { page: 1, pageSize: 10, total: 0 } } });
    window.history.replaceState(null, '', '/reports');
    render(<App />);
    fireEvent.click(await screen.findByRole('tab', { name: /سجل التدقيق/ }));
    await waitFor(() => expect(window.location.pathname).toBe('/audit'));
    fireEvent.click(screen.getByRole('button', { name: admin().full_name }));
    fireEvent.click(within(screen.getByRole('group', { name: 'الحساب' })).getByRole('button', { name: 'المستخدمون والصلاحيات' }));
    await waitFor(() => expect(window.location.pathname).toBe('/users'));
  });
});
