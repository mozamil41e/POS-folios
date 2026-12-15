import type { PurchaseFilter } from '../../../shared/schemas/purchase-list';
import type { BootstrapPayload, Purchase, PurchaseSummary, SupplierPurchaseTotals } from '../../../shared/types';
import { jsonRequest } from '../../api/client';
import type { WorkspaceApi } from '../../app/workspace';
import { translations } from '../../i18n';
import type { PurchaseListPage, PurchaseListQuery, PurchasePayload, SupplierPayload } from './types';

/** The filters a request carries, the empty ones left out. */
function queryOf(filter: PurchaseFilter): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) if (value) params.set(key, value);
  const query = params.toString();
  return query ? `?${query}` : '';
}

/**
 * The purchases screen's saves (R4.6e, moved from App.tsx unchanged):
 * suppliers, purchases, payments, voids; and its reads from the server (owner,
 * 2026-12-15): the invoice list, its figures and each supplier's totals.
 */
export function purchasesActions(api: WorkspaceApi) {
  const t = translations[api.lang];
  return {
    /** A page of the invoices the filters keep; null after a failure, already reported. */
    loadPurchases: async ({ page, pageSize, ...filter }: PurchaseListQuery): Promise<PurchaseListPage | null> => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      for (const [key, value] of Object.entries(filter)) if (value) params.set(key, value);
      const body = await api.call<{ data: Purchase[]; meta: { total: number } }>(`/api/v1/purchases?${params.toString()}`, {}, t.purchasesLoadFailed);
      return body ? { rows: body.data, total: body.meta.total } : null;
    },

    /** What the same filters keep, added up over every invoice (the screen's figures); null after a failure. */
    loadPurchaseSummary: async (filter: PurchaseFilter): Promise<PurchaseSummary | null> => {
      const body = await api.call<{ data: PurchaseSummary }>(`/api/v1/purchases/summary${queryOf(filter)}`, {}, t.purchasesLoadFailed);
      return body?.data ?? null;
    },

    /** Each supplier's invoices, all of them (the suppliers tab); null after a failure. */
    loadSupplierTotals: async (): Promise<SupplierPurchaseTotals[] | null> => {
      const body = await api.call<{ data: SupplierPurchaseTotals[] }>('/api/v1/purchases/by-supplier', {}, t.purchasesLoadFailed);
      return body?.data ?? null;
    },

    /** Resolves with the new supplier's id, or 0 when it was not saved. */
    createSupplier: async (payload: SupplierPayload): Promise<number> => {
      const body = await api.call<{ supplierId?: number; suppliers?: BootstrapPayload['suppliers'] }>('/api/suppliers', jsonRequest('POST', payload), 'Failed to add supplier');
      if (!body) return 0;
      api.merge({ suppliers: body.suppliers });
      api.notify(t.supplierAdded);
      return body.supplierId ?? 0;
    },

    createPurchase: async (payload: PurchasePayload): Promise<boolean> => {
      const body = await api.call<{
        purchase?: Purchase;
        purchases?: BootstrapPayload['purchases'];
        products?: BootstrapPayload['products'];
        movements?: BootstrapPayload['movements'];
      }>('/api/purchases', jsonRequest('POST', payload), 'Failed to record purchase');
      if (!body) return false;
      api.merge({ purchases: body.purchases, products: body.products, movements: body.movements });
      api.notify(t.purchaseRecorded(body.purchase?.purchase_number ?? ''));
      return true;
    },

    payPurchase: async (purchaseId: number, amount: number): Promise<boolean> => {
      const body = await api.call<{ purchases?: BootstrapPayload['purchases'] }>(`/api/purchases/${purchaseId}/pay`, jsonRequest('POST', { amount }), 'Payment failed');
      if (!body) return false;
      api.merge({ purchases: body.purchases });
      api.notify(t.supplierPaymentRecorded);
      return true;
    },

    /** Voids a whole invoice with its reason (owner, 2026-12-12): the purchase, the stock and the movements change. */
    voidPurchase: async (purchaseId: number, reason: string): Promise<boolean> => {
      const body = await api.call<{
        purchases?: BootstrapPayload['purchases'];
        products?: BootstrapPayload['products'];
        movements?: BootstrapPayload['movements'];
      }>(`/api/purchases/${purchaseId}/void`, jsonRequest('POST', { reason }), 'Failed to void purchase');
      if (!body) return false;
      api.merge({ purchases: body.purchases, products: body.products, movements: body.movements });
      api.notify(t.purchaseVoided(body.purchases?.find((p) => p.id === purchaseId)?.purchase_number ?? ''));
      return true;
    },
  };
}
