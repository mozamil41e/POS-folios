import { createElement, type ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { riyadhDayOf } from '../../shared/dates.ts';
import { ALL_PERMISSION_KEYS } from '../../shared/permissions.ts';
import type { LoadReport } from '../../src/features/reports/server-reports.ts';
import type { LedgerPage, LedgerQuery } from '../../src/features/sales/types.ts';
import type { PurchaseListPage, PurchaseListQuery } from '../../src/features/purchases/types.ts';
import type { PurchaseFilter } from '../../shared/schemas/purchase-list.ts';
import { roundMoney } from '../../shared/money.ts';
import type {
  AuthUser,
  Category,
  Customer,
  CustomerSalesTotals,
  Invoice,
  InvoiceAnalytics,
  InvoiceDayFigures,
  InvoiceExport,
  InvoiceProductFigures,
  InvoiceSummary,
  OrganizationSettings,
  PermissionKey,
  Product,
  Purchase,
  PurchaseSummary,
  ServerReportName,
  ServerReports,
  Shift,
  SupplierPurchaseTotals,
} from '../../shared/types.ts';
import type { ReportQuery } from '../../shared/schemas/reports.ts';
import type { InvoiceFilter } from '../../shared/schemas/invoice-list.ts';

// Vitest globals are off, so Testing Library cannot register its own cleanup.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/**
 * The seeded "cashier" role (server/src/db/migrations/002-default-data.ts): sells, holds carts, manages customers, views stock;
 * and opens and closes the drawer's shift (migration 017 gives shifts.operate to every role with pos.access).
 */
export const CASHIER_PERMISSIONS: PermissionKey[] = [
  'pos.access',
  'pos.hold',
  'sales.view',
  'customers.manage',
  'inventory.view',
  'shifts.operate',
];

export const ALL_PERMISSIONS: PermissionKey[] = [...ALL_PERMISSION_KEYS];

export function makeUser(permissions: PermissionKey[], overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 7,
    full_name: 'Test User',
    email: 'user@example.test',
    role: 'custom',
    role_id: 2,
    role_name_ar: 'دور',
    role_name_en: 'Role',
    permissions,
    is_active: 1,
    created_at: '2026-11-01T08:00:00.000Z',
    ...overrides,
  };
}

export const cashier = () => makeUser(CASHIER_PERMISSIONS);
export const admin = () => makeUser(ALL_PERMISSIONS, { id: 1, role: 'admin' });

export const PRODUCT: Product = {
  id: 11,
  sku: 'DISH-001',
  name_ar: 'دجاج مشوي',
  name_en: 'Grilled Chicken',
  category_id: 1,
  category_ar: 'أطباق',
  category_en: 'Dishes',
  unit_ar: 'طبق',
  unit_en: 'Plate',
  cost_price: 12,
  sell_price: 30,
  tax_rate: 15,
  tax_category: 'S',
  stock_qty: 20,
  min_stock_alert: 2,
  expiry_date: null,
  active: 1,
  created_at: '2026-11-01T08:00:00.000Z',
  updated_at: '2026-11-01T08:00:00.000Z',
  // Stocked, as every product was before kinds (2026-12-01): the screens' tests keep their meaning.
  kind: 'stocked',
};

export const CATEGORIES: Category[] = [
  { id: 1, name_ar: 'أطباق', name_en: 'Dishes', sort_order: 2, product_count: 1, created_at: '2026-11-01T08:00:00.000Z', updated_at: '2026-11-01T08:00:00.000Z' },
  { id: 2, name_ar: 'مشروبات', name_en: 'Drinks', sort_order: 1, product_count: 1, created_at: '2026-11-01T08:00:00.000Z', updated_at: '2026-11-01T08:00:00.000Z' },
];

/** A second product in another category, for the POS tab order. */
export const DRINK: Product = {
  ...PRODUCT,
  id: 12,
  sku: 'DRINK-001',
  name_ar: 'عصير',
  name_en: 'Fresh Juice',
  category_id: 2,
  category_ar: 'مشروبات',
  category_en: 'Drinks',
  sell_price: 8,
};

