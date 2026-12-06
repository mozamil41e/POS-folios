import { Trash2 } from 'lucide-react';
import { saleLineAmounts } from '../../../shared/money';
import { useLang, useT } from '../../i18n-context';
import { useSalesWords } from './messages';
import type { DraftSaleLine } from './types';
import { numberKeys } from '../../ui/formats';

interface SaleLinesProps {
  lines: DraftSaleLine[];
  onQty: (productId: number, qty: number) => void;
  onRemove: (productId: number) => void;
}

/** The sale's lines: quantity (at most the stock), the VAT-inclusive price, the VAT inside, the total. */
export function SaleLines({ lines, onQty, onRemove }: SaleLinesProps) {
  const t = useSalesWords();
  const common = useT();
  const isAr = useLang() === 'ar';

  return (
    <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
      <table className="w-full text-xs text-start">
        <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
          <tr>
            <th className="py-2.5 px-3 text-start">{common.productCol}</th>
            <th className="py-2.5 px-3 text-center">{t.colQty}</th>
            <th className="py-2.5 px-3 text-end">{t.colUnitPrice}</th>
            <th className="py-2.5 px-3 text-end">{t.colLineVat}</th>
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
              const amounts = saleLineAmounts(line.sell_price, line.qty, line.tax_rate);
              return (
                <tr key={line.product_id}>
                  <td className="py-2.5 px-3 font-medium">{name}</td>
                  <td className="py-2.5 px-3 text-center">
                    <input
                      type="number"
                      inputMode="numeric"
                      min="1"
                      onKeyDown={numberKeys({ decimal: false })}
                      max={line.max_stock}
                      aria-label={t.lineQty(name)}
                      value={line.qty}
                      onChange={(e) => onQty(line.product_id, Math.min(line.max_stock, Math.max(1, Math.floor(Number(e.target.value) || 1))))}
                      className="w-20 h-10 text-center font-mono px-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 tabular-nums"
                    />
                  </td>
                  <td className="py-2.5 px-3 text-end font-mono tabular-nums">{line.sell_price.toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-end font-mono tabular-nums text-slate-500">{amounts.vat.toFixed(2)}</td>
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
