import type { BootstrapPayload, Purchase } from '../../../shared/types';
import { jsonRequest } from '../../api/client';
import type { WorkspaceApi } from '../../app/workspace';
import { translations } from '../../i18n';
import type { PurchasePayload, SupplierPayload } from './types';

/** The purchases screen's saves (R4.6e, moved from App.tsx unchanged): suppliers, purchases, payments, voids. */
export function purchasesActions(api: WorkspaceApi) {
  const t = translations[api.lang];
  return {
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