export const CUSTOMER: Customer = {
  id: 3,
  name_ar: 'شركة الاختبار',
  name_en: 'Test Co',
  vat_number: '300000000000003',
  cr_number: '1010101010',
  address_ar: 'الرياض',
  phone: '0500000000',
  created_at: '2026-11-01T08:00:00.000Z',
};

export const INVOICE: Invoice = {
  id: 21,
  uuid: '00000000-0000-4000-8000-000000000021',
  invoice_number: 'INV-2026-00021',
  invoice_type_code: '388',
  invoice_subtype: '0200000',
  payment_method: 'cash',
  cash_amount: 34.5,
  card_amount: 0,
  order_type: 'takeaway',
  customer_id: null,
  customer_name: '',
  customer_vat: '',
  subtotal: 30,
  discount_total: 0,
  vat_total: 4.5,
  grand_total: 34.5,
  related_invoice_number: null,
  created_at: new Date().toISOString(),
  // The restaurant as it was when the invoice was issued (R3.4): deliberately
  // not SETTINGS, so a test can tell which one the receipt printed.
  seller_name_ar: 'مطعم الاختبار القديم',
  seller_name_en: 'Old Test Restaurant',
  seller_vat_number: '300000000000003',
  seller_cr_number: '1010000001',
  seller_street_ar: 'شارع قديم',
  seller_building_no: '2',
  seller_city_ar: 'جدة',
  seller_postal_code: '54321',
  seller_country_code: 'SA',
  cashier_name: 'سارة',
  items: [
    {
      product_id: PRODUCT.id,
      sku: PRODUCT.sku,
      name_ar: PRODUCT.name_ar,
      name_en: PRODUCT.name_en,
      unit_ar: PRODUCT.unit_ar,
      qty: 1,
      unit_price: 30,
      discount: 0,
      tax_rate: 15,
      tax_category: 'S',
      line_subtotal: 30,
      line_vat: 4.5,
      line_total: 34.5,
    },
  ],
};

export const SETTINGS: OrganizationSettings = {
  id: 1,
  name_ar: 'مطعم الاختبار',
  name_en: 'Test Restaurant',
  vat_number: '310000000000003',
  cr_number: '1010000000',
  street_ar: 'شارع الاختبار',
  building_no: '1',
  city_ar: 'الرياض',
  postal_code: '12345',
  country_code: 'SA',
  public_base_url: 'https://pos.example.test',
  thermal_width_mm: 80,
  auto_print_receipt: 0,
  font_size: 'medium',
  table_page_size: 10,
  logo_updated_at: null,
  // What the receipt shows (owner, 2026-12-12): all on, as before the switches.
  print_vat_number: 1,
  print_cr_number: 1,
  print_address: 1,
  print_name_en: 1,
  print_cashier: 1,
  public_link_enabled: 1,
  shift_midnight_close: 0,
};

/** The drawer's open shift (owner, 2026-12-16), as the till reads it: no figures before the close (the blind count). */
export const SHIFT: Shift = {
  id: 7,
  shift_number: 'SHF-2026-00007',
  status: 'open',
  business_date: '2026-12-16',
  opened_at: '2026-12-16T13:00:00.000Z',
  opened_by: 1,
  opened_by_name: 'Test User',
  opening_float: 200,
  closed_at: null,
  closed_by: null,
  closed_by_name: null,
  counted_cash: null,
  cash_difference: null,
  card_terminal_total: null,
  card_difference: null,
  notes: '',
  expired: false,
  figures: null,
};

/** A handler mock that resolves to the given result (true = the server accepted it). */
export function resolves<T>(result: T) {
  return vi.fn<(...args: unknown[]) => Promise<T>>(async () => result);
}

/** A typed no-op mock for callbacks whose calls are only inspected. */
export function callback() {
  return vi.fn<(...args: unknown[]) => void>();
}

