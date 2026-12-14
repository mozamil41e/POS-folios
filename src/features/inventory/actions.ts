import type { BootstrapPayload, Category, Product, Unit } from '../../../shared/types';
import type { ImportReport } from '../../../shared/schemas/product-import';
import { jsonRequest } from '../../api/client';
import type { WorkspaceApi } from '../../app/workspace';
import { translations } from '../../i18n';
import type { ProductImageChange, ProductPayload, StockMovementPayload, UnitPayload, WastePayload } from './types';

type CatalogAnswer = {
  products?: BootstrapPayload['products'];
  categories?: BootstrapPayload['categories'];
  movements?: BootstrapPayload['movements'];
  units?: BootstrapPayload['units'];
};

/** The inventory screen's saves (R4.6e, moved from App.tsx unchanged): products, CSV import, categories, stock. */
export function inventoryActions(api: WorkspaceApi) {
  const t = translations[api.lang];
  // Product and category answers may carry any of these lists; merge what came back.
  const mergeCatalog = (body: CatalogAnswer) =>
    api.merge({ products: body.products, categories: body.categories, movements: body.movements, units: body.units });

  /**
   * The picture chosen in the form (owner, 2026-12-12), once the product is
   * saved; the product list the save answered gets its new version. False
   * when it failed (already said: the product itself is saved).
   */
  const savePicture = async (id: number, image: ProductImageChange, products: Product[] | undefined): Promise<boolean> => {
    const url = `/api/v1/products/${id}/image`;
    const body =
      image === null
        ? await api.call<{ data: Product }>(url, { method: 'DELETE' }, 'Failed to remove the picture')
        : await api.call<{ data: Product }>(url, jsonRequest('PUT', { image }), 'Failed to save the picture');
    if (!body?.data) return false;
    const stamp = body.data.image_updated_at ?? null;
    if (products) api.merge({ products: products.map((p) => (p.id === id ? { ...p, image_updated_at: stamp } : p)) });
    return true;
  };

  return {
    /** `image`: the picture chosen in the form, sent once the product exists. */
    createProduct: async (payload: ProductPayload, image?: ProductImageChange): Promise<boolean> => {
      const body = await api.call<CatalogAnswer & { product?: Product }>('/api/products', jsonRequest('POST', payload), 'Failed to add product');
      if (!body) return false;
      mergeCatalog(body);
      if (typeof image === 'string' && body.product && !(await savePicture(body.product.id, image, body.products))) return true;
      api.notify(t.productAdded);
      return true;
    },

    /** `image`: a new picture, or null to remove it; left out, the picture stays. */
    updateProduct: async (id: number, payload: ProductPayload, image?: ProductImageChange): Promise<boolean> => {
      const body = await api.call<CatalogAnswer>(`/api/products/${id}`, jsonRequest('PUT', payload), 'Failed to update product');
      if (!body) return false;
      mergeCatalog(body);
      if (image !== undefined && !(await savePicture(id, image, body.products))) return true;
      api.notify(t.productUpdated);
      return true;
    },

    /** Disables or enables a product (owner, 2026-12-12); the answer carries the lists. */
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

    /** Units of measure (owner, 2026-12-13): resolves with the new unit's id, or 0. */
    createUnit: async (payload: UnitPayload): Promise<number> => {
      const body = await api.call<CatalogAnswer & { unit?: Unit }>('/api/units', jsonRequest('POST', payload), 'Failed to add unit');
      if (!body) return 0;
      mergeCatalog(body);
      api.notify(t.unitAdded);
      return body.unit?.id ?? 0;
    },

    /** A unit's names; the products kept in it come back with the new name. */
    updateUnit: async (id: number, payload: { name_ar: string; name_en: string }): Promise<boolean> => {
      const body = await api.call<CatalogAnswer>(`/api/units/${id}`, jsonRequest('PUT', payload), 'Failed to update unit');
      if (!body) return false;
      mergeCatalog(body);
      api.notify(t.unitUpdated);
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

    /** The till's order of the active products (owner, 2026-12-12); the till says when it is saved. */
    reorderProducts: async (ids: number[]): Promise<boolean> => {
      const body = await api.call<CatalogAnswer>('/api/products/order', jsonRequest('POST', { ids }), 'Failed to save the product order');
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

    /** Stock thrown away (owner, 2026-12-14, stage C): the products and movements back, as a movement. */
    recordWaste: async (payload: WastePayload): Promise<boolean> => {
      const body = await api.call<CatalogAnswer>('/api/inventory/waste', jsonRequest('POST', payload), 'Waste failed');
      if (!body) return false;
      api.merge({ products: body.products, movements: body.movements });
      api.notify(t.wasteRecorded);
      return true;
    },
  };
}
