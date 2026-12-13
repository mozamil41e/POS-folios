import { useState } from 'react';
import { BookOpen, Factory, Layers } from 'lucide-react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { isPrepared } from '../../../shared/constants';
import type { Language, Product, ProductionBatch, Unit } from '../../../shared/types';
import { LanguageContext } from '../../i18n-context';
import { PRIMARY_BUTTON, Tabs } from '../../ui';
import { BatchDetailsModal } from './BatchDetailsModal';
import { BatchesTab } from './BatchesTab';
import { BatchFormModal } from './BatchFormModal';
import { productionMessages } from './messages';
import { RecipeFormModal } from './RecipeFormModal';
import { RecipesTab } from './RecipesTab';
import type { BatchPayload, ProductionSaves, RecipePayload } from './types';

export interface ProductionViewProps extends ProductionSaves {
  lang: Language;
  products: Product[];
  units?: Unit[];
  pageSize?: number;
  /** Costs are shown to whoever may see them (D11); the kitchen sees quantities. */
  canViewCost: boolean;
}

type Section = 'batches' | 'recipes';

/** The keys of the screen's reads: a batch or its void asks the list again, a saved recipe the recipes. */
export const PRODUCTION_KEYS = {
  recipes: ['production', 'recipes'] as const,
  batches: ['production', 'batches'] as const,
};

/**
 * Production (owner, 2026-12-13, the restaurant manager's spec, stage B):
 * batches of prepared products made from their recipes, and the recipes.
 * Everyone who opens it has production.manage (src/routes.ts).
 */
export function ProductionView({
  lang,
  products,
  units = [],
  pageSize = 10,
  canViewCost,
  loadRecipes,
  saveRecipe,
  loadBatches,
  createBatch,
  voidBatch,
}: ProductionViewProps) {
  const t = productionMessages[lang];
  const queryClient = useQueryClient();
  const [section, setSection] = useState<Section>('batches');
  const [page, setPage] = useState(1);
  const [batchFormOpen, setBatchFormOpen] = useState(false);
  const [details, setDetails] = useState<ProductionBatch | null>(null);
  const [editing, setEditing] = useState<Product | null>(null);

  const recipes = useQuery({ queryKey: PRODUCTION_KEYS.recipes, queryFn: loadRecipes });
  const batches = useQuery({
    queryKey: [...PRODUCTION_KEYS.batches, page, pageSize],
    queryFn: () => loadBatches(page, pageSize),
    placeholderData: keepPreviousData,
  });

  const prepared = products.filter((p) => p.active === 1 && isPrepared(p));
  const recipeList = recipes.data ?? [];

  const refreshBatches = () => queryClient.invalidateQueries({ queryKey: PRODUCTION_KEYS.batches });

  const handleCreate = async (payload: BatchPayload) => {
    const batch = await createBatch(payload);
    if (batch) {
      setPage(1);
      await refreshBatches();
    }
    return batch;
  };

  const handleVoid = async (batchId: number, reason: string) => {
    const batch = await voidBatch(batchId, reason);
    if (batch) await refreshBatches();
    return batch;
  };

  const handleSaveRecipe = async (productId: number, payload: RecipePayload, productName: string) => {
    const recipe = await saveRecipe(productId, payload, productName);
    if (recipe) await queryClient.invalidateQueries({ queryKey: PRODUCTION_KEYS.recipes });
    return recipe;
  };

  return (
    <LanguageContext.Provider value={lang}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{t.title}</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{t.subtitle}</p>
          </div>
          <button type="button" onClick={() => setBatchFormOpen(true)} className={`${PRIMARY_BUTTON} whitespace-nowrap self-start`}>
            <Factory className="w-4 h-4" aria-hidden="true" />
            {t.newBatch}
          </button>
        </div>

        <Tabs<Section>
          label={t.sections}
          value={section}
          onChange={setSection}
          items={[
            { value: 'batches', label: t.batchesTab, icon: <Layers className="w-3.5 h-3.5" aria-hidden="true" /> },
            { value: 'recipes', label: t.recipesTab, icon: <BookOpen className="w-3.5 h-3.5" aria-hidden="true" /> },
          ]}
        />

        {section === 'batches' ? (
          <BatchesTab
            rows={batches.data?.rows ?? []}
            total={batches.data?.total ?? 0}
            page={page}
            pageSize={pageSize}
            loading={batches.isPending}
            failed={batches.isError || batches.data === null}
            canViewCost={canViewCost}
            onPage={setPage}
            onDetails={setDetails}
          />
        ) : (
          <RecipesTab
            prepared={prepared}
            products={products}
            units={units}
            recipes={recipeList}
            loading={recipes.isPending}
            failed={recipes.isError || recipes.data === null}
            canViewCost={canViewCost}
            pageSize={pageSize}
            onEdit={setEditing}
          />
        )}

        {batchFormOpen && (
          <BatchFormModal
            products={prepared}
            allProducts={products}
            units={units}
            recipes={recipeList}
            canViewCost={canViewCost}
            onCreate={handleCreate}
            onClose={() => setBatchFormOpen(false)}
          />
        )}
        {details && <BatchDetailsModal key={details.id} batch={details} onVoid={handleVoid} onClose={() => setDetails(null)} />}
        {editing && (
          <RecipeFormModal
            key={editing.id}
            product={editing}
            recipe={recipeList.find((r) => r.product_id === editing.id)}
            products={products}
            units={units}
            canViewCost={canViewCost}
            onSave={handleSaveRecipe}
            onClose={() => setEditing(null)}
          />
        )}
      </div>
    </LanguageContext.Provider>
  );
}
