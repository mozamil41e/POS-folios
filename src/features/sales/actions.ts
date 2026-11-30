import type { BootstrapPayload, Customer, Invoice, InvoiceSubtype, OrganizationSettings } from '../../../shared/types';
import { jsonRequest } from '../../api/client';
import type { WorkspaceApi } from '../../app/workspace';
import { translations } from '../../i18n';
import type { CustomerPayload, SalePayload } from './types';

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

    updateCustomer: async (id: number, payload: CustomerPayload): Promise<boolean> => {
      const body = await api.call<{ customers?: Customer[] }>(`/api/customers/${id}`, jsonRequest('PUT', payload), 'Failed to update customer');
      if (!body) return false;
      api.merge({ customers: body.customers });
      api.notify(t.customerUpdated);
      return true;
    },
  };
}