/**
 * Wraps a screen that reads the server through TanStack Query (the sales
 * ledger, 2026-12-05). One cache per call: wrap every render and rerender of a
 * test with the same function, no retries.
 */
export function withQueries() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (ui: ReactElement) => createElement(QueryClientProvider, { client }, ui);
}

/**
 * GET /api/v1/invoices played over these invoices (2026-12-05), as the server
 * answers it: the filters (a part of the number, name or VAT number, whatever
 * the case; Riyadh days; kind; payment), newest first, one page, and each
 * sale with the credit note that returned it.
 */
export function fakeLedger(invoices: Invoice[]) {
  return vi.fn<(query: LedgerQuery) => Promise<LedgerPage | null>>(async (query) => {
    const returned = new Map(invoices.filter((i) => i.invoice_type_code === '381').map((i) => [i.related_invoice_number, i.invoice_number]));
    const kept = keptBy(invoices, query).sort((a, b) => b.id - a.id);
    const start = (query.page - 1) * query.pageSize;
    return {
      rows: kept.slice(start, start + query.pageSize).map((i) => ({
        ...i,
        returned_by: i.invoice_type_code === '388' ? (returned.get(i.invoice_number) ?? null) : null,
      })),
      total: kept.length,
    };
  });
}

/**
 * The files a screen saves (saveFile, src/download.ts): jsdom has no object
 * URLs and cannot follow the link, so each Blob is kept here instead.
 */
export function catchFiles(): Blob[] {
  const files: Blob[] = [];
  Object.defineProperty(URL, 'createObjectURL', {
    value: vi.fn<(blob: Blob) => string>((blob) => {
      files.push(blob);
      return 'blob:file';
    }),
    configurable: true,
    writable: true,
  });
  Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn<(url: string) => void>(), configurable: true, writable: true });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  return files;
}

/** The documents a ledger filter keeps, as the server filters them. */
function keptBy(invoices: Invoice[], filter: InvoiceFilter): Invoice[] {
  const q = filter.q?.toLowerCase();
  return invoices
    .filter((i) => !q || [i.invoice_number, i.customer_name, i.customer_vat, i.uuid].some((text) => text.toLowerCase().includes(q)))
    .filter((i) => !filter.from || riyadhDayOf(i.created_at) >= filter.from)
    .filter((i) => !filter.to || riyadhDayOf(i.created_at) <= filter.to)
    .filter((i) => !filter.type || i.invoice_type_code === filter.type)
    .filter((i) => !filter.payment || i.payment_method === filter.payment);
}

/** GET /api/v1/purchases's filters over these purchases (2026-12-15), as the server applies them. */
function purchasesKeptBy(purchases: Purchase[], filter: PurchaseFilter): Purchase[] {
  const q = filter.q?.toLowerCase();
  return purchases
    .filter((p) => !q || [p.purchase_number, p.supplier_name, p.supplier_invoice_no].some((text) => text.toLowerCase().includes(q)))
    .filter((p) => !filter.from || riyadhDayOf(p.created_at) >= filter.from)
    .filter((p) => !filter.to || riyadhDayOf(p.created_at) <= filter.to)
    .filter((p) => !filter.status || (filter.status === 'void' ? p.status === 'void' : p.status !== 'void' && p.payment_status === filter.status));
}

const dueOf = (p: Purchase) => Math.max(0, p.grand_total - p.paid_amount);

/**
 * The purchases screen's server reads played over these purchases
 * (2026-12-15): a page of what the filters keep, newest first; the figures of
 * the active ones the same filters keep; each supplier's active invoices.
 */
