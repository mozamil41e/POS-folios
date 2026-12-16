// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App.tsx';
import type { AuthUser, BootstrapPayload, Invoice, RoleRecord } from '../../shared/types.ts';
import { admin, CATEGORIES, CUSTOMER, INVOICE, PRODUCT, SETTINGS, SHIFT } from './fixtures.ts';
import type { TillShift } from '../../src/features/shifts/useTillShift.ts';

// R4.6e: every save App hands to the screens, written before the save
// functions moved out of App.tsx and kept unchanged after. The screens are
// stand-ins that keep the props App gives them; each case calls one save the
// way its screen does, against a fake server, and checks what was sent, what
// came back, the message shown and the lists the screens then get.

type Props = Record<string, unknown>;
const seen = vi.hoisted(() => ({}) as Record<string, Props>);

vi.mock('../../src/features/pos/PosTerminalView.tsx', () => ({
  PosTerminalView: (props: Props) => {
    seen.pos = props;
    return null;
  },
}));
vi.mock('../../src/features/dashboard/DashboardView.tsx', () => ({
  DashboardView: (props: Props) => {
    seen.dashboard = props;
    return null;
  },
}));
vi.mock('../../src/features/sales/SalesView.tsx', () => ({
  SalesView: (props: Props) => {
    seen.sales = props;
    return null;
  },
}));
vi.mock('../../src/features/inventory/InventoryView.tsx', () => ({
  InventoryView: (props: Props) => {
    seen.inventory = props;
    return null;
  },
}));
vi.mock('../../src/features/purchases/PurchasesView.tsx', () => ({
  PurchasesView: (props: Props) => {
    seen.purchases = props;
    return null;
  },
}));
vi.mock('../../src/features/production/ProductionView.tsx', () => ({
  ProductionView: (props: Props) => {
    seen.production = props;
    return null;
  },
}));
vi.mock('../../src/features/shifts/ShiftsView.tsx', () => ({
  ShiftsView: (props: Props) => {
    seen.shifts = props;
    return null;
  },
}));
vi.mock('../../src/features/settings/InvoicesSettingsView.tsx', () => ({
  InvoicesSettingsView: (props: Props) => {
    seen.settings = props;
    return null;
  },
}));
vi.mock('../../src/components/InvoiceReceiptModal.tsx', () => ({
  buildPublicInvoiceUrl: (uuid: string) => `/i/${uuid}`,
  InvoiceReceiptModal: (props: Props) => {
    seen.receipt = props;
    const invoice = props.invoice as Invoice;
    return <p data-testid="receipt">{`${invoice.invoice_number} auto=${String(props.autoPrint)}`}</p>;
  },
}));

/** A JSON answer; or `raw` text with its own headers (a file, such as the backup). */
type Reply = { status: number; body?: unknown; raw?: string; headers?: Record<string, string> };
interface Sent {
  method: string;
  path: string;
  query: string;
  body: unknown;
  headers: Headers;
}
let routes: Record<string, (body: unknown) => Reply>;
let sent: Sent[];

const SOLD: Invoice = { ...INVOICE, id: 30, invoice_number: 'INV-2026-00030' };
const CREDIT: Invoice = { ...INVOICE, id: 31, invoice_number: 'CN-2026-00001', invoice_type_code: '381', related_invoice_number: SOLD.invoice_number };
const ROLE: RoleRecord = { id: 5, slug: 'custom-5', name_ar: 'مشرف', name_en: 'Supervisor', description_ar: '', description_en: '', permissions: ['pos.access'], is_system: 0, created_at: '2026-11-01T08:00:00.000Z' };
const RENAMED: AuthUser = { ...admin(), full_name: 'المدير الجديد' };
const RESTOCKED = [{ ...PRODUCT, stock_qty: 40 }];

beforeEach(() => {
  for (const key of Object.keys(seen)) delete seen[key];
  sent = [];
  const workspace: BootstrapPayload = {
    settings: SETTINGS,
    products: [PRODUCT],
    categories: CATEGORIES,
    customers: [CUSTOMER],
    invoices: [INVOICE],
    heldCarts: [],
    movements: [],
    suppliers: [],
    purchases: [],
    vouchers: [],
    users: [],
    roles: [],
  };
  routes = {
    'GET /api/auth/me': () => ({ status: 200, body: { user: admin() } }),
    'GET /api/auth/status': () => ({ status: 200, body: { hasUsers: true, setupTokenRequired: false } }),
    'GET /api/bootstrap': () => ({ status: 200, body: workspace }),
    'GET /api/v1/shifts/current': () => ({ status: 200, body: { data: SHIFT } }),
  };
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input), 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    sent.push({ method, path: url.pathname, query: url.search, body, headers: new Headers(init?.headers) });
    const handler = routes[`${method} ${url.pathname}`];
    const reply = handler ? handler(body) : { status: 404, body: { error: 'no fake route' } };
    return new Response(reply.raw ?? (reply.body === undefined ? null : JSON.stringify(reply.body)), {
      status: reply.status,
      headers: { 'Content-Type': 'application/json', ...reply.headers },
    });
  });
  // A saved file (the backup): jsdom has no object URLs and cannot follow the link.
  Object.defineProperty(URL, 'createObjectURL', { value: vi.fn<(blob: Blob) => string>(() => 'blob:file'), configurable: true, writable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn<(url: string) => void>(), configurable: true, writable: true });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

type Screen = 'dashboard' | 'pos' | 'sales' | 'inventory' | 'purchases' | 'production' | 'settings' | 'shifts';
const PATHS: Record<Screen, string> = { dashboard: '/dashboard', pos: '/pos', sales: '/sales', inventory: '/inventory', purchases: '/purchases', production: '/production', settings: '/settings', shifts: '/shifts' };

async function open(screenKey: Screen) {
  window.history.replaceState(null, '', PATHS[screenKey]);
  render(<App />);
  await waitFor(() => expect(seen[screenKey]).toBeDefined());
}

async function save(screenKey: Screen, name: string, ...args: unknown[]): Promise<unknown> {
  const fn = seen[screenKey][name];
  if (typeof fn !== 'function') throw new Error(`${screenKey} has no ${name}`);
  let result: unknown;
  await act(async () => {
    result = await (fn as (...a: unknown[]) => Promise<unknown>)(...args);
  });
  return result;
}

const lastSent = () => sent[sent.length - 1];
const toast = () => document.querySelector('[aria-live="polite"]')?.textContent ?? '';

interface Case {
  name: string;
  screen: Screen;
  handler: string;
  args: unknown[];
  route: string;
  reply: Reply;
  /** The JSON body sent; none for a request without one (DELETE, the credit note). */
  sends?: unknown;
  returns: unknown;
  /** The message line afterwards; none means it stays empty. */
  message?: string;
  /** The list the screen gets afterwards. */
  after?: { prop: string; equals: unknown };
}

