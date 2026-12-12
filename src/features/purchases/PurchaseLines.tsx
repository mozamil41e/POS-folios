import { Trash2 } from 'lucide-react';
import { purchaseLineAmounts } from '../../../shared/money';
import { useLang, useT } from '../../i18n-context';
import { usePurchasesWords } from './messages';
import type { DraftLine } from './types';
import { numberKeys } from '../../ui/formats';

const CELL_INPUT = 'h-10 font-mono px-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 tabular-nums';

interface PurchaseLinesProps {
  lines: DraftLine[];
  /** The unit prices include VAT (owner, 2026-12-06); false: before VAT. */
  pricesIncludeVat: boolean;
  onChange: (productId: number, field: 'qty' | 'unit_cost' | 'tax_rate', value: number) => void;
  onRemove: (productId: number) => void;
}

/** The received lines: quantity, unit price (with or without VAT), VAT rate, and the line's total. */
export function PurchaseLines({ lines, pricesIncludeVat, onChange, onRemove }: PurchaseLinesProps) {
  const t = usePurchasesWords();
  const common = useT();
  const isAr = useLang() === 'ar';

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
              return (
                <tr key={line.product_id}>
                  <td className="py-2.5 px-3 font-medium">{name}</td>
                  <td className="py-2.5 px-3 text-center">
                    <input
                      type="number"
                      inputMode="numeric"
                      min="1"
                      onKeyDown={numberKeys({ decimal: false })}
                      aria-label={t.lineQty(name)}
                      value={line.qty}
                      onChange={(e) => onChange(line.product_id, 'qty', Math.max(1, Number(e.target.value)))}
                      className={`${CELL_INPUT} w-20 text-center`}
                    />
                  </td>
                  <td className="py-2.5 px-3 text-end">
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      onKeyDown={numberKeys()}
                      aria-label={t.lineCost(name)}
                      value={line.unit_cost}
                      onChange={(e) => onChange(line.product_id, 'unit_cost', Math.max(0, Number(e.target.value)))}
                      className={`${CELL_INPUT} w-24 text-end`}
                    />
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <select
                      aria-label={t.lineVat(name)}
                      value={line.tax_rate}
                      onChange={(e) => onChange(line.product_id, 'tax_rate', Number(e.target.value))}
                      className={CELL_INPUT}
                    >
                      <option value={15}>15%</option>
                      <option value={0}>0%</option>
                    </select>
                  </td>
                  <td className="py-2.5 px-3 text-end font-mono font-bold tabular-nums">{purchaseLineAmounts(line.unit_cost, line.qty, line.tax_rate, pricesIncludeVat).total.toFixed(2)}</td>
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
