import type { ProductionBatch, Recipe } from '../../../shared/types';

/** A recipe as the form sends it (PUT /api/v1/products/:id/recipe): each line in the unit it was written in. */
export interface RecipePayload {
  yield_qty: number;
  notes: string;
  lines: Array<{ component_id: number; qty: number; unit_id?: number }>;
}

/** A batch as the form sends it (POST /api/production-batches). */
export interface BatchPayload {
  product_id: number;
  qty: number;
  notes: string;
}

/** One page of batches from the server, newest first. */
export interface BatchPage {
  rows: ProductionBatch[];
  total: number;
}

/** The production screen's saves and reads, from productionActions. */
export interface ProductionSaves {
  loadRecipes: () => Promise<Recipe[] | null>;
  saveRecipe: (productId: number, payload: RecipePayload, productName: string) => Promise<Recipe | null>;
  loadBatches: (page: number, pageSize: number) => Promise<BatchPage | null>;
  /** The new batch, or null when it was refused (the reason already said). */
  createBatch: (payload: BatchPayload) => Promise<ProductionBatch | null>;
  voidBatch: (batchId: number, reason: string) => Promise<ProductionBatch | null>;
}
