import type { InvoiceFilter } from '../../../shared/schemas/invoice-list';
import type {
  BootstrapPayload,
  Customer,
  CustomerSalesTotals,
  Invoice,
  InvoiceAnalytics,
  InvoiceExport,
  InvoiceSubtype,
  InvoiceSummary,
  LedgerInvoice,
  OrderType,
  OrganizationSettings,
} from '../../../shared/types';
import { jsonRequest } from '../../api/client';
import type { WorkspaceApi } from '../../app/workspace';
import { translations } from '../../i18n';
import type { CustomerPayload, LedgerPage, LedgerQuery, SalePayload } from './types';

/** The ledger's filters as a query string ('' when none). */
function queryOf(filter: InvoiceFilter): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) if (value) params.set(key, String(value));
  const query = params.toString();
  return query ? `?${query}` : '';
}

type SaleAnswer = {
  invoice?: Invoice;
  settings?: OrganizationSettings;
  products?: BootstrapPayload['products'];
  invoices?: BootstrapPayload['invoices'];
  movements?: BootstrapPayload['movements'];
};

export interface HeldCartPayload {
  label: string;
  items: Array<{ product_id: number; qty: number }>;
  discount: number;
  customer_id: number | null;
  invoice_subtype: InvoiceSubtype;
  /** Kept with the cart; null while not chosen yet. */
  order_type: OrderType | null;
}

/**
 * The saves of the till and the sales screen (R4.6e, moved from App.tsx
 * unchanged): sales, credit notes, held carts, customers. A sale or a credit
 * note opens its receipt (`openReceipt`); only a sale prints by itself, when
 * the settings say so.
 */
export function salesActions(api: WorkspaceApi, openReceipt: (invoice: Invoice, autoPrint: boolean) => void) {
  const t = translations[api.lang];
  const afterSale = (body: SaleAnswer) =>
    api.merge({ settings: body.settings, products: body.products, invoices: body.invoices, movements: body.movements });

  return {
    checkout: async ({ idempotency_key: idempotencyKey, ...payload }: SalePayload): Promise<boolean> => {
      // R2.5a: the key goes in the Idempotency-Key header, not in the sale itself.
      const body = await api.call<SaleAnswer>('/api/invoices', jsonRequest('POST', payload, { 'Idempotency-Key': idempotencyKey }), 'Checkout failed');
      if (!body) return false;
      afterSale(body);
      if (body.invoice) {
        openReceipt(body.invoice, (body.settings?.auto_print_receipt ?? api.data?.settings.auto_print_receipt) === 1);
        api.notify(t.invoiceIssued(body.invoice.invoice_number));
      }
      return true;
    },

    creditNote: async (invoiceId: number): Promise<boolean> => {
      const body = await api.call<SaleAnswer>(`/api/invoices/${invoiceId}/credit-note`, { method: 'POST' }, 'Credit note failed');
      if (!body) return false;
      afterSale(body);
      if (body.invoice) {
        api.notify(t.creditNoteIssued(body.invoice.invoice_number));
        // The credit note's receipt is printed on demand, never automatically.
        openReceipt(body.invoice, false);
      }
      return true;
    },

    holdCart: async (payload: HeldCartPayload): Promise<boolean> => {
      const body = await api.call<{ heldCarts?: BootstrapPayload['heldCarts'] }>('/api/carts/hold', jsonRequest('POST', payload), 'Failed to hold the order');
      if (!body) return false;
      api.merge({ heldCarts: body.heldCarts });
      return true;
    },

    deleteHeldCart: async (id: number): Promise<boolean> => {
      const body = await api.call<{ heldCarts?: BootstrapPayload['heldCarts'] }>(`/api/carts/hold/${id}`, { method: 'DELETE' }, 'Failed to remove the held order');
      if (!body) return false;
      api.merge({ heldCarts: body.heldCarts });
      return true;
    },

    /** Resolves with the new customer's id, or 0 when it was not saved. */
    createCustomer: async (payload: CustomerPayload): Promise<number> => {
      const body = await api.call<{ customerId?: number; customers?: Customer[] }>('/api/customers', jsonRequest('POST', payload), 'Failed to add customer');
      if (!body) return 0;
      api.merge({ customers: body.customers });
      api.notify(t.customerAdded);
      return body.customerId ?? 0;
    },

    /** A page of the ledger, searched and filtered by the server (owner, 2026-12-05); null after a failure, already reported. */
    loadInvoices: async ({ page, pageSize, ...filter }: LedgerQuery): Promise<LedgerPage | null> => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      for (const [key, value] of Object.entries(filter)) if (value) params.set(key, value);
      const body = await api.call<{ data: LedgerInvoice[]; meta: { total: number } }>(`/api/v1/invoices?${params.toString()}`, {}, t.invoicesLoadFailed);
      return body ? { rows: body.data, total: body.meta.total } : null;
    },

    /** Every document the ledger's filters keep, for its CSV file (R6.4, reports.view); null after a failure, already reported. */
    exportInvoices: async (filter: InvoiceFilter): Promise<InvoiceExport | null> => {
      const body = await api.call<{ data: InvoiceExport }>(`/api/v1/invoices/export${queryOf(filter)}`, {}, t.invoicesExportFailed);
      return body?.data ?? null;
    },

    /** The sales screen's figures for the ledger's filters, over every document (owner, 2026-12-15); null after a failure, already reported. */
    loadInvoiceSummary: async (filter: InvoiceFilter): Promise<InvoiceSummary | null> => {
      const body = await api.call<{ data: InvoiceSummary }>(`/api/v1/invoices/summary${queryOf(filter)}`, {}, t.salesFiguresLoadFailed);
      return body?.data ?? null;
    },

    /** The analytics tab for the same filters: each day and each product; null after a failure, already reported. */
    loadInvoiceAnalytics: async (filter: InvoiceFilter): Promise<InvoiceAnalytics | null> => {
      const body = await api.call<{ data: InvoiceAnalytics }>(`/api/v1/invoices/analytics${queryOf(filter)}`, {}, t.salesFiguresLoadFailed);
      return body?.data ?? null;
    },

    /** Each customer's documents, all of them (the customers tab); null after a failure, already reported. */
    loadCustomerTotals: async (): Promise<CustomerSalesTotals[] | null> => {
      const body = await api.call<{ data: CustomerSalesTotals[] }>('/api/v1/invoices/by-customer', {}, t.salesFiguresLoadFailed);
      return body?.data ?? null;
    },

    updateCustomer: async (id: number, payload: CustomerPayload): Promise<boolean> => {
      const body = await api.call<{ customers?: Customer[] }>(`/api/customers/${id}`, jsonRequest('PUT', payload), 'Failed to update customer');
      if (!body) return false;
      api.merge({ customers: body.customers });
      api.notify(t.customerUpdated);
      return true;
    },
  };
}