const SALES_SUMMARY = {
  sales_count: 2,
  returns_count: 0,
  net_sales: 46,
  returns_total: 0,
  net_vat: 6,
  cash_total: 46,
  card_total: 0,
  net_revenue: 40,
  gross_profit: 22,
  profit_margin: 55,
};

const cases: Case[] = [
  // The till
  { name: 'holds a cart', screen: 'pos', handler: 'onHoldCart', args: [{ label: 'طاولة 3', items: [{ product_id: 11, qty: 2 }], discount: 0, customer_id: null, invoice_subtype: '0200000' }], route: 'POST /api/carts/hold', reply: { status: 201, body: { heldCarts: [{ id: 5 }] } }, sends: { label: 'طاولة 3', items: [{ product_id: 11, qty: 2 }], discount: 0, customer_id: null, invoice_subtype: '0200000' }, returns: true, after: { prop: 'heldCarts', equals: [{ id: 5 }] } },
  { name: 'removes a held cart', screen: 'pos', handler: 'onDeleteHeldCart', args: [5], route: 'DELETE /api/carts/hold/5', reply: { status: 200, body: { heldCarts: [] } }, returns: true, after: { prop: 'heldCarts', equals: [] } },
  { name: 'adds a customer from the till', screen: 'pos', handler: 'onCreateCustomer', args: [{ name_ar: 'عميل', name_en: '', vat_number: '', cr_number: '', address_ar: '', phone: '' }], route: 'POST /api/customers', reply: { status: 201, body: { customerId: 9, customers: [{ ...CUSTOMER, id: 9 }] } }, sends: { name_ar: 'عميل', name_en: '', vat_number: '', cr_number: '', address_ar: '', phone: '' }, returns: 9, message: 'تمت إضافة العميل', after: { prop: 'customers', equals: [{ ...CUSTOMER, id: 9 }] } },
  // The till's order (owner, 2026-12-12): the till says once when both are saved.
  { name: 'saves the till order of the products quietly', screen: 'pos', handler: 'onReorderProducts', args: [[12, 11]], route: 'POST /api/products/order', reply: { status: 200, body: { products: RESTOCKED } }, sends: { ids: [12, 11] }, returns: true, message: '', after: { prop: 'products', equals: RESTOCKED } },
  { name: 'saves the till order of the categories quietly', screen: 'pos', handler: 'onReorderCategories', args: [[2, 1]], route: 'POST /api/categories/order', reply: { status: 200, body: { categories: CATEGORIES } }, sends: { ids: [2, 1] }, returns: true, message: '', after: { prop: 'categories', equals: CATEGORIES } },
  // Sales
  { name: 'updates a customer', screen: 'sales', handler: 'onUpdateCustomer', args: [3, { name_ar: 'شركة', name_en: '', vat_number: '', cr_number: '', address_ar: '', phone: '0500000009' }], route: 'PUT /api/customers/3', reply: { status: 200, body: { customers: [CUSTOMER] } }, sends: { name_ar: 'شركة', name_en: '', vat_number: '', cr_number: '', address_ar: '', phone: '0500000009' }, returns: true, message: 'تم تحديث بيانات العميل' },
  // The sales screen's figures, analytics and customers from the server (owner, 2026-12-15, options 3a 4a).
  { name: 'reads the sales figures', screen: 'sales', handler: 'onLoadSummary', args: [{ from: '2026-12-01', to: '2026-12-15', payment: 'cash' }], route: 'GET /api/v1/invoices/summary', reply: { status: 200, body: { data: SALES_SUMMARY } }, returns: SALES_SUMMARY },
  { name: 'reads the sales analytics', screen: 'sales', handler: 'onLoadAnalytics', args: [{ type: '388' }], route: 'GET /api/v1/invoices/analytics', reply: { status: 200, body: { data: { days: [{ date: '2026-12-15', sales_count: 2, returns_count: 0, net_sales: 46, net_vat: 6 }], products: [] } } }, returns: { days: [{ date: '2026-12-15', sales_count: 2, returns_count: 0, net_sales: 46, net_vat: 6 }], products: [] } },
  { name: "reads each customer's totals", screen: 'sales', handler: 'onLoadCustomerTotals', args: [], route: 'GET /api/v1/invoices/by-customer', reply: { status: 200, body: { data: [{ customer_id: 3, sales_count: 2, net_total: 46 }], meta: { page: 1, pageSize: 1, total: 1 } } }, returns: [{ customer_id: 3, sales_count: 2, net_total: 46 }] },
  // Inventory
  { name: 'adds a product', screen: 'inventory', handler: 'onCreateProduct', args: [{ sku: 'NEW-1', name_ar: 'جديد', sell_price: 9 }], route: 'POST /api/products', reply: { status: 201, body: { products: RESTOCKED, categories: CATEGORIES, movements: [] } }, sends: { sku: 'NEW-1', name_ar: 'جديد', sell_price: 9 }, returns: true, message: 'تمت إضافة الصنف بنجاح', after: { prop: 'products', equals: RESTOCKED } },
  { name: 'updates a product', screen: 'inventory', handler: 'onUpdateProduct', args: [11, { sell_price: 32 }], route: 'PUT /api/products/11', reply: { status: 200, body: { products: RESTOCKED } }, sends: { sell_price: 32 }, returns: true, message: 'تم تحديث بيانات الصنف', after: { prop: 'products', equals: RESTOCKED } },
  { name: 'previews an import without changing anything', screen: 'inventory', handler: 'onPreviewImport', args: ['sku,name_ar,sell_price'], route: 'POST /api/products/import', reply: { status: 200, body: { totalRows: 1, validRows: 1, imported: 0, fileProblems: [], rowProblems: [], newCategories: [] } }, sends: { csv: 'sku,name_ar,sell_price', dryRun: true }, returns: { totalRows: 1, validRows: 1, imported: 0, fileProblems: [], rowProblems: [], newCategories: [] }, after: { prop: 'products', equals: [PRODUCT] } },
  { name: 'imports products', screen: 'inventory', handler: 'onImportProducts', args: ['csv'], route: 'POST /api/products/import', reply: { status: 200, body: { totalRows: 2, validRows: 2, imported: 2, fileProblems: [], rowProblems: [], newCategories: [], products: RESTOCKED } }, sends: { csv: 'csv', dryRun: false }, returns: { totalRows: 2, validRows: 2, imported: 2, fileProblems: [], rowProblems: [], newCategories: [], products: RESTOCKED }, message: 'تم استيراد 2 صنف', after: { prop: 'products', equals: RESTOCKED } },
  { name: 'adds a category', screen: 'inventory', handler: 'onCreateCategory', args: [{ name_ar: 'حلويات', name_en: '' }], route: 'POST /api/categories', reply: { status: 201, body: { category: { id: 7 }, categories: [CATEGORIES[0]] } }, sends: { name_ar: 'حلويات', name_en: '' }, returns: 7, message: 'تمت إضافة التصنيف', after: { prop: 'categories', equals: [CATEGORIES[0]] } },
  { name: 'renames a category', screen: 'inventory', handler: 'onUpdateCategory', args: [2, { name_ar: 'مشروبات باردة', name_en: '' }], route: 'PUT /api/categories/2', reply: { status: 200, body: { categories: CATEGORIES } }, sends: { name_ar: 'مشروبات باردة', name_en: '' }, returns: true, message: 'تم تحديث التصنيف وأصنافه' },
  // Units of measure (owner, 2026-12-13, stage A).
  { name: 'adds a unit', screen: 'inventory', handler: 'onCreateUnit', args: [{ name_ar: 'دزينة', name_en: 'Dozen', dimension: 'count', base_size: 12 }], route: 'POST /api/units', reply: { status: 201, body: { unit: { id: 10 }, units: [{ id: 10 }] } }, sends: { name_ar: 'دزينة', name_en: 'Dozen', dimension: 'count', base_size: 12 }, returns: 10, message: 'تمت إضافة الوحدة', after: { prop: 'units', equals: [{ id: 10 }] } },
  { name: 'renames a unit, and its products follow', screen: 'inventory', handler: 'onUpdateUnit', args: [1, { name_ar: 'قطعة', name_en: 'Pcs' }], route: 'PUT /api/units/1', reply: { status: 200, body: { units: [{ id: 1 }], products: RESTOCKED } }, sends: { name_ar: 'قطعة', name_en: 'Pcs' }, returns: true, message: 'تم تحديث الوحدة وأصنافها', after: { prop: 'products', equals: RESTOCKED } },
  { name: 'deletes a category', screen: 'inventory', handler: 'onDeleteCategory', args: [2], route: 'DELETE /api/categories/2', reply: { status: 200, body: { categories: [CATEGORIES[0]] } }, returns: true, message: 'تم حذف التصنيف', after: { prop: 'categories', equals: [CATEGORIES[0]] } },
  { name: 'reorders the categories quietly', screen: 'inventory', handler: 'onReorderCategories', args: [[2, 1]], route: 'POST /api/categories/order', reply: { status: 200, body: { categories: CATEGORIES } }, sends: { ids: [2, 1] }, returns: true, message: '' },
  // Disabled, enabled again and deleted for good (owner, 2026-12-12): the answer carries the lists.
  { name: 'disables a product', screen: 'inventory', handler: 'onSetProductActive', args: [11, false], route: 'POST /api/products/11/deactivate', reply: { status: 200, body: { products: [], categories: CATEGORIES } }, returns: true, message: 'تم تعطيل الصنف', after: { prop: 'products', equals: [] } },
  { name: 'enables a product', screen: 'inventory', handler: 'onSetProductActive', args: [23, true], route: 'POST /api/products/23/activate', reply: { status: 200, body: { products: RESTOCKED, categories: CATEGORIES } }, returns: true, message: 'تم تفعيل الصنف', after: { prop: 'products', equals: RESTOCKED } },
  { name: 'deletes a product for good', screen: 'inventory', handler: 'onDeleteProduct', args: [11], route: 'DELETE /api/products/11', reply: { status: 200, body: { products: [], categories: CATEGORIES } }, returns: true, message: 'تم حذف الصنف نهائياً', after: { prop: 'products', equals: [] } },
  { name: 'records a stock movement', screen: 'inventory', handler: 'onStockMovement', args: [{ product_id: 11, type: 'purchase', qty: 20, notes: '' }], route: 'POST /api/inventory/movement', reply: { status: 201, body: { products: RESTOCKED, movements: [{ id: 1 }] } }, sends: { product_id: 11, type: 'purchase', qty: 20, notes: '' }, returns: true, message: 'تم تحديث الرصيد المخزني', after: { prop: 'movements', equals: [{ id: 1 }] } },
  // Waste (owner, 2026-12-14, stage C): the products and the movements come back, as for a movement.
  { name: 'records waste', screen: 'inventory', handler: 'onRecordWaste', args: [{ product_id: 11, qty: 2, reason: 'expired', notes: '' }], route: 'POST /api/inventory/waste', reply: { status: 200, body: { products: RESTOCKED, movements: [{ id: 2 }] } }, sends: { product_id: 11, qty: 2, reason: 'expired', notes: '' }, returns: true, message: 'تم تسجيل التالف', after: { prop: 'movements', equals: [{ id: 2 }] } },
  { name: 'records waste from the reports screen', screen: 'settings', handler: 'onRecordWaste', args: [{ product_id: 11, qty: 1, reason: 'spoiled', notes: '' }], route: 'POST /api/inventory/waste', reply: { status: 200, body: { products: RESTOCKED, movements: [{ id: 3 }] } }, sends: { product_id: 11, qty: 1, reason: 'spoiled', notes: '' }, returns: true, message: 'تم تسجيل التالف', after: { prop: 'movements', equals: [{ id: 3 }] } },
  // Purchases
  { name: 'adds a supplier', screen: 'purchases', handler: 'onCreateSupplier', args: [{ name_ar: 'مورد', name_en: '', vat_number: '', cr_number: '', phone: '', email: '', address_ar: '' }], route: 'POST /api/suppliers', reply: { status: 201, body: { supplierId: 4, suppliers: [{ id: 4 }] } }, sends: { name_ar: 'مورد', name_en: '', vat_number: '', cr_number: '', phone: '', email: '', address_ar: '' }, returns: 4, message: 'تمت إضافة المورد بنجاح', after: { prop: 'suppliers', equals: [{ id: 4 }] } },
  { name: 'records a purchase', screen: 'purchases', handler: 'onCreatePurchase', args: [{ supplier_id: 4, supplier_invoice_no: '', payment_status: 'paid', paid_amount: 0, notes: '', items: [{ product_id: 11, qty: 10, unit_cost: 12, tax_rate: 15 }] }], route: 'POST /api/purchases', reply: { status: 201, body: { purchase: { purchase_number: 'PO-2026-00009' }, purchases: [{ id: 9 }], products: RESTOCKED, movements: [] } }, sends: { supplier_id: 4, supplier_invoice_no: '', payment_status: 'paid', paid_amount: 0, notes: '', items: [{ product_id: 11, qty: 10, unit_cost: 12, tax_rate: 15 }] }, returns: true, message: 'تم تسجيل فاتورة المشتريات PO-2026-00009 وتحديث المخزون', after: { prop: 'products', equals: RESTOCKED } },
  // Voided with a reason (owner, 2026-12-12): the purchase, the stock and the movements come back. The purchases
  // screen reads its invoices from the server since 2026-12-15 (it asks them again after a save), so it is
  // checked on the stock; the workspace still keeps the purchases an answer carries.
  { name: 'voids a purchase', screen: 'purchases', handler: 'onVoidPurchase', args: [9, 'فاتورة مكررة'], route: 'POST /api/purchases/9/void', reply: { status: 200, body: { purchases: [{ id: 9, purchase_number: 'PO-2026-00009', status: 'void' }], products: RESTOCKED, movements: [{ id: 3 }] } }, sends: { reason: 'فاتورة مكررة' }, returns: true, message: 'تم إلغاء فاتورة المشتريات PO-2026-00009 وإخراج كمياتها من المخزون', after: { prop: 'products', equals: RESTOCKED } },
  // The screen's reads from the server (owner, 2026-12-15): a page of the invoices, their figures, each supplier's totals.
  { name: 'reads a page of the purchase invoices', screen: 'purchases', handler: 'onLoadPurchases', args: [{ page: 2, pageSize: 10, q: 'PO', status: 'credit' }], route: 'GET /api/v1/purchases', reply: { status: 200, body: { data: [{ id: 9 }], meta: { page: 2, pageSize: 10, total: 11 } } }, returns: { rows: [{ id: 9 }], total: 11 } },
  { name: 'reads the purchases figures', screen: 'purchases', handler: 'onLoadPurchaseSummary', args: [{ from: '2026-12-01', to: '2026-12-15' }], route: 'GET /api/v1/purchases/summary', reply: { status: 200, body: { data: { invoices: 2, total: 230, vat: 30, due: 130 } } }, returns: { invoices: 2, total: 230, vat: 30, due: 130 } },
  { name: "reads each supplier's totals", screen: 'purchases', handler: 'onLoadSupplierTotals', args: [], route: 'GET /api/v1/purchases/by-supplier', reply: { status: 200, body: { data: [{ supplier_id: 4, invoices: 2, total: 230, due: 130 }], meta: { page: 1, pageSize: 1, total: 1 } } }, returns: [{ supplier_id: 4, invoices: 2, total: 230, due: 130 }] },
  { name: 'pays a supplier', screen: 'purchases', handler: 'onPayPurchase', args: [9, 50], route: 'POST /api/purchases/9/pay', reply: { status: 200, body: { purchases: [{ id: 9, paid_amount: 50 }] } }, sends: { amount: 50 }, returns: true, message: 'تم تسجيل دفعة السداد للمورد' },
  // Production (owner, 2026-12-13, stage B): a batch and its void bring back the stock they changed.
  { name: 'records a production batch', screen: 'production', handler: 'createBatch', args: [{ product_id: 12, qty: 20, notes: '' }], route: 'POST /api/production-batches', reply: { status: 201, body: { batch: { id: 1, batch_number: 'PRD-2026-00001' }, products: RESTOCKED, movements: [{ id: 4 }] } }, sends: { product_id: 12, qty: 20, notes: '' }, returns: { id: 1, batch_number: 'PRD-2026-00001' }, message: 'تم تسجيل دفعة الإنتاج PRD-2026-00001: خُصمت المواد وأُضيف الناتج للمخزون', after: { prop: 'products', equals: RESTOCKED } },
  { name: 'voids a production batch', screen: 'production', handler: 'voidBatch', args: [1, 'سُجّلت بالخطأ'], route: 'POST /api/production-batches/1/void', reply: { status: 200, body: { batch: { id: 1, batch_number: 'PRD-2026-00001', status: 'void' }, products: RESTOCKED, movements: [] } }, sends: { reason: 'سُجّلت بالخطأ' }, returns: { id: 1, batch_number: 'PRD-2026-00001', status: 'void' }, message: 'تم إلغاء دفعة الإنتاج PRD-2026-00001: أُعيدت المواد وسُحب الناتج من المخزون', after: { prop: 'products', equals: RESTOCKED } },
  { name: 'saves a recipe', screen: 'production', handler: 'saveRecipe', args: [12, { yield_qty: 1, notes: '', lines: [{ component_id: 11, qty: 0.12, unit_id: 6 }] }, 'سيخ أقاشي'], route: 'PUT /api/v1/products/12/recipe', reply: { status: 200, body: { data: { id: 3, product_id: 12 } } }, sends: { yield_qty: 1, notes: '', lines: [{ component_id: 11, qty: 0.12, unit_id: 6 }] }, returns: { id: 3, product_id: 12 }, message: 'تم حفظ وصفة سيخ أقاشي' },
  // The shifts screen (owner, 2026-12-16): its reads, a withdrawal or deposit, the manager's note.
  { name: 'reads a page of the shifts', screen: 'shifts', handler: 'loadShifts', args: [{ page: 2, pageSize: 10 }], route: 'GET /api/v1/shifts', reply: { status: 200, body: { data: [SHIFT], meta: { page: 2, pageSize: 10, total: 11 } } }, returns: { rows: [SHIFT], total: 11 } },
  { name: 'reads one shift', screen: 'shifts', handler: 'loadShift', args: [7], route: 'GET /api/v1/shifts/7', reply: { status: 200, body: { data: { ...SHIFT, movements: [] } } }, returns: { ...SHIFT, movements: [] } },
  { name: 'records a withdrawal from the drawer', screen: 'shifts', handler: 'addCashMovement', args: [7, 'withdrawal', 100, 'إيداع في البنك'], route: 'POST /api/v1/shifts/7/cash-movements', reply: { status: 201, body: { data: { ...SHIFT, movements: [{ id: 1 }] } } }, sends: { kind: 'withdrawal', amount: 100, reason: 'إيداع في البنك' }, returns: { ...SHIFT, movements: [{ id: 1 }] }, message: 'تم تسجيل الحركة على الوردية' },
  { name: "saves the manager's note on a shift", screen: 'shifts', handler: 'saveShiftNote', args: [7, 'عجز بسبب فكّة'], route: 'PATCH /api/v1/shifts/7', reply: { status: 200, body: { data: { ...SHIFT, notes: 'عجز بسبب فكّة', movements: [] } } }, sends: { notes: 'عجز بسبب فكّة' }, returns: { ...SHIFT, notes: 'عجز بسبب فكّة', movements: [] }, message: 'تم حفظ الملاحظة' },
  // Reports & settings
  { name: 'saves a voucher', screen: 'settings', handler: 'onCreateVoucher', args: [{ voucher_type: 'payment', payment_channel: 'cash', party_name: 'كهرباء', category: 'utilities', amount: 300, notes: '', voucher_date: '2026-11-30' }], route: 'POST /api/vouchers', reply: { status: 201, body: { vouchers: [{ id: 1 }] } }, sends: { voucher_type: 'payment', payment_channel: 'cash', party_name: 'كهرباء', category: 'utilities', amount: 300, notes: '', voucher_date: '2026-11-30' }, returns: true, message: 'تم حفظ السند بنجاح', after: { prop: 'vouchers', equals: [{ id: 1 }] } },
  { name: 'voids a voucher', screen: 'settings', handler: 'onVoidVoucher', args: [1, 'خطأ في المبلغ'], route: 'POST /api/vouchers/1/void', reply: { status: 200, body: { vouchers: [] } }, sends: { reason: 'خطأ في المبلغ' }, returns: true, message: 'تم إلغاء السند', after: { prop: 'vouchers', equals: [] } },
  { name: 'saves the settings', screen: 'settings', handler: 'onUpdateSettings', args: [{ name_ar: 'مطعم الحي' }], route: 'PUT /api/settings', reply: { status: 200, body: { settings: { ...SETTINGS, name_ar: 'مطعم الحي' } } }, sends: { name_ar: 'مطعم الحي' }, returns: true, message: 'تم حفظ الإعدادات', after: { prop: 'settings', equals: { ...SETTINGS, name_ar: 'مطعم الحي' } } },
  { name: 'uploads the logo', screen: 'settings', handler: 'onUploadLogo', args: ['data:image/png;base64,AAAA'], route: 'PUT /api/v1/settings/logo', reply: { status: 200, body: { data: { ...SETTINGS, logo_updated_at: '2026-11-30T10:00:00.000Z' } } }, sends: { image: 'data:image/png;base64,AAAA' }, returns: true, message: 'تم حفظ الشعار', after: { prop: 'settings', equals: { ...SETTINGS, logo_updated_at: '2026-11-30T10:00:00.000Z' } } },
  { name: 'removes the logo', screen: 'settings', handler: 'onRemoveLogo', args: [], route: 'DELETE /api/v1/settings/logo', reply: { status: 200, body: { data: SETTINGS } }, returns: true, message: 'تم حذف الشعار' },
  { name: 'downloads a backup', screen: 'settings', handler: 'onDownloadBackup', args: [], route: 'POST /api/v1/backups', reply: { status: 200, raw: 'gzip', headers: { 'Content-Type': 'application/gzip', 'Content-Disposition': 'attachment; filename=rahmapoint-backup-2026-12-06-2215.sql.gz' } }, returns: true, message: 'تم تنزيل النسخة الاحتياطية ⁨rahmapoint-backup-2026-12-06-2215.sql.gz⁩' },
  { name: 'reads when the latest backup was taken', screen: 'settings', handler: 'onLoadBackupStatus', args: [], route: 'GET /api/v1/backups/status', reply: { status: 200, body: { data: { latest: null } } }, returns: { latest: null } },
  { name: 'adds a user', screen: 'settings', handler: 'onCreateUser', args: [{ full_name: 'ليلى', email: 'l@test.local', phone: '', password: 'pass-12345', role_id: 2, is_active: true }], route: 'POST /api/users', reply: { status: 201, body: { users: [{ id: 8 }], roles: [ROLE] } }, sends: { full_name: 'ليلى', email: 'l@test.local', phone: '', password: 'pass-12345', role_id: 2, is_active: true }, returns: true, message: 'تمت إضافة المستخدم بنجاح', after: { prop: 'users', equals: [{ id: 8 }] } },
  { name: 'updates a user, and the signed-in user when it is them', screen: 'settings', handler: 'onUpdateUser', args: [1, { full_name: 'المدير الجديد', email: 'a@test.local', phone: '', role_id: 1, is_active: true }], route: 'PUT /api/users/1', reply: { status: 200, body: { users: [{ id: 1 }], roles: [ROLE], currentUser: RENAMED } }, sends: { full_name: 'المدير الجديد', email: 'a@test.local', phone: '', role_id: 1, is_active: true }, returns: true, message: 'تم تحديث بيانات المستخدم', after: { prop: 'currentUser', equals: RENAMED } },
  { name: 'deletes a user', screen: 'settings', handler: 'onDeleteUser', args: [8], route: 'DELETE /api/users/8', reply: { status: 200, body: { users: [] } }, returns: true, message: 'تم حذف المستخدم', after: { prop: 'users', equals: [] } },
  { name: 'creates a role', screen: 'settings', handler: 'onCreateRole', args: [{ name_ar: 'مشرف', name_en: 'Supervisor', description_ar: '', description_en: '', permissions: ['pos.access'] }], route: 'POST /api/roles', reply: { status: 201, body: { role: ROLE, roles: [ROLE] } }, sends: { name_ar: 'مشرف', name_en: 'Supervisor', description_ar: '', description_en: '', permissions: ['pos.access'] }, returns: ROLE, message: 'تم إنشاء الدور الوظيفي', after: { prop: 'roles', equals: [ROLE] } },
  { name: "saves a role's permissions", screen: 'settings', handler: 'onUpdateRole', args: [5, { name_ar: 'مشرف', name_en: 'Supervisor', description_ar: '', description_en: '', permissions: [] }], route: 'PUT /api/roles/5', reply: { status: 200, body: { roles: [ROLE], users: [{ id: 2 }] } }, sends: { name_ar: 'مشرف', name_en: 'Supervisor', description_ar: '', description_en: '', permissions: [] }, returns: true, message: 'تم حفظ صلاحيات الدور بنجاح', after: { prop: 'users', equals: [{ id: 2 }] } },
  { name: 'deletes a role', screen: 'settings', handler: 'onDeleteRole', args: [5], route: 'DELETE /api/roles/5', reply: { status: 200, body: { roles: [] } }, returns: true, message: 'تم حذف الدور', after: { prop: 'roles', equals: [] } },
];