export function fakePurchases(purchases: Purchase[]) {
  return {
    onLoadPurchases: vi.fn<(query: PurchaseListQuery) => Promise<PurchaseListPage | null>>(async (query) => {
      const kept = purchasesKeptBy(purchases, query).sort((a, b) => b.id - a.id);
      const start = (query.page - 1) * query.pageSize;
      return { rows: kept.slice(start, start + query.pageSize), total: kept.length };
    }),
    onLoadPurchaseSummary: vi.fn<(filter: PurchaseFilter) => Promise<PurchaseSummary | null>>(async (filter) => {
      const active = purchasesKeptBy(purchases, filter).filter((p) => p.status !== 'void');
      const sum = (pick: (p: Purchase) => number) => roundMoney(active.reduce((total, p) => total + pick(p), 0));
      return { invoices: active.length, total: sum((p) => p.grand_total), vat: sum((p) => p.vat_total), due: sum(dueOf) };
    }),
    onLoadSupplierTotals: vi.fn<() => Promise<SupplierPurchaseTotals[] | null>>(async () => {
      const bySupplier = new Map<number, SupplierPurchaseTotals>();
      for (const p of purchases.filter((row) => row.status !== 'void')) {
        const row = bySupplier.get(p.supplier_id) ?? { supplier_id: p.supplier_id, invoices: 0, total: 0, due: 0 };
        bySupplier.set(p.supplier_id, { ...row, invoices: row.invoices + 1, total: roundMoney(row.total + p.grand_total), due: roundMoney(row.due + dueOf(p)) });
      }
      return [...bySupplier.values()].sort((a, b) => a.supplier_id - b.supplier_id);
    }),
  };
}

/**
 * The sales screen's figures, analytics and customers as the server gives
 * them (owner, 2026-12-15): every document the ledger's filter keeps, a credit
 * note taken off. The server takes each line's cost when sold; these
 * fixtures have none, so the products' cost price stands in for it. Without
 * `withCost`, the profit and the costs are null, as for the cashier.
 */
export function fakeSalesFigures(invoices: Invoice[], products: Product[], withCost = true) {
  const costOf = (productId: number) => products.find((p) => p.id === productId)?.cost_price ?? 0;
  const signOf = (i: Invoice) => (i.invoice_type_code === '381' ? -1 : 1);
  const marginOf = (profit: number, revenue: number) => (revenue > 0 ? Number(((profit / revenue) * 100).toFixed(1)) : 0);
  const net = (kept: Invoice[], pick: (i: Invoice) => number) => roundMoney(kept.reduce((total, i) => total + signOf(i) * pick(i), 0));
  const costIn = (i: Invoice) => (i.items ?? []).reduce((total, item) => total + item.qty * costOf(item.product_id), 0);
  return {
    onLoadSummary: vi.fn<(filter: InvoiceFilter) => Promise<InvoiceSummary | null>>(async (filter) => {
      const kept = keptBy(invoices, filter);
      const credits = kept.filter((i) => i.invoice_type_code === '381');
      const revenue = net(kept, (i) => i.subtotal);
      const profit = roundMoney(revenue - net(kept, costIn));
      return {
        sales_count: kept.length - credits.length,
        returns_count: credits.length,
        net_sales: net(kept, (i) => i.grand_total),
        returns_total: roundMoney(credits.reduce((total, i) => total + i.grand_total, 0)),
        net_vat: net(kept, (i) => i.vat_total),
        cash_total: Math.max(0, net(kept, (i) => i.cash_amount)),
        card_total: Math.max(0, net(kept, (i) => i.card_amount)),
        net_revenue: revenue,
        gross_profit: withCost ? profit : null,
        profit_margin: withCost ? marginOf(profit, revenue) : null,
      };
    }),
    onLoadAnalytics: vi.fn<(filter: InvoiceFilter) => Promise<InvoiceAnalytics | null>>(async (filter) => {
      const days = new Map<string, InvoiceDayFigures>();
      const products = new Map<number, InvoiceProductFigures & { cost: number }>();
      for (const i of keptBy(invoices, filter)) {
        const sign = signOf(i);
        const date = riyadhDayOf(i.created_at);
        const day = days.get(date) ?? { date, sales_count: 0, returns_count: 0, net_sales: 0, net_vat: 0 };
        days.set(date, {
          date,
          sales_count: day.sales_count + (sign > 0 ? 1 : 0),
          returns_count: day.returns_count + (sign < 0 ? 1 : 0),
          net_sales: roundMoney(day.net_sales + sign * i.grand_total),
          net_vat: roundMoney(day.net_vat + sign * i.vat_total),
        });
        for (const item of i.items ?? []) {
          const row = products.get(item.product_id) ?? {
            product_id: item.product_id, sku: item.sku, name_ar: item.name_ar, name_en: item.name_en,
            net_qty: 0, net_revenue: 0, net_cost: null, profit: null, margin: null, cost: 0,
          };
          products.set(item.product_id, {
            ...row,
            net_qty: row.net_qty + sign * item.qty,
            net_revenue: roundMoney(row.net_revenue + sign * item.line_subtotal),
            cost: row.cost + sign * item.qty * costOf(item.product_id),
          });
        }
      }
      return {
        days: [...days.values()].sort((a, b) => b.date.localeCompare(a.date)),
        products: [...products.values()]
          .sort((a, b) => b.net_revenue - a.net_revenue)
          .map(({ cost, ...p }) => {
            const profit = roundMoney(p.net_revenue - cost);
            return withCost ? { ...p, net_cost: roundMoney(cost), profit, margin: marginOf(profit, p.net_revenue) } : p;
          }),
      };
    }),
    onLoadCustomerTotals: vi.fn<() => Promise<CustomerSalesTotals[] | null>>(async () => {
      const totals = new Map<number, CustomerSalesTotals>();
      for (const i of invoices) {
        const id = i.customer_id;
        if (!id) continue;
        const row = totals.get(id) ?? { customer_id: id, sales_count: 0, net_total: 0 };
        totals.set(id, {
          customer_id: id,
          sales_count: row.sales_count + (i.invoice_type_code === '388' ? 1 : 0),
          net_total: roundMoney(row.net_total + signOf(i) * i.grand_total),
        });
      }
      return [...totals.values()].sort((a, b) => a.customer_id - b.customer_id);
    }),
  };
}

