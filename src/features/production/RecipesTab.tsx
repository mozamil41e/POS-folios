import type { Product, Recipe, Unit } from '../../../shared/types';
import { useLang } from '../../i18n-context';
import { DataTable, SECONDARY_BUTTON, type Column } from '../../ui';
import { productUnitName } from '../../units';
import { nameOf, qtyText, recipeUnitCost, unitCostText } from './figures';
import { useProductionWords } from './messages';

interface RecipesTabProps {
  /** The active prepared products. */
  prepared: Product[];
  /** Every product the screen holds: the ingredients' costs. */
  products: Product[];
  units: Unit[];
  recipes: Recipe[];
  loading: boolean;
  failed: boolean;
  canViewCost: boolean;
  pageSize: number;
  onEdit: (product: Product) => void;
}

/** Each prepared product with its recipe: what it makes, how many ingredients, and what one unit costs today. */
export function RecipesTab({ prepared, products, units, recipes, loading, failed, canViewCost, pageSize, onEdit }: RecipesTabProps) {
  const t = useProductionWords();
  const lang = useLang();
  const recipeOf = (p: Product) => recipes.find((r) => r.product_id === p.id && r.lines.length > 0);

  const columns: Column<Product>[] = [
    { key: 'product', header: t.colProduct, cell: (p) => <span className="font-medium">{nameOf(p, lang)}</span> },
    { key: 'sku', header: 'SKU', className: 'font-mono', cell: (p) => p.sku },
    {
      key: 'recipe',
      header: t.colRecipe,
      cell: (p) => {
        const recipe = recipeOf(p);
        if (!recipe) return <span className="text-amber-700 dark:text-amber-400 font-semibold">{t.noRecipeYet}</span>;
        return `${t.colYield} ${qtyText(recipe.yield_qty)} ${productUnitName(p, units, lang)} · ${t.ingredientsCount(recipe.lines.length)}`;
      },
    },
    ...(canViewCost
      ? [
          {
            key: 'cost',
            header: t.colRecipeCost,
            align: 'end',
            className: 'font-mono tabular-nums',
            cell: (p) => {
              const recipe = recipeOf(p);
              return recipe ? unitCostText(recipeUnitCost(recipe.lines, recipe.yield_qty, products), lang) : '—';
            },
          } satisfies Column<Product>,
        ]
      : []),
    {
      key: 'stock',
      header: t.colStock,
      align: 'center',
      className: 'font-mono tabular-nums',
      cell: (p) => `${qtyText(p.stock_qty)} ${productUnitName(p, units, lang)}`,
    },
    {
      key: 'edit',
      header: '',
      align: 'end',
      cell: (p) => (
        <button type="button" onClick={() => onEdit(p)} className={SECONDARY_BUTTON}>
          {recipeOf(p) ? t.editRecipe : t.writeRecipe}
        </button>
      ),
    },
  ];

  return (
    <DataTable
      lang={lang}
      caption={t.recipesCaption}
      columns={columns}
      rows={prepared}
      rowKey={(p) => p.id}
      emptyText={loading ? t.loading : failed ? t.loadFailed : t.noPreparedProducts}
      pageSize={pageSize}
    />
  );
}