describe('each save sends, answers, says and updates as before R4.6e', () => {
  it.each(cases)('$name', async (c) => {
    routes[c.route] = () => c.reply;
    await open(c.screen);
    const result = await save(c.screen, c.handler, ...c.args);
    expect(result).toEqual(c.returns);
    const request = lastSent();
    expect(`${request.method} ${request.path}`).toBe(c.route);
    expect(request.body).toEqual(c.sends);
    expect(toast()).toBe(c.message ?? '');
  });

  const updating = cases.flatMap((c) => (c.after ? [{ ...c, after: c.after }] : []));
  it.each(updating)('$name: the screen gets what the server answered', async (c) => {
    routes[c.route] = () => c.reply;
    await open(c.screen);
    await save(c.screen, c.handler, ...c.args);
    await waitFor(() => expect(seen[c.screen][c.after.prop]).toEqual(c.after.equals));
  });

  it('sends the purchase list and figures their filters, the empty ones left out', async () => {
    routes['GET /api/v1/purchases'] = () => ({ status: 200, body: { data: [], meta: { page: 1, pageSize: 10, total: 0 } } });
    routes['GET /api/v1/purchases/summary'] = () => ({ status: 200, body: { data: { invoices: 0, total: 0, vat: 0, due: 0 } } });
    await open('purchases');
    await save('purchases', 'onLoadPurchases', { page: 2, pageSize: 10, q: 'مزرعة', status: 'credit', from: '2026-12-01', to: '2026-12-15' });
    expect(new URLSearchParams(lastSent().query).toString()).toBe(
      new URLSearchParams({ page: '2', pageSize: '10', q: 'مزرعة', status: 'credit', from: '2026-12-01', to: '2026-12-15' }).toString()
    );
    await save('purchases', 'onLoadPurchaseSummary', { status: 'void' });
    expect(lastSent().query).toBe('?status=void');
    await save('purchases', 'onLoadPurchaseSummary', {});
    expect(lastSent().query).toBe('');
  });

  it("sends the sales figures and analytics the ledger's filters, the empty ones left out", async () => {
    routes['GET /api/v1/invoices/summary'] = () => ({ status: 200, body: { data: SALES_SUMMARY } });
    routes['GET /api/v1/invoices/analytics'] = () => ({ status: 200, body: { data: { days: [], products: [] } } });
    await open('sales');
    await save('sales', 'onLoadSummary', { q: 'شركة', from: '2026-11-01', to: '2026-11-30', type: '381', payment: 'split' });
    expect(new URLSearchParams(lastSent().query).toString()).toBe(
      new URLSearchParams({ q: 'شركة', from: '2026-11-01', to: '2026-11-30', type: '381', payment: 'split' }).toString()
    );
    await save('sales', 'onLoadAnalytics', { payment: 'card' });
    expect(`${lastSent().path}${lastSent().query}`).toBe('/api/v1/invoices/analytics?payment=card');
    await save('sales', 'onLoadSummary', {});
    expect(lastSent().query).toBe('');
  });

  it.each(cases.filter((c) => c.handler !== 'onPreviewImport'))('$name: a refusal is said, and nothing is kept', async (c) => {
    routes[c.route] = () => ({ status: 400, body: { error: 'Refused.', code: 'VALIDATION_FAILED', field: 'name_ar', reason: 'REQUIRED' } });
    await open(c.screen);
    const result = await save(c.screen, c.handler, ...c.args);
    expect(result === false || result === 0 || result === null).toBe(true);
    expect(screen.getByRole('alert').textContent).not.toBe('');
  });
});