/**
 * The ledger's export as the server gives it (R6.4): what the filter keeps,
 * oldest first, at most `limit`, and how many it keeps in all.
 */
export function fakeExport(invoices: Invoice[], limit = 50_000) {
  return vi.fn<(filter: InvoiceFilter) => Promise<InvoiceExport | null>>(async (filter) => {
    const kept = keptBy(invoices, filter).sort((a, b) => a.id - b.id);
    return { rows: kept.slice(0, limit), row_count: kept.length, limit };
  });
}

/** Every server report with nothing in it, as the server answers a period without documents. */
export const EMPTY_REPORTS: ServerReports = {
  'daily-sales': { days: [], totals: { sales: 0, returns: 0, subtotal: 0, vat: 0, total: 0 } },
  'payment-methods': {
    cash: { invoices: 0, received: 0, refunded: 0 },
    card: { invoices: 0, received: 0, refunded: 0 },
    split: { invoices: 0, sales_total: 0, returns_total: 0 },
  },
  'top-items': { rows: [], row_count: 0, totals: { qty: 0, revenue: 0 } },
  'credit-notes': { rows: [], row_count: 0, totals: { count: 0, subtotal: 0, vat: 0, total: 0 } },
  'returned-items': { rows: [], row_count: 0, totals: { qty: 0, total: 0, credit_notes: 0 } },
  customers: { rows: [], row_count: 0, totals: { customers: 0, registered_total: 0, all_total: 0, sales_count: 0 } },
  'customer-profit': { rows: [], row_count: 0, totals: { invoices: 0, net_sales: 0, cost: 0, profit: 0 } },
  'gross-profit': { rows: [], row_count: 0, totals: { net_sales: 0, cost: 0, profit: 0 } },
  'slow-movers': { rows: [], row_count: 0, totals: { zero_sale: 0, capital: 0, stock_value: 0 } },
  purchases: { rows: [], row_count: 0, totals: { count: 0, subtotal: 0, vat: 0, total: 0, paid: 0, due: 0 } },
  'purchases-by-supplier': { rows: [], row_count: 0, totals: { total: 0, paid: 0, due: 0 } },
  'supplier-payables': { rows: [], row_count: 0, totals: { suppliers: 0, invoices: 0, total: 0, paid: 0, due: 0 } },
  vouchers: { rows: [], row_count: 0, totals: { receipts: 0, payments: 0, active: 0 } },
  'operating-expenses': { rows: [], row_count: 0, totals: { total: 0, cash: 0, bank: 0 } },
  'revenues-expenses': { rows: [], row_count: 0, totals: { revenue: 0, expense: 0 } },
  'stock-movements': { rows: [], row_count: 0, totals: { count: 0, qty_in: 0, qty_out: 0 } },
  wastage: { rows: [], row_count: 0, totals: { qty: 0, loss: 0, stock_value: 0 }, by_reason: [] },
  'trial-balance': { accounts: [], totals: { debit: 0, credit: 0, debit_balance: 0, credit_balance: 0 } },
  'financial-position': { items: [], totals: { current_assets: 0, liabilities: 0, net_position: 0, current_ratio: null } },
  'balance-sheet': { rows: [], totals: { assets: 0, liabilities: 0, equity: 0 } },
  'net-profit': { gross_sales: 0, returns: 0, net_sales: 0, cost: 0, gross_profit: 0, receipts: 0, payments: 0, net_profit: 0 },
  'cash-drawer': { rows: [], row_count: 0, totals: { inflow: 0, outflow: 0, balance: 0 } },
  'prepared-products': { rows: [], row_count: 0, totals: { products: 0, produced: 0, out_of_stock: 0, wasted: 0 } },
  'purchase-items': { rows: [], row_count: 0, totals: { lines: 0, subtotal: 0, vat: 0, total: 0 } },
  'raw-consumption': { rows: [], row_count: 0, totals: { products: 0, cost: 0 } },
  'daily-production': { rows: [], row_count: 0, totals: { batches: 0, days: 0, total_cost: 0 } },
  'production-cost': { rows: [], row_count: 0, totals: { batches: 0, total_cost: 0, estimate_cost: 0, difference: 0 } },
};

