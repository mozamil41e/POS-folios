import type { ComponentType, ReactNode } from 'react';
import { CreditCard, Package, PauseCircle, ShoppingBag, Split, Utensils, Wallet } from 'lucide-react';
import type { Language, OrderType, PaymentMethod } from '../../../shared/types';
import { formatMoney, translations } from '../../i18n';
import { ORDER_TYPE_LIST, ORDER_TYPE_WORDS } from '../../order-type';
import { posMessages } from './messages';
import { CHOICE_BASE, CHOICE_OFF, CHOICE_ON } from './till-look';

// An order type not chosen when a payment button was pressed.
const CHOICE_MISSING = 'bg-red-50 dark:bg-red-950/40 border-red-500 text-red-700 dark:text-red-300';

const PAY_BUTTON =
  'inline-flex items-center justify-center gap-1.5 min-h-14 px-2 rounded-xl text-white font-bold transition-colors whitespace-nowrap disabled:cursor-not-allowed';
const PAY_IDLE = 'bg-slate-300 dark:bg-slate-800 text-slate-500';

const ORDER_TYPE_ICONS: Record<OrderType, ComponentType<{ className?: string }>> = {
  dine_in: Utensils,
  takeaway: Package,
};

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
  /** Dine-in or takeaway: required, nothing chosen at first (owner, 2026-12-15). */
  orderType: OrderType | null;
  onOrderType: (type: OrderType) => void;
  /** A payment button was pressed before the type was chosen: shown in red. */
  orderTypeMissing: boolean;
  /** The payment button whose sale is being sent. */
  payingWith: PaymentMethod | null;
  /** Each payment button completes the sale with its own method. */
  onPay: (method: PaymentMethod) => Promise<void>;
  /** The middle: held carts, invoice type, lines, discount and payment. */
  children: ReactNode;
  /** Above the header: the drawer's shift bar (owner, 2026-12-16). */
  top?: ReactNode;
  /** Why paying is not possible now (no open shift): the buttons are off and this is said above them. */
  payBlockedReason?: string;
}

/**
 * The cart side of the till, in three parts: the header on top, the order
 * type, the total and the payment buttons pinned at the bottom, and between
 * them the lines (which take the free space), invoice type, discount and the
 * cash given, which scroll together when the screen is short. The payment
 * buttons are therefore always in view.
 *
 * There is no payment method chosen in advance (owner, 2026-12-15: in a rush a
 * card sale went through as cash, the old default): "دفع نقدي", "دفع شبكة"
 * and "مقسّم" each complete the sale, and dine-in or takeaway must be chosen
 * first.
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
  orderType,
  onOrderType,
  orderTypeMissing,
  payingWith,
  onPay,
  children,
  top,
  payBlockedReason,
}: CartPanelProps) {
  const t = translations[lang];
  const words = posMessages[lang];

  const payButton = (
    method: PaymentMethod,
    label: string,
    Icon: ComponentType<{ className?: string }>,
    look: string,
  ) => (
    <button
      type="button"
      disabled={!hasLines || submitting || Boolean(payBlockedReason)}
      onClick={() => void onPay(method)}
      className={`${PAY_BUTTON} ${!hasLines || payBlockedReason ? PAY_IDLE : look} ${submitting && payingWith !== method ? 'opacity-50' : ''}`}
    >
      <Icon className="w-5 h-5 shrink-0" />
      {submitting && payingWith === method ? t.processing : label}
    </button>
  );

  return (
    <div className="w-full lg:w-100 xl:w-110 shrink-0 flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl lg:min-h-0 lg:overflow-hidden">
      {top}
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

      {/* Footer: the order type, the total and the payment buttons, always in view. */}
      <div className="shrink-0 px-4 pt-3 pb-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div role="group" aria-labelledby="pos-order-type" className="space-y-1.5">
          <span id="pos-order-type" className="sr-only">{words.orderType}</span>
          <div className="grid grid-cols-2 gap-2">
            {ORDER_TYPE_LIST.map((type) => {
              const Icon = ORDER_TYPE_ICONS[type];
              const look = orderType === type ? CHOICE_ON : orderTypeMissing ? CHOICE_MISSING : CHOICE_OFF;
              return (
                <button
                  key={type}
                  type="button"
                  aria-pressed={orderType === type}
                  disabled={submitting}
                  onClick={() => onOrderType(type)}
                  className={`${CHOICE_BASE} gap-2 min-h-12 px-3 text-base ${look}`}
                >
                  <Icon className="w-5 h-5" />
                  {ORDER_TYPE_WORDS[type][lang]}
                </button>
              );
            })}
          </div>
          {orderTypeMissing && (
            <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">
              {words.chooseOrderType}
            </p>
          )}
        </div>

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

        {payBlockedReason && (
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">{payBlockedReason}</p>
        )}
        <div role="group" aria-label={words.payButtons} className="grid grid-cols-5 gap-2">
          <div className="col-span-2 grid">
            {payButton('cash', words.payCash, Wallet, 'text-lg bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800')}
          </div>
          <div className="col-span-2 grid">
            {payButton('card', words.payCard, CreditCard, 'text-lg bg-sky-700 hover:bg-sky-800 active:bg-sky-900')}
          </div>
          <div className="grid">
            {payButton('split', words.paySplit, Split, 'flex-col gap-0.5 text-sm bg-slate-700 hover:bg-slate-800 active:bg-slate-900 dark:bg-slate-600')}
          </div>
        </div>
      </div>
    </div>
  );
}