describe('the sale and the credit note open the receipt', () => {
  it('sells with the key in the Idempotency-Key header, and auto-prints when the settings say so', async () => {
    routes['POST /api/invoices'] = () => ({
      status: 201,
      body: { invoice: SOLD, settings: { ...SETTINGS, auto_print_receipt: 1 }, products: RESTOCKED, invoices: [SOLD], movements: [] },
    });
    await open('pos');
    const payload = { items: [{ product_id: 11, qty: 1 }], invoice_subtype: '0200000', payment_method: 'cash', cash_amount: 30, discount_total: 0, customer_id: null };
    expect(await save('pos', 'onCheckout', { ...payload, idempotency_key: 'key-0001' })).toBe(true);
    expect(lastSent().body).toEqual(payload);
    expect(lastSent().headers.get('Idempotency-Key')).toBe('key-0001');
    expect(toast()).toBe(`تم إصدار الفاتورة ${SOLD.invoice_number}`);
    expect(screen.getByTestId('receipt').textContent).toBe(`${SOLD.invoice_number} auto=true`);
    await waitFor(() => expect(seen.pos.products).toEqual(RESTOCKED));
  });

  it('issues a credit note and shows its receipt, never printed by itself', async () => {
    routes[`POST /api/invoices/${INVOICE.id}/credit-note`] = () => ({ status: 201, body: { invoice: CREDIT, invoices: [INVOICE, CREDIT] } });
    await open('sales');
    expect(await save('sales', 'onCreditNote', INVOICE.id)).toBe(true);
    expect(toast()).toBe(`تم إصدار إشعار دائن ${CREDIT.invoice_number}`);
    expect(screen.getByTestId('receipt').textContent).toBe(`${CREDIT.invoice_number} auto=false`);
    await waitFor(() => expect(seen.sales.invoices).toEqual([INVOICE, CREDIT]));
  });

  it('opens a receipt from the sales screen without printing it', async () => {
    await open('sales');
    act(() => (seen.sales.onOpenReceipt as (invoice: Invoice) => void)(SOLD));
    expect(screen.getByTestId('receipt').textContent).toBe(`${SOLD.invoice_number} auto=false`);
  });
});

