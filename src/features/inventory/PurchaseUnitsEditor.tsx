import { Trash2 } from 'lucide-react';
import type { ProductUnit, Unit } from '../../../shared/types';
import { fixedFactor } from '../../../shared/units';
import { useLang } from '../../i18n-context';
import { ICON_BUTTON, numberKeys } from '../../ui';
import { unitName } from '../../units';
import { useInventoryWords } from './messages';
import type { PurchaseUnitPayload } from './types';

/** A purchase unit as typed in the product form. */
export interface PurchaseUnitRow {
  unit_id: string;
  factor: string;
  weighed: boolean;
  is_default: boolean;
}

export const rowsOf = (stored: readonly ProductUnit[] | undefined): PurchaseUnitRow[] =>
  (stored ?? []).map((u) => ({ unit_id: String(u.unit_id), factor: u.factor === null ? '' : String(u.factor), weighed: u.weighed === 1, is_default: u.is_default === 1 }));

/**
 * What the form sends: rows without a unit are left out; a unit that converts
 * by itself sends no factor (the server works it out), a weighed one none either.
 */
export function payloadOfRows(rows: readonly PurchaseUnitRow[], units: readonly Unit[], base: Unit | undefined): PurchaseUnitPayload[] {
  return rows
    .filter((r) => Number(r.unit_id) > 0)
    .map((r) => {
      const unit = units.find((u) => u.id === Number(r.unit_id));
      const fixed = unit && base ? fixedFactor(unit, base) : null;
      const weighed = fixed === null && r.weighed;
      return { unit_id: Number(r.unit_id), factor: fixed !== null || weighed ? null : Number(r.factor) || null, weighed, is_default: r.is_default };
    });
}

interface PurchaseUnitsEditorProps {
  rows: PurchaseUnitRow[];
  units: Unit[];
  /** The product's base unit; without it no row can be checked. */
  base: Unit | undefined;
  onChange: (rows: PurchaseUnitRow[]) => void;
}

const CELL = 'h-10 px-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs';

/**
 * The units a product is bought in (owner, 2026-12-13): each with how many
 * base units it holds, or its actual weight entered on receipt; a unit of the
 * base unit's own kind (kg for grams) converts by itself.
 */
export function PurchaseUnitsEditor({ rows, units, base, onChange }: PurchaseUnitsEditorProps) {
  const t = useInventoryWords();
  const lang = useLang();
  const baseName = base ? unitName(base, lang) : '';
  const update = (index: number, change: Partial<PurchaseUnitRow>) =>
    onChange(
      rows.map((r, i) => {
        if (i === index) return { ...r, ...change };
        // One default at most.
        return change.is_default ? { ...r, is_default: false } : r;
      })
    );

  return (
    <fieldset className="space-y-2">
      <legend className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">{t.purchaseUnits}</legend>
      <p className="text-xs text-slate-500 dark:text-slate-400">{t.purchaseUnitsHint}</p>
      {rows.map((row, index) => {
        const n = index + 1;
        const unit = units.find((u) => u.id === Number(row.unit_id));
        const fixed = unit && base ? fixedFactor(unit, base) : null;
        const taken = new Set(rows.filter((_, i) => i !== index).map((r) => Number(r.unit_id)));
        return (
          <div key={index} className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <select aria-label={t.purchaseUnitLabel(n)} value={row.unit_id} onChange={(e) => update(index, { unit_id: e.target.value })} className={`${CELL} min-w-28`}>
              <option value="">{t.chooseUnit}</option>
              {units
                .filter((u) => u.id !== base?.id && (!taken.has(u.id) || u.id === Number(row.unit_id)))
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {unitName(u, lang)}
                  </option>
                ))}
            </select>
            {unit && fixed !== null ? (
              <span className="text-xs font-mono text-slate-600 dark:text-slate-300">{t.holdsFixed(String(fixed), baseName)}</span>
            ) : (
              unit && (
                <>
                  {!row.weighed && (
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      onKeyDown={numberKeys()}
                      aria-label={t.holdsLabel(n, baseName)}
                      placeholder={baseName}
                      value={row.factor}
                      onChange={(e) => update(index, { factor: e.target.value })}
                      className={`${CELL} w-24 font-mono`}
                    />
                  )}
                  <label className="inline-flex items-center gap-1.5 text-xs min-h-10 cursor-pointer">
                    <input type="checkbox" checked={row.weighed} onChange={(e) => update(index, { weighed: e.target.checked })} className="w-4 h-4 accent-emerald-600" />
                    {t.weighedOnReceipt}
                  </label>
                </>
              )
            )}
            <label className="inline-flex items-center gap-1.5 text-xs min-h-10 cursor-pointer ms-auto">
              <input type="checkbox" checked={row.is_default} onChange={(e) => update(index, { is_default: e.target.checked })} className="w-4 h-4 accent-emerald-600" />
              {t.defaultPurchaseUnit}
            </label>
            <button
              type="button"
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
              aria-label={t.removePurchaseUnit(n)}
              className={`${ICON_BUTTON} border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600`}
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => onChange([...rows, { unit_id: '', factor: '', weighed: false, is_default: rows.length === 0 }])}
        className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline min-h-10"
      >
        {t.addPurchaseUnit}
      </button>
    </fieldset>
  );
}
