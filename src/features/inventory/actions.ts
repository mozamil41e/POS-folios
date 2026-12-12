import type { BootstrapPayload, Category, Product } from '../../../shared/types';
import type { ImportReport } from '../../../shared/schemas/product-import';
import { jsonRequest } from '../../api/client';
import type { WorkspaceApi } from '../../app/workspace';
import { translations } from '../../i18n';
import type { ProductPayload, StockMovementPayload } from './types';

type CatalogAnswer = {
  products?: BootstrapPayload['products'];
  categories?: BootstrapPayload['categories'];
  movements?: BootstrapPayload['movements'];
};

/** The inventory screen's saves (R4.6e, moved from App.tsx unchanged): products, CSV import, categories, stock. */
export function inventoryActions(api: WorkspaceApi) {
  const t = translations[api.lang];
  // Product and category answers may carry any of these lists; merge what came back.
  const mergeCatalog = (body: CatalogAnswer) => api.merge({ products: body.products, categories: body.categories, movements: body.movements });

  return {
    createProduct: async (payload: ProductPayload): Promise<boolean> => {
      const body = await api.call<CatalogAnswer>('/api/products', jsonRequest('POST', payload), 'Failed to add product');
      if (!body) return false;
      mergeCatalog(body);
      api.notify(t.productAdded);
      return true;
    },

    updateProduct: async (id: number, payload: ProductPayload): Promise<boolean> => {
      const body = await api.call<CatalogAnswer>(`/api/products/${id}`, jsonRequest('PUT', payload), 'Failed to update product');
      if (!body) return false;
      mergeCatalog(body);
      api.notify(t.productUpdated);
      return true;
    },

    /** Disables or enables a product (owner, 2026-12-06); the answer carries the lists. */
    setProductActive: async (id: number, active: boolean): Promise<boolean> => {
      const url = `/api/products/${id}/${active ? 'activate' : 'deactivate'}`;
      const body = await api.call<CatalogAnswer>(url, { method: 'POST' }, active ? 'Failed to enable product' : 'Failed to disable product');
      if (!body) return false;
      mergeCatalog(body);
      api.notify(active ? t.productEnabled : t.productDisabled);
      return true;
    },

    /** Deletes a product for good; one with records is refused, and its message says to disable it. */
    deleteProduct: async (id: number): Promise<boolean> => {
      const body = await api.call<CatalogAnswer>(`/api/products/${id}`, { method: 'DELETE' }, 'Failed to delete product');
      if (!body) return false;
      mergeCatalog(body);
      api.notify(t.productDeleted);
      return true;
    },

    /** The disabled products, for the inventory screen's "disabled" filter (at most 200). */
    loadInactiveProducts: async (): Promise<Product[] | null> => {
      const body = await api.call<{ data: Product[] }>('/api/v1/products?active=0&pageSize=200', {}, 'Failed to load disabled products');
      return body?.data ?? null;
    },

    /** CSV import (R2.4a): `dryRun` asks for the preview; otherwise all rows are added at once. */
    importProducts: async (csv: string, dryRun: boolean): Promise<ImportReport | null> => {
      const body = await api.call<ImportReport & CatalogAnswer>('/api/products/import', jsonRequest('POST', { csv, dryRun }), 'Import failed');
      if (!body) return null;
      if (!dryRun) {
        mergeCatalog(body);
        api.notify(t.productsImported(body.imported));
      }
      return body;
    },

    /** Resolves with the new category's id, or 0. */
    createCategory: async (payload: { name_ar: string; name_en: string }): Promise<number> => {
      const body = await api.call<CatalogAnswer & { category?: Category }>('/api/categories', jsonRequest('POST', payload), 'Failed to add category');
      if (!body) return 0;
      mergeCatalog(body);
      api.notify(t.categoryAdded);
      return body.category?.id ?? 0;
    },

    updateCategory: async (id: number, payload: { name_ar: string; name_en: string }): Promise<boolean> => {
      const body = await api.call<CatalogAnswer>(`/api/categories/${id}`, jsonRequest('PUT', payload), 'Failed to update category');
      if (!body) return false;
      mergeCatalog(body);
      api.notify(t.categoryUpdated);
      return true;
    },

    deleteCategory: async (id: number): Promise<boolean> => {
      const body = await api.call<CatalogAnswer>(`/api/categories/${id}`, { method: 'DELETE' }, 'Failed to delete category');
      if (!body) return false;
      mergeCatalog(body);
      api.notify(t.categoryDeleted);
      return true;
    },

    reorderCategories: async (ids: number[]): Promise<boolean> => {
      const body = await api.call<CatalogAnswer>('/api/categories/order', jsonRequest('POST', { ids }), 'Failed to reorder categories');
      if (!body) return false;
      mergeCatalog(body);
      return true;
    },

    stockMovement: async (payload: StockMovementPayload & { reference_no?: string }): Promise<boolean> => {
      const body = await api.call<CatalogAnswer>('/api/inventory/movement', jsonRequest('POST', payload), 'Movement failed');
      if (!body) return false;
      api.merge({ products: body.products, movements: body.movements });
      api.notify(t.stockUpdated);
      return true;
    },
  };
}