// The till's shift (owner, 2026-12-16): App reads it while the till is open and hands it over as `shift`.
describe("the till's shift", () => {
  const tillShift = () => seen.pos.shift as TillShift;

  it('reads the open shift for the till', async () => {
    await open('pos');
    await waitFor(() => expect(tillShift().current).toEqual(SHIFT));
    expect(tillShift().status).toBe('ready');
    expect(tillShift().canOperate).toBe(true);
    expect(tillShift().paper).toBe('thermal80');
    expect(tillShift().restaurantName).toBe(SETTINGS.name_ar);
  });

  it('opens a shift with its float, and the till gets it', async () => {
    routes['GET /api/v1/shifts/current'] = () => ({ status: 200, body: { data: null } });
    routes['POST /api/v1/shifts'] = () => ({ status: 201, body: { data: { ...SHIFT, movements: [] } } });
    await open('pos');
    await waitFor(() => expect(tillShift().status).toBe('ready'));
    expect(tillShift().current).toBeNull();
    let result: unknown;
    await act(async () => {
      result = await tillShift().onOpen(150);
    });
    expect(result).toBe(true);
    expect(lastSent().body).toEqual({ opening_float: 150 });
    expect(toast()).toBe('فُتحت الوردية SHF-2026-00007');
    await waitFor(() => expect(tillShift().current?.id).toBe(SHIFT.id));
  });

  it('closes the shift with the blind count: the report comes back and the till has no shift', async () => {
    const report = { ...SHIFT, status: 'closed', counted_cash: 180, cash_difference: -20, movements: [] };
    routes['POST /api/v1/shifts/7/close'] = () => ({ status: 200, body: { data: report } });
    await open('pos');
    await waitFor(() => expect(tillShift().current).toEqual(SHIFT));
    let result: unknown;
    await act(async () => {
      result = await tillShift().onClose(7, 180, null);
    });
    expect(result).toEqual(report);
    expect(`${lastSent().method} ${lastSent().path}`).toBe('POST /api/v1/shifts/7/close');
    expect(lastSent().body).toEqual({ counted_cash: 180, card_terminal_total: null });
    expect(toast()).toBe('أُغلقت الوردية SHF-2026-00007');
    await waitFor(() => expect(tillShift().current).toBeNull());
  });

  it('says a refused opening, and reads the shift again: another device may have opened it', async () => {
    routes['GET /api/v1/shifts/current'] = () => ({ status: 200, body: { data: null } });
    routes['POST /api/v1/shifts'] = () => ({ status: 409, body: { error: { code: 'SHIFT_ALREADY_OPEN', message: 'x', details: { shift_number: 'SHF-2026-00007' } } } });
    await open('pos');
    await waitFor(() => expect(tillShift().status).toBe('ready'));
    routes['GET /api/v1/shifts/current'] = () => ({ status: 200, body: { data: SHIFT } });
    let result: unknown;
    await act(async () => {
      result = await tillShift().onOpen(150);
    });
    expect(result).toBe(false);
    expect(screen.getByRole('alert').textContent).toBe('الوردية SHF-2026-00007 ما زالت مفتوحة: أغلقها أولاً');
    await waitFor(() => expect(tillShift().current).toEqual(SHIFT));
  });

  it('says when the open shift cannot be read at first', async () => {
    routes['GET /api/v1/shifts/current'] = () => ({ status: 500, body: { error: 'boom' } });
    await open('pos');
    await waitFor(() => expect(tillShift().status).toBe('failed'));
    expect(screen.getByRole('alert').textContent).not.toBe('');
  });

  it('reads the shift again quietly (after a refused sale): a failure keeps the shift last read and the message in view', async () => {
    routes['POST /api/invoices'] = () => ({ status: 409, body: { error: 'x', code: 'SHIFT_REQUIRED' } });
    await open('pos');
    await waitFor(() => expect(tillShift().current).toEqual(SHIFT));
    expect(await save('pos', 'onCheckout', { items: [{ product_id: 11, qty: 1 }], idempotency_key: 'key-0002' })).toBe(false);
    const refused = 'افتح وردية من شاشة الكاشير أولاً: لا بيع ولا مرتجع بلا وردية مفتوحة';
    expect(screen.getByRole('alert').textContent).toBe(refused);
    routes['GET /api/v1/shifts/current'] = () => ({ status: 500, body: { error: 'boom' } });
    const before = sent.length;
    act(() => tillShift().onReload());
    await waitFor(() => expect(sent.slice(before).map((r) => r.path)).toEqual(['/api/v1/shifts/current']));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(screen.getByRole('alert').textContent).toBe(refused);
    expect(tillShift().status).toBe('ready');
    expect(tillShift().current).toEqual(SHIFT);
  });

  it('leaves the shift to the server for a role without shifts.operate', async () => {
    routes['GET /api/auth/me'] = () => ({ status: 200, body: { user: { ...admin(), permissions: admin().permissions.filter((p) => p !== 'shifts.operate') } } });
    await open('pos');
    expect(tillShift().canOperate).toBe(false);
    expect(sent.some((r) => r.path === '/api/v1/shifts/current')).toBe(false);
  });
});

