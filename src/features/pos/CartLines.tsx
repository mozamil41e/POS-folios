import { Minus, Plus, ShoppingBag } from 'lucide-react';
import type { Language } from '../../../shared/types';
import { roundMoney } from '../../../shared/money';
import { posMessages } from './messages';
import type { CartLine } from './useCart';

interface CartLinesProps {
  lang: Language;
  cart: CartLine[];
  /** One more (+1) or one less (-1); the line goes at zero. */
  onQty: (productId: number, delta: number) => void;
}

/** The cart's lines with their − and + buttons, or the empty cart's hint. */
export function CartLines({ lang, cart, onQty }: CartLinesProps) {
  const words = posMessages[lang];
  const isAr = lang === 'ar';

  return (
    // Cart Line Items
    <div className="flex-1 min-h-32 max-h-80 lg:max-h-none overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800">
      {cart.length === 0 ? (
        // Small enough for the lines area's minimum height even with the
        // large font setting, so the empty cart shows no scrollbar.
        <div className="min-h-full flex flex-col items-center justify-center gap-1.5 py-3 text-center">
          <ShoppingBag className="w-8 h-8 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <div className="text-base font-semibold text-slate-600 dark:text-slate-300">
            {words.emptyCartTitle}
          </div>
          <p className="text-sm text-slate-400 px-4">{words.emptyCartHint}</p>
        </div>
      ) : (
        cart.map((line) => {
          const lineTotalInclVat = roundMoney(line.product.sell_price * line.qty);
          return (
            <div
              key={line.product.id}
              className="py-3 flex items-center justify-between gap-2"
            >
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {isAr ? line.product.name_ar : line.product.name_en}
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  {line.product.sell_price.toFixed(2)} × {line.qty}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onQty(line.product.id, -1)}
                  className="w-11 h-11 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 dark:active:bg-slate-700"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-8 text-center text-base font-mono font-bold tabular-nums">
                  {line.qty}
                </span>
                <button
                  type="button"
                  onClick={() => onQty(line.product.id, 1)}
                  className="w-11 h-11 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 dark:active:bg-slate-700"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <div className="text-sm font-mono font-bold text-slate-900 dark:text-white w-20 text-end tabular-nums">
                {lineTotalInclVat.toFixed(2)}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