/**
 * GET /api/v1/reports/<name> (R6.1b, 2026-12-05): the reports given, the
 * others empty. `asked` records each call (a mock of the generic loader
 * itself would lose its types).
 */
export function fakeReports(reports: Partial<ServerReports> = {}) {
  const all: ServerReports = { ...EMPTY_REPORTS, ...reports };
  const asked = vi.fn<(name: ServerReportName, query: ReportQuery) => void>();
  const load: LoadReport = async (name, period) => {
    asked(name, period);
    return all[name];
  };
  return Object.assign(load, { asked });
}

/**
 * A new product's prices and quantities start empty (owner, 2026-12-14): a
 * test types the numbers the form used to offer (cost 10.00, price 15.00,
 * opening stock 25, alert at 10), in the fields the form shows for its kind.
 */
export function typeProductNumbers(lang: 'ar' | 'en' = 'ar', values = { cost: '10.00', price: '15.00', stock: '25', min: '10' }): void {
  const labels =
    lang === 'ar'
      ? { cost: 'سعر التكلفة', price: 'سعر البيع (شامل الضريبة)', stock: 'الرصيد الافتتاحي', min: 'حد التنبيه الأدنى' }
      : { cost: 'Cost Price', price: 'Sell Price (Incl. VAT)', stock: 'Initial Stock', min: 'Low Stock Alert' };
  for (const key of ['cost', 'price', 'stock', 'min'] as const) {
    const input = screen.queryByLabelText(labels[key], { selector: 'input' });
    if (input) fireEvent.change(input, { target: { value: values[key] } });
  }
}