describe('the audit log and the session', () => {
  it('reads a page of the audit log with its filters', async () => {
    routes['GET /api/v1/audit-logs'] = () => ({ status: 200, body: { data: [{ id: 1 }], meta: { page: 2, pageSize: 10, total: 11 } } });
    await open('settings');
    const page = await save('settings', 'onLoadAuditLogs', { page: 2, pageSize: 10, from: '2026-11-01', to: '2026-11-30', userId: 7, action: 'invoice.create' });
    expect(page).toEqual({ rows: [{ id: 1 }], total: 11 });
    expect(lastSent().query).toBe('?page=2&pageSize=10&from=2026-11-01&to=2026-11-30&user_id=7&action=invoice.create');
  });

  it('says when the audit log cannot be read', async () => {
    routes['GET /api/v1/audit-logs'] = () => ({ status: 500, body: { error: 'boom' } });
    await open('settings');
    expect(await save('settings', 'onLoadAuditLogs', { page: 1, pageSize: 10 })).toBeNull();
    expect(screen.getByRole('alert').textContent).not.toBe('');
  });

  // R6.1 (2026-12-01): the sales summary computed by the server, read by the
  // dashboard since 2026-12-06 (the reports screen no longer shows it).
  it('reads the sales summary of a period for the dashboard', async () => {
    routes['GET /api/v1/reports/sales-summary'] = () => ({ status: 200, body: { data: { from: '2026-11-01', to: '2026-11-30', vat_due: 12 } } });
    await open('dashboard');
    expect(seen.dashboard.pageSize).toBe(SETTINGS.table_page_size || 10);
    expect(await save('dashboard', 'onLoad', { from: '2026-11-01', to: '2026-11-30' })).toEqual({ from: '2026-11-01', to: '2026-11-30', vat_due: 12 });
    expect(lastSent().query).toBe('?from=2026-11-01&to=2026-11-30');
  });

  it('gives the reports screen no sales summary any more', async () => {
    await open('settings');
    expect(seen.settings.onLoadSalesSummary).toBeUndefined();
  });

  it('says when the sales summary cannot be read', async () => {
    routes['GET /api/v1/reports/sales-summary'] = () => ({ status: 500, body: { error: 'boom' } });
    await open('dashboard');
    expect(await save('dashboard', 'onLoad', { from: '2026-11-01', to: '2026-11-01' })).toBeNull();
    // The server's own message when it sends one; the fallback words otherwise.
    expect(screen.getByRole('alert').textContent).not.toBe('');
  });

  // R6.1b (2026-12-05): the sales and returns reports computed by the server.
  it('reads a sales report of a period, or of every document', async () => {
    const daily = { days: [], totals: { sales: 0, returns: 0, subtotal: 0, vat: 0, total: 0 } };
    routes['GET /api/v1/reports/daily-sales'] = () => ({ status: 200, body: { data: daily } });
    await open('settings');
    expect(await save('settings', 'onLoadReport', 'daily-sales', { from: '2026-11-01', to: '2026-11-30' })).toEqual(daily);
    expect(lastSent().query).toBe('?from=2026-11-01&to=2026-11-30');
    await save('settings', 'onLoadReport', 'daily-sales', {});
    expect(lastSent().query).toBe('');
  });

  it('says when a sales report cannot be read', async () => {
    routes['GET /api/v1/reports/top-items'] = () => ({ status: 500, body: { error: 'boom' } });
    await open('settings');
    expect(await save('settings', 'onLoadReport', 'top-items', {})).toBeNull();
    expect(screen.getByRole('alert').textContent).not.toBe('');
  });

  // 2026-12-05: the sales ledger searched and paged by the server.
  it('reads a page of the ledger with its filters', async () => {
    routes['GET /api/v1/invoices'] = () => ({ status: 200, body: { data: [{ ...SOLD, returned_by: null }], meta: { page: 2, pageSize: 10, total: 11 } } });
    await open('sales');
    const page = await save('sales', 'onLoadInvoices', { page: 2, pageSize: 10, q: 'شركة', from: '2026-11-01', to: '2026-11-30', type: '388', payment: 'cash' });
    expect(page).toEqual({ rows: [{ ...SOLD, returned_by: null }], total: 11 });
    expect(new URLSearchParams(lastSent().query).toString()).toBe(
      new URLSearchParams({ page: '2', pageSize: '10', q: 'شركة', from: '2026-11-01', to: '2026-11-30', type: '388', payment: 'cash' }).toString()
    );
  });

  it('says when the ledger cannot be read', async () => {
    routes['GET /api/v1/invoices'] = () => ({ status: 500, body: { error: 'boom' } });
    await open('sales');
    expect(await save('sales', 'onLoadInvoices', { page: 1, pageSize: 10 })).toBeNull();
    expect(screen.getByRole('alert').textContent).not.toBe('');
  });

  // R6.4: the ledger's CSV file takes every document its filters keep.
  it('reads every document of the ledger for its file, with the filters on screen', async () => {
    const file = { rows: [{ ...SOLD }], row_count: 1, limit: 50_000 };
    routes['GET /api/v1/invoices/export'] = () => ({ status: 200, body: { data: file } });
    await open('sales');
    expect(await save('sales', 'onExportInvoices', { q: 'شركة', from: '2026-11-01', to: '2026-11-30', payment: 'split' })).toEqual(file);
    expect(new URLSearchParams(lastSent().query).toString()).toBe(new URLSearchParams({ q: 'شركة', from: '2026-11-01', to: '2026-11-30', payment: 'split' }).toString());
    expect(await save('sales', 'onExportInvoices', {})).toEqual(file);
    expect(lastSent().query).toBe('');
  });

  it('says when the file cannot be made', async () => {
    routes['GET /api/v1/invoices/export'] = () => ({ status: 500, body: { error: 'boom' } });
    await open('sales');
    expect(await save('sales', 'onExportInvoices', {})).toBeNull();
    expect(screen.getByRole('alert').textContent).not.toBe('');
  });

  // The product's picture (owner, 2026-12-12): sent after the product's own save.
  it('adds a product, then its picture, and the list gets the picture', async () => {
    const added = { ...PRODUCT, id: 12, sku: 'NEW-1' };
    routes['POST /api/products'] = () => ({ status: 201, body: { product: added, products: [PRODUCT, added], categories: CATEGORIES, movements: [] } });
    routes['PUT /api/v1/products/12/image'] = () => ({ status: 200, body: { data: { ...added, image_updated_at: '2026-12-12T09:00:00.000Z' } } });
    await open('inventory');
    expect(await save('inventory', 'onCreateProduct', { sku: 'NEW-1' }, 'data:image/jpeg;base64,/9j/4AAQ')).toBe(true);
    expect(sent.slice(-2).map((r) => `${r.method} ${r.path}`)).toEqual(['POST /api/products', 'PUT /api/v1/products/12/image']);
    expect(lastSent().body).toEqual({ image: 'data:image/jpeg;base64,/9j/4AAQ' });
    expect(toast()).toBe('تمت إضافة الصنف بنجاح');
    await waitFor(() => expect(seen.inventory.products).toEqual([PRODUCT, { ...added, image_updated_at: '2026-12-12T09:00:00.000Z' }]));
  });

  it("removes a product's picture with its save", async () => {
    const pictured = { ...PRODUCT, image_updated_at: '2026-12-12T09:00:00.000Z' };
    routes['PUT /api/products/11'] = () => ({ status: 200, body: { products: [pictured] } });
    routes['DELETE /api/v1/products/11/image'] = () => ({ status: 200, body: { data: { ...PRODUCT, image_updated_at: null } } });
    await open('inventory');
    expect(await save('inventory', 'onUpdateProduct', 11, { sell_price: 32 }, null)).toBe(true);
    expect(`${lastSent().method} ${lastSent().path}`).toBe('DELETE /api/v1/products/11/image');
    expect(toast()).toBe('تم تحديث بيانات الصنف');
    await waitFor(() => expect(seen.inventory.products).toEqual([{ ...PRODUCT, image_updated_at: null }]));
  });

  it('keeps the saved product when its picture is refused, and says why', async () => {
    routes['PUT /api/products/11'] = () => ({ status: 200, body: { products: RESTOCKED } });
    routes['PUT /api/v1/products/11/image'] = () => ({ status: 400, body: { error: { code: 'VALIDATION_FAILED', message: 'x', details: { field: 'image', reason: 'TOO_LARGE' } } } });
    await open('inventory');
    // The product is saved: the form closes, and the message says what went wrong.
    expect(await save('inventory', 'onUpdateProduct', 11, { sell_price: 32 }, 'data:image/jpeg;base64,/9j/4AAQ')).toBe(true);
    expect(screen.getByRole('alert').textContent).not.toBe('');
    await waitFor(() => expect(seen.inventory.products).toEqual(RESTOCKED));
  });

  it('reads the disabled products for the inventory filter, quietly', async () => {
    const disabled = [{ ...PRODUCT, id: 23, active: 0 }];
    routes['GET /api/v1/products'] = () => ({ status: 200, body: { data: disabled, meta: { page: 1, pageSize: 200, total: 1 } } });
    await open('inventory');
    expect(await save('inventory', 'onLoadInactiveProducts')).toEqual(disabled);
    expect(lastSent().query).toBe('?active=0&pageSize=200');
    expect(toast()).toBe('');
  });

  it('says when the disabled products cannot be read', async () => {
    routes['GET /api/v1/products'] = () => ({ status: 500, body: { error: { code: 'INTERNAL', message: 'x' } } });
    await open('inventory');
    expect(await save('inventory', 'onLoadInactiveProducts')).toBeNull();
    expect(screen.getByRole('alert').textContent).not.toBe('');
  });

  it('ends the session on a 401 without a message', async () => {
    routes['POST /api/products'] = () => ({ status: 401, body: { error: 'Authentication required.' } });
    await open('inventory');
    expect(await save('inventory', 'onCreateProduct', { sku: 'X' })).toBe(false);
    expect(await screen.findByRole('button', { name: 'تسجيل الدخول' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('treats an answer without a body as a failure', async () => {
    routes['POST /api/carts/hold'] = () => ({ status: 200 });
    await open('pos');
    expect(await save('pos', 'onHoldCart', { label: 'x', items: [], discount: 0, customer_id: null, invoice_subtype: '0200000' })).toBe(false);
    expect(toast()).toBe('Failed to hold the order');
  });
});
