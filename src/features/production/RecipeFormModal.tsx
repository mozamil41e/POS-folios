import { useState, type FormEvent } from 'react';
import { BookOpen, Trash2, X } from 'lucide-react';
import { holdsStock } from '../../../shared/constants';
import { roundQty } from '../../../shared/money';
import type { Product, Recipe, Unit } from '../../../shared/types';
import { actualUnitsFor, fixedFactor, hasAtMost3Decimals, quantityFits, toBaseQty } from '../../../shared/units';
import { useLang } from '../../i18n-context';
import { FIELD_CLASS, FormField, ICON_BUTTON, MODAL_PANEL, Modal, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../ui';
import { numberKeys } from '../../ui/formats';
import { baseUnitOf, productUnitName, qtyStep, takesDecimals, unitName } from '../../units';
import { nameOf, recipeUnitCost, unitCostText } from './figures';
import { useProductionWords } from './messages';
import type { RecipePayload } from './types';

interface RecipeFormModalProps {
  product: Product;
  recipe: Recipe | undefined;
  /** Every product the screen holds: the ingredients to choose from, with their costs. */
  products: Product[];
  units: Unit[];
  canViewCost: boolean;
  onSave: (productId: number, payload: RecipePayload, productName: string) => Promise<Recipe | null>;
  onClose: () => void;
}

interface LineDraft {
  key: number;
  componentId: number;
  qty: string;
  unitId: number;
}

let nextKey = 1;
const draftOf = (componentId = 0, qty = '', unitId = 0): LineDraft => ({ key: nextKey++, componentId, qty, unitId });

/** A typed quantity as a number above 0 with at most 3 decimals, or null. */
function quantityOf(text: string): number | null {
  const value = Number(text);
  return text.trim() !== '' && Number.isFinite(value) && value > 0 && hasAtMost3Decimals(value) ? value : null;
}

/**
 * A prepared product's recipe (owner, 2026-12-13, stage B): how many units it
 * makes and what it takes. Each ingredient is written in its base unit or one
 * of the same dimension (0.12 kg of meat kept in grams). The server checks
 * every line again and keeps it in the base unit.
 */
export function RecipeFormModal({ product, recipe, products, units, canViewCost, onSave, onClose }: RecipeFormModalProps) {
  const t = useProductionWords();
  const lang = useLang();
  const productName = nameOf(product, lang);
  const productUnit = baseUnitOf(product, units);
  const [yieldQty, setYieldQty] = useState(() => String(recipe?.yield_qty ?? 1));
  const [notes, setNotes] = useState(() => recipe?.notes ?? '');
  const [lines, setLines] = useState<LineDraft[]>(() => (recipe?.lines.length ? recipe.lines.map((l) => draftOf(l.component_id, String(l.unit_qty), l.unit_id)) : [draftOf()]));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);

  // An ingredient holds stock (a dish never does), is active, and is not the product itself.
  const choices = products.filter((p) => p.active === 1 && holdsStock(p) && p.id !== product.id);
  const productById = new Map(products.map((p) => [p.id, p]));
  const unitsFor = (componentId: number): Unit[] => {
    const component = productById.get(componentId);
    const base = component ? baseUnitOf(component, units) : undefined;
    return base ? actualUnitsFor(base, units) : [];
  };

  const update = (key: number, change: Partial<LineDraft>) => setLines((rows) => rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const choose = (key: number, componentId: number) => update(key, { componentId, unitId: productById.get(componentId)?.base_unit_id ?? 0 });

  const yieldValue = quantityOf(yieldQty);
  const yieldValid = yieldValue !== null && (!productUnit || quantityFits(yieldValue, productUnit));
  const filled = lines.filter((l) => l.componentId > 0);
  const linesValid = filled.length > 0 && filled.every((l) => quantityOf(l.qty) !== null);

  // Each line in its ingredient's base unit, for the estimated cost.
  const baseLines = filled.flatMap((l) => {
    const qty = quantityOf(l.qty);
    const component = productById.get(l.componentId);
    const base = component ? baseUnitOf(component, units) : undefined;
    const unit = units.find((u) => u.id === l.unitId) ?? base;
    const factor = unit && base ? fixedFactor(unit, base) : 1;
    return qty !== null && factor !== null ? [{ component_id: l.componentId, qty: toBaseQty(qty, factor) }] : [];
  });
  const estimate = canViewCost && yieldValid && linesValid ? recipeUnitCost(baseLines, yieldValue ?? 1, products) : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (busy || !yieldValid || !linesValid || yieldValue === null) return;
    const payload: RecipePayload = {
      yield_qty: roundQty(yieldValue),
      notes: notes.trim(),
      lines: filled.map((l) => ({ component_id: l.componentId, qty: Number(l.qty), ...(l.unitId > 0 ? { unit_id: l.unitId } : {}) })),
    };
    setBusy(true);
    try {
      if (await onSave(product.id, payload, productName)) onClose();
    } finally {
      setBusy(false);
    }
  };

  const problem = !tried ? null : !yieldValid ? t.yieldInvalid : filled.length === 0 ? t.noIngredients : !linesValid ? t.lineQtyInvalid : null;

  return (
    <Modal onClose={onClose}>
      <form onSubmit={submit} noValidate className={`${MODAL_PANEL} max-w-3xl`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-base font-bold flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            {t.recipeTitle(productName)}
          </h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">{t.recipeHint}</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label={`${t.yieldLabel} (${productUnitName(product, units, lang)})`} hint={t.yieldHint(productUnitName(product, units, lang))}>
            {(field) => (
              <input
                {...field}
                type="number"
                inputMode={takesDecimals(productUnit) ? 'decimal' : 'numeric'}
                min={qtyStep(productUnit)}
                step={qtyStep(productUnit)}
                onKeyDown={numberKeys({ decimal: takesDecimals(productUnit) })}
                value={yieldQty}
                onChange={(e) => setYieldQty(e.target.value)}
                className={`${FIELD_CLASS} font-mono`}
              />
            )}
          </FormField>
          <FormField label={t.recipeNotes}>
            {(field) => <input {...field} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} className={FIELD_CLASS} />}
          </FormField>
        </div>

        <div className="space-y-2">
          <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300">{t.ingredients}</h4>
          {lines.map((line, index) => {
            const lineUnits = unitsFor(line.componentId);
            // An ingredient chosen on another line is not offered again.
            const taken = new Set(lines.filter((l) => l.key !== line.key).map((l) => l.componentId));
            return (
              <div key={line.key} className="grid grid-cols-[1fr_7rem_7rem_auto] gap-2 items-center">
                <select
                  aria-label={`${t.ingredient} ${index + 1}`}
                  value={line.componentId}
                  onChange={(e) => choose(line.key, Number(e.target.value))}
                  className={FIELD_CLASS}
                >
                  <option value={0} disabled>
                    {t.chooseIngredient}
                  </option>
                  {choices
                    .filter((p) => !taken.has(p.id))
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {nameOf(p, lang)} ({p.sku})
                      </option>
                    ))}
                </select>
                <input
                  aria-label={`${t.qty} ${index + 1}`}
                  type="number"
                  inputMode="decimal"
                  min="0.001"
                  step="0.001"
                  onKeyDown={numberKeys()}
                  value={line.qty}
                  onChange={(e) => update(line.key, { qty: e.target.value })}
                  className={`${FIELD_CLASS} font-mono`}
                />
                <select
                  aria-label={`${t.unit} ${index + 1}`}
                  value={line.unitId}
                  disabled={lineUnits.length <= 1}
                  onChange={(e) => update(line.key, { unitId: Number(e.target.value) })}
                  className={FIELD_CLASS}
                >
                  {lineUnits.length === 0 && <option value={0}>—</option>}
                  {lineUnits.map((u) => (
                    <option key={u.id} value={u.id}>
                      {unitName(u, lang)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label={`${t.removeIngredient} ${index + 1}`}
                  disabled={lines.length === 1}
                  onClick={() => setLines((rows) => rows.filter((row) => row.key !== line.key))}
                  className={ICON_BUTTON}
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            );
          })}
          <button type="button" onClick={() => setLines((rows) => [...rows, draftOf()])} className={SECONDARY_BUTTON}>
            {t.addIngredient}
          </button>
        </div>

        {estimate !== null && (
          <p className="text-xs tabular-nums">
            {t.recipeCostEstimate}: <strong className="font-mono">{unitCostText(estimate, lang)}</strong>
          </p>
        )}
        {problem && (
          <p role="alert" className="text-xs text-red-700 dark:text-red-400">
            {problem}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="submit" disabled={busy} className={PRIMARY_BUTTON}>
            {t.saveRecipe}
          </button>
        </div>
      </form>
    </Modal>
  );
}
