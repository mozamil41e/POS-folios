import { Trash2 } from 'lucide-react';
import type { Product, Unit } from '../../../shared/types';
import { actualUnitsFor, baseUnitCost } from '../../../shared/units';
import { purchaseLineAmounts } from '../../../shared/money';
import { reasonText } from '../../api-errors';
import { useLang, useT } from '../../i18n-context';
import { qtyStep, takesDecimals, unitName } from '../../units';
import { usePurchasesWords } from './messages';
import { isWeighed, lineReceived, lineUnits, unitOfLine } from './line-units';
import type { DraftLine } from './types';
import { numberKeys } from '../../ui/formats';

const CELL_INPUT = 'h-10 font-mono px-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 tabular-nums';

interface PurchaseLinesProps {
  lines: DraftLine[];
  /** The products and the units (owner, 2026-12-13): each line's units come from its product. */
  products?: Product[];
  units?: Unit[];
  /** The unit prices include VAT (owner, 2026-12-12); false: before VAT. */
  pricesIncludeVat: boolean;
  onChange: (productId: number, change: Partial<DraftLine>) => void;
  /** Another unit chosen for the line: its price is offered again. */
  onUnit?: (productId: number, unitId: number) => void;
  onRemove: (productId: number) => void;
}

const NONE: never[] = [];

/**
 * The received lines: quantity in the unit bought (with the actual weight for
 * a unit received by weight), unit price (with or without VAT), VAT rate, the
 * line's total, and what enters stock in the base unit at what cost.
 */
export function PurchaseLines({ lines, products = NONE, units = NONE, pricesIncludeVat, onChange, onUnit, onRemove }: PurchaseLinesProps) {
  const t = usePurchasesWords();
  const common = useT();
  const lang = useLang();
  const isAr = lang === 'ar';

  return (
    <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
      <table className="w-full text-xs text-start">
        <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
          <tr>
            <th className="py-2.5 px-3 text-start">{common.productCol}</th>
            <th className="py-2.5 px-3 text-center">{t.colQty}</th>
            <th className="py-2.5 px-3 text-end">{pricesIncludeVat ? t.colUnitPrice : t.colUnitCost}</th>
            <th className="py-2.5 px-3 text-center">{t.colVatRate}</th>
            <th className="py-2.5 px-3 text-end">{t.colLineTotal}</th>
            <th className="py-2.5 px-3" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {lines.length === 0 ? (
            <tr>
              <td colSpan={6} className="py-8 text-center text-slate-400">
                {t.noLines}
              </td>
            </tr>
          ) : (
            lines.map((line) => {
              const name = isAr ? line.name_ar : line.name_en;
              const lu = lineUnits(
                products.find((p) => p.id === line.product_id),
                units
              );
              const unit = unitOfLine(line, lu);
              const weighed = isWeighed(line, lu);
              const decimals = takesDecimals(unit);
              const amounts = purchaseLineAmounts(line.unit_cost, line.qty, line.tax_rate, pricesIncludeVat);
              const received = lineReceived(line, lu, units);
              const baseName = lu.base ? unitName(lu.base, lang) : '';
              return (
                <tr key={line.product_id}>
                  <td className="py-2.5 px-3">
                    <span className="block font-medium">{name}</span>
                    {received && line.qty > 0 && (
                      <span className={`block mt-0.5 text-[11px] ${received.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
                        {received.ok
                          ? `${t.entersStock(String(received.value.baseQty), baseName)} · ${t.costPerBase(
                              baseName,
                              String(baseUnitCost(line.unit_cost, line.qty, received.value.baseQty, amounts.subtotal, pricesIncludeVat))
                            )}`
                          : reasonText(received.problem.reason, lang)}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
                      <input
                        type="number"
                        inputMode={decimals ? 'decimal' : 'numeric'}
                        min={decimals ? '0' : '1'}
                        step={qtyStep(unit)}
                        onKeyDown={numberKeys({ decimal: decimals })}
                        aria-label={t.lineQty(name)}
                        required
                        value={line.qty > 0 ? line.qty : ''}
                        onChange={(e) => onChange(line.product_id, { qty: decimals ? Math.max(0, Number(e.target.value)) : Math.max(1, Number(e.target.value)) })}
                        className={`${CELL_INPUT} w-20 text-center`}
                      />
                      {lu.choices.length > 1 ? (
                        <select
                          aria-label={t.lineUnit(name)}
                          value={unit?.id ?? ''}
                          onChange={(e) => onUnit?.(line.product_id, Number(e.target.value))}
                          className={`${CELL_INPUT} font-sans`}
                        >
                          {lu.choices.map((u) => (
                            <option key={u.id} value={u.id}>
                              {unitName(u, lang)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        unit && <span className="text-slate-500">{unitName(unit, lang)}</span>
                      )}
                    </div>
                    {weighed && lu.base && (
                      <div className="mt-1.5 inline-flex items-center justify-center gap-1.5">
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.001"
                          onKeyDown={numberKeys()}
                          aria-label={t.lineActual(name)}
                          placeholder={t.actualWeight}
                          value={line.actual_qty}
                          onChange={(e) => onChange(line.product_id, { actual_qty: e.target.value })}
                          className={`${CELL_INPUT} w-24 text-center`}
                        />
                        <select
                          aria-label={t.lineActualUnit(name)}
                          value={line.actual_unit_id ?? lu.base.id}
                          onChange={(e) => onChange(line.product_id, { actual_unit_id: Number(e.target.value) })}
                          className={`${CELL_INPUT} font-sans`}
                        >
                          {actualUnitsFor(lu.base, units).map((u) => (
                            <option key={u.id} value={u.id}>
                              {unitName(u, lang)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-end">
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      onKeyDown={numberKeys()}
                      aria-label={t.lineCost(name)}
                      // The 0 a line starts with is selected on a tap, so the price typed replaces it.
                      onFocus={(e) => e.currentTarget.select()}
                      value={line.unit_cost}
                      onChange={(e) => onChange(line.product_id, { unit_cost: Math.max(0, Number(e.target.value)) })}
                      className={`${CELL_INPUT} w-24 text-end`}
                    />
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <select
                      aria-label={t.lineVat(name)}
                      value={line.tax_rate}
                      onChange={(e) => onChange(line.product_id, { tax_rate: Number(e.target.value) })}
                      className={CELL_INPUT}
                    >
                      <option value={15}>15%</option>
                      <option value={0}>0%</option>
                    </select>
                  </td>
                  <td className="py-2.5 px-3 text-end font-mono font-bold tabular-nums">{amounts.total.toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-end">
                    <button
                      type="button"
                      onClick={() => onRemove(line.product_id)}
                      aria-label={t.removeLine(name)}
                      className="inline-flex items-center justify-center min-w-9 min-h-9 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
