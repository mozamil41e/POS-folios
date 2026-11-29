// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App.tsx';
import type { BootstrapPayload, Invoice, OrganizationSettings, Product } from '../../shared/types.ts';
import { admin, CATEGORIES, INVOICE, PRODUCT, SETTINGS } from './fixtures.ts';

// R4.1 safety net: the whole app against a fake server, written against the
// app as it was before the data layer moved to the API client and TanStack
// Query. It must pass unchanged after the move: sign-in, the workspace load,
// a sale that updates stock and lists, a sale that fails and keeps the cart,
// saving settings, and a session that ends.

type Handler = (body: unknown) => { status: number; body?: unknown };

let routes: Record<string, Handler>;
const calls: string[] = [];

function json(status: number, body: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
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
    'GET /api/auth/status': () => ({ status: 200, body: { hasUsers: true, setupTokenRequired: false } }),
    'POST /api/auth/login': () => ({ status: 200, body: { token: 'token-1', user: admin() } }),
    'GET /api/bootstrap': () => ({ status: 200, body: workspace }),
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
});

async function signIn() {
  render(<App />);
  fireEvent.change(await screen.findByLabelText('البريد الإلكتروني'), { target: { value: 'admin@test.local' } });
  fireEvent.change(screen.getByLabelText('كلمة المرور'), { target: { value: 'admin-pass-123' } });
  fireEvent.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));
  // The till opens with the product of the workspace.
  return screen.findByRole('button', { name: new RegExp(PRODUCT.name_ar) });
}

const cartCount = () => within(screen.getByRole('heading', { name: 'فاتورة البيع الحالية' }).parentElement as HTMLElement).getByText(/^\d+$/).textContent;

describe('the app end to end (R4.1 safety net)', () => {
  it('signs in and loads the workspace with the session token', async () => {
    await signIn();
    expect(calls).toContain('GET /api/bootstrap');
    const bootstrap = vi.mocked(window.fetch).mock.calls.find(([input]) => String(input).includes('/api/bootstrap'));
    expect(new Headers(bootstrap?.[1]?.headers).get('Authorization')).toBe('Bearer token-1');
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
    fireEvent.click(screen.getByRole('button', { name: 'إتمام الدفع وطباعة الفاتورة' }));

    expect(await screen.findByText(`تم إصدار الفاتورة ${sold.invoice_number}`)).toBeTruthy();
    const sale = vi.mocked(window.fetch).mock.calls.find(([input]) => String(input).endsWith('/api/invoices'));
    idempotencyKey = new Headers(sale?.[1]?.headers).get('Idempotency-Key');
    expect(idempotencyKey).toMatch(/.{8,}/);
    expect(sent).toMatchObject({ items: [{ product_id: PRODUCT.id, qty: 1 }], payment_method: 'cash' });
    await waitFor(() => expect(cartCount()).toBe('0'));
    expect(screen.getByText(new RegExp(`المخزون 4`))).toBeTruthy();
  });

  it('keeps the cart and says why in Arabic when the server refuses a sale', async () => {
    routes['POST /api/invoices'] = () => ({
      status: 400,
      body: { error: 'INSUFFICIENT_STOCK:x', code: 'INSUFFICIENT_STOCK', line: 1, field: 'qty', available: 0 },
    });
    fireEvent.click(await signIn());
    fireEvent.click(screen.getByRole('button', { name: 'إتمام الدفع وطباعة الفاتورة' }));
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
    fireEvent.click(await screen.findByRole('button', { name: /الإعدادات والطابعة/ }));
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
    expect(await screen.findByRole('button', { name: /صنف آخر/ })).toBeTruthy();
  });
});
