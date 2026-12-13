import type { BootstrapPayload, ProductionBatch, Recipe } from '../../../shared/types';
import { jsonRequest } from '../../api/client';
import type { WorkspaceApi } from '../../app/workspace';
import { translations } from '../../i18n';
import type { BatchPage, BatchPayload, ProductionSaves, RecipePayload } from './types';

/**
 * The production screen's saves (owner, 2026-12-13, stage B). Recipes and the
 * list of batches are read from API v1; a batch and its void go through the
 * screen's routes, which answer the products and movements they changed.
 */
export function productionActions(api: WorkspaceApi): ProductionSaves {
  const t = translations[api.lang];
  return {
    loadRecipes: async (): Promise<Recipe[] | null> => {
      const body = await api.call<{ data: Recipe[] }>('/api/v1/recipes', {}, t.productionLoadFailed);
      return body?.data ?? null;
    },

    saveRecipe: async (productId: number, payload: RecipePayload, productName: string): Promise<Recipe | null> => {
      const body = await api.call<{ data: Recipe }>(`/api/v1/products/${productId}/recipe`, jsonRequest('PUT', payload), 'Failed to save recipe');
      if (!body) return null;
      api.notify(t.recipeSaved(productName));
      return body.data;
    },

    loadBatches: async (page: number, pageSize: number): Promise<BatchPage | null> => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      const body = await api.call<{ data: ProductionBatch[]; meta?: { total?: number } }>(`/api/v1/production-batches?${params.toString()}`, {}, t.productionLoadFailed);
      return body ? { rows: body.data, total: body.meta?.total ?? body.data.length } : null;
    },

    createBatch: async (payload: BatchPayload): Promise<ProductionBatch | null> => {
      const body = await api.call<{
        batch?: ProductionBatch;
        products?: BootstrapPayload['products'];
        movements?: BootstrapPayload['movements'];
      }>('/api/production-batches', jsonRequest('POST', payload), 'Failed to record production');
      if (!body?.batch) return null;
      api.merge({ products: body.products, movements: body.movements });
      api.notify(t.batchCreated(body.batch.batch_number));
      return body.batch;
    },

    voidBatch: async (batchId: number, reason: string): Promise<ProductionBatch | null> => {
      const body = await api.call<{
        batch?: ProductionBatch;
        products?: BootstrapPayload['products'];
        movements?: BootstrapPayload['movements'];
      }>(`/api/production-batches/${batchId}/void`, jsonRequest('POST', { reason }), 'Failed to void production batch');
      if (!body?.batch) return null;
      api.merge({ products: body.products, movements: body.movements });
      api.notify(t.batchVoided(body.batch.batch_number));
      return body.batch;
    },
  };
}
