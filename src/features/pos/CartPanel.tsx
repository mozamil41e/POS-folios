import type { ReactNode } from 'react';
import { PauseCircle, ShoppingBag } from 'lucide-react';
import type { Language } from '../../../shared/types';
import { formatMoney, translations } from '../../i18n';
import { posMessages } from './messages';

interface CartPanelProps {
  lang: Language;
  /** How many items are in the cart (the badge beside the title). */
  itemCount: number;
  hasLines: boolean;
  /** The held carts button shows when there are some and the user may hold. */
  heldCount: number;
  canHold: boolean;
  onToggleHeld: () => void;
  onHold: () => Promise<void>;
  onClear: () => void;
  holding: boolean;
  submitting: boolean;
  totals: { subtotal: number; vat: number; grandTotal: number };
  onCheckout: () => Promise<void>;
  /** The middle: held carts, invoice type, lines, discount and payment. */
  children: ReactNode;
}

/**
 * The cart side of the till, in three parts: the header on top, the total and
 * the checkout button pinned at the bottom, and between them the lines (which
 * take the free space), invoice type, discount and payment, which scroll
 * together when the screen is short. The checkout button is therefore always
 * in view.
 */
export function CartPanel({
  lang,
  itemCount,
  hasLines,
  heldCount,
  canHold,
  onToggleHeld,
  onHold,
  onClear,
  holding,
  submitting,
  totals,
  onCheckout,
  children,
}: CartPanelProps) {
  const t = translations[lang];
  const words = posMessages[lang];

  return (
    <div className="w-full lg:w-100 xl:w-110 shrink-0 flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl lg:min-h-0 lg:overflow-hidden">
      {/* Cart Header */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {words.currentOrder}
          </h2>
          <span className="min-w-7 h-7 px-2 inline-flex items-center justify-center rounded-full bg-emerald-600 text-white text-sm font-bold tabular-nums">
            {itemCount}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {canHold && heldCount > 0 && (
            <button
              type="button"
              onClick={onToggleHeld}
              className="min-h-10 px-3 rounded-lg text-sm font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 active:bg-amber-100 whitespace-nowrap shrink-0"
            >
              {words.heldOrders} ({heldCount})
            </button>
          )}
          {hasLines && (
            <>
              {canHold && (
                <button
                  type="button"
                  disabled={holding || submitting}
                  onClick={() => void onHold()}
                  className="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-lg text-sm font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 active:bg-slate-200 dark:active:bg-slate-700 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <PauseCircle className="w-4 h-4" />
                  {t.holdCart}
                </button>
              )}
              <button
                type="button"
                onClick={onClear}
                className="min-h-10 px-3 rounded-lg text-sm font-semibold bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 active:bg-red-100 whitespace-nowrap shrink-0"
              >
                {words.clearCart}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Middle: scrolls when the screen is too short for all of it. */}
      <div className="flex-1 flex flex-col gap-3 px-4 py-3 lg:min-h-0 lg:overflow-y-auto overscroll-contain">
        {children}
      </div>

      {/* Footer: the total and the checkout button, always in view. */}
      <div className="shrink-0 px-4 pt-3 pb-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        {/* Totals Summary */}
        <div className="space-y-1.5 text-sm tabular-nums">
          <div className="flex justify-between text-slate-500 dark:text-slate-400">
            <span>{t.subtotal}</span>
            <span className="font-mono">{formatMoney(totals.subtotal, lang)}</span>
          </div>
          <div className="flex justify-between text-slate-500 dark:text-slate-400">
            <span>{words.vatAmount}</span>
            <span className="font-mono">{formatMoney(totals.vat, lang)}</span>
          </div>
          <div className="flex items-baseline justify-between text-lg font-bold text-slate-900 dark:text-white pt-2 border-t border-slate-100 dark:border-slate-800">
            <span>{t.grandTotal}</span>
            <span className="text-3xl font-mono text-emerald-700 dark:text-emerald-400">
              {formatMoney(totals.grandTotal, lang)}
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={!hasLines || submitting}
          onClick={onCheckout}
          className="w-full shrink-0 min-h-14 py-4 px-4 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white text-lg font-bold rounded-xl transition-colors whitespace-nowrap"
        >
          {submitting
            ? t.processing
            : words.checkoutBtnDirect}
        </button>
      </div>
    </div>
  );
}
