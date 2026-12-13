import { useState, type FormEvent } from 'react';
import { AlertTriangle, Factory, X } from 'lucide-react';
import type { Product, ProductionBatch, Recipe, Unit } from '../../../shared/types';
import { quantityFits } from '../../../shared/units';
import { formatMoney } from '../../i18n';
import { useLang } from '../../i18n-context';
import { FIELD_CLASS, FormField, MODAL_PANEL, Modal, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../ui';
import { numberKeys } from '../../ui/formats';
import { baseUnitOf, productUnitName, qtyStep, takesDecimals } from '../../units';
import { nameOf, previewBatch, qtyText, unitCostText } from './figures';
import { useProductionWords } from './messages';
import type { BatchPayload } from './types';

interface BatchFormModalProps {
  /** The active prepared products. */
  products: Product[];
  /** Every product the screen holds: the ingredients' stock and costs. */
  allProducts: Product[];
  units: Unit[];
  recipes: Recipe[];
  canViewCost: boolean;
  onCreate: (payload: BatchPayload) => Promise<ProductionBatch | null>;
  onClose: () => void;
}

/**
 * A new batch (owner, 2026-12-13, stage B): the product and how many, then
 * what it will take of each ingredient beside what is in stock, and what it
 * will cost (for whoever sees costs). A short ingredient or part of a piece
 * is shown before sending; the server checks again on the stock it locks.
 */
export function BatchFormModal({ products, allProducts, units, recipes, canViewCost, onCreate, onClose }: BatchFormModalProps) {
  const t = useProductionWords();
  const lang = useLang();
  const [productId, setProductId] = useState(() => products.find((p) => recipes.some((r) => r.product_id === p.id))?.id ?? 0);
  const [qty, setQty] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const product = products.find((p) => p.id === productId);
  const recipe = recipes.find((r) => r.product_id === productId && r.lines.length > 0);
  const unit = product ? baseUnitOf(product, units) : undefined;
  const value = Number(qty);
  const qtyValid = qty.trim() !== '' && value > 0 && (!unit || quantityFits(value, unit));
  const preview = recipe && qtyValid ? previewBatch(recipe, value, allProducts, units, lang, canViewCost) : null;
  const blocked = !preview || preview.short || preview.part;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !product || blocked) return;
    setBusy(true);
    try {
      if (await onCreate({ product_id: product.id, qty: value, notes: notes.trim() })) onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <form onSubmit={submit} className={`${MODAL_PANEL} max-w-2xl`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-base font-bold flex items-center gap-2">
            <Factory className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            {t.batchTitle}
          </h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        {products.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">{t.noPrepared}</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label={t.product}>
              {(field) => (
                <select {...field} value={productId} onChange={(e) => setProductId(Number(e.target.value))} className={FIELD_CLASS}>
                  <option value={0} disabled>
                    {t.chooseProduct}
                  </option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {nameOf(p, lang)} ({p.sku})
                    </option>
                  ))}
                </select>
              )}
            </FormField>
            <FormField label={product ? `${t.qtyMade} (${productUnitName(product, units, lang)})` : t.qtyMade}>
              {(field) => (
                <input
                  {...field}
                  required
                  type="number"
                  inputMode={takesDecimals(unit) ? 'decimal' : 'numeric'}
                  min={qtyStep(unit)}
                  step={qtyStep(unit)}
                  onKeyDown={numberKeys({ decimal: takesDecimals(unit) })}
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className={`${FIELD_CLASS} font-mono`}
                />
              )}
            </FormField>
            <div className="sm:col-span-2">
              <FormField label={t.notes}>
                {(field) => <input {...field} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} className={FIELD_CLASS} />}
              </FormField>
            </div>
          </div>
        )}

        {product && !recipe && <p className="text-xs text-amber-700 dark:text-amber-400">{t.noRecipe}</p>}

        {preview && (
          <div className="space-y-2">
            <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300">{t.needsTitle}</h4>
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2 px-3 text-start">{t.colIngredient}</th>
                    <th className="py-2 px-3 text-center">{t.colNeeded}</th>
                    <th className="py-2 px-3 text-center">{t.colAvailable}</th>
                    {canViewCost && <th className="py-2 px-3 text-end">{t.colCost}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {preview.rows.map((row) => (
                    <tr
                      key={row.componentId}
                      className={row.short ? 'bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300' : row.part ? 'bg-amber-50 dark:bg-amber-950/30' : ''}
                    >
                      <td className="py-2 px-3 font-medium">{row.name}</td>
                      <td className="py-2 px-3 text-center font-mono tabular-nums">
                        {qtyText(row.needed)} <span className="font-sans">{row.unit}</span>
                      </td>
                      <td className="py-2 px-3 text-center font-mono tabular-nums">
                        {qtyText(row.available)} <span className="font-sans">{row.unit}</span>
                      </td>
                      {canViewCost && <td className="py-2 px-3 text-end font-mono tabular-nums">{formatMoney(row.lineCost ?? 0, lang)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {canViewCost && (
              <div className="flex flex-wrap justify-between gap-3 text-xs tabular-nums">
                <span>
                  {t.estimatedTotal} <strong className="font-mono">{formatMoney(preview.total ?? 0, lang)}</strong>
                </span>
                <span>
                  {t.estimatedUnit} <strong className="font-mono">{unitCostText(preview.unitCost ?? 0, lang)}</strong>
                </span>
              </div>
            )}
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.estimateNote}</p>
            {[preview.short && t.shortNote, preview.part && t.partNote, preview.zeroCost && t.zeroCostNote]
              .filter((note): note is string => Boolean(note))
              .map((note) => (
                <p key={note} role="alert" className="flex items-start gap-1.5 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {note}
                </p>
              ))}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="submit" disabled={busy || blocked} className={PRIMARY_BUTTON}>
            {t.confirmBatch}
          </button>
        </div>
      </form>
    </Modal>
  );
}
