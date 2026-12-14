import { CreditCard, Split, Wallet } from 'lucide-react';
import type { Language, PaymentMethod } from '../../../shared/types';
import { formatMoney, translations } from '../../i18n';
import { numberKeys } from '../../ui/formats';
import { posMessages } from './messages';
import { CHOICE_BASE, CHOICE_OFF, CHOICE_ON } from './till-look';

interface PaymentPanelProps {
  lang: Language;
  /** The discount field shows only with pos.discount. */
  canDiscount: boolean;
  discountInput: string;
  onDiscount: (value: string) => void;
  paymentMethod: PaymentMethod;
  onPaymentMethod: (method: PaymentMethod) => void;
  cashTendered: string;
  onCashTendered: (value: string) => void;
  grandTotal: number;
  changeDue: number;
}

/** The discount, the payment method (cash, card or split) and, for cash, what was paid and the change. */
export function PaymentPanel({
  lang,
  canDiscount,
  discountInput,
  onDiscount,
  paymentMethod,
  onPaymentMethod,
  cashTendered,
  onCashTendered,
  grandTotal,
  changeDue,
}: PaymentPanelProps) {
  const t = translations[lang];
  const words = posMessages[lang];

  return (
    // Discount & Payment Method
    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
      {canDiscount && (
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="pos-discount" className="text-sm text-slate-600 dark:text-slate-400">
            {t.discount}
          </label>
          <input
            id="pos-discount"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.5"
            onKeyDown={numberKeys()}
            value={discountInput}
            onChange={(e) => onDiscount(e.target.value)}
            className="w-28 h-11 text-end text-base font-mono px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 tabular-nums"
          />
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => onPaymentMethod('cash')}
          className={`${CHOICE_BASE} flex-col gap-1 min-h-14 px-2 ${paymentMethod === 'cash' ? CHOICE_ON : CHOICE_OFF}`}
        >
          <Wallet className="w-5 h-5" />
          {t.cash}
        </button>
        <button
          type="button"
          onClick={() => onPaymentMethod('card')}
          className={`${CHOICE_BASE} flex-col gap-1 min-h-14 px-2 ${paymentMethod === 'card' ? CHOICE_ON : CHOICE_OFF}`}
        >
          <CreditCard className="w-5 h-5" />
          {t.card}
        </button>
        <button
          type="button"
          onClick={() => onPaymentMethod('split')}
          className={`${CHOICE_BASE} flex-col gap-1 min-h-14 px-2 ${paymentMethod === 'split' ? CHOICE_ON : CHOICE_OFF}`}
        >
          <Split className="w-5 h-5" />
          {t.split}
        </button>
      </div>

      {(paymentMethod === 'cash' || paymentMethod === 'split') && (
        <div className="flex items-center justify-between gap-3">
          <label className="text-sm text-slate-600 dark:text-slate-400">
            {words.cashPaid}
          </label>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="1"
            onKeyDown={numberKeys()}
            placeholder={grandTotal.toFixed(2)}
            value={cashTendered}
            onChange={(e) => onCashTendered(e.target.value)}
            className="w-32 h-11 text-end text-base font-mono px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 tabular-nums"
          />
        </div>
      )}

      {changeDue > 0 && (
        <div className="flex justify-between text-sm font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
          <span>{words.changeDue}</span>
          <span className="font-mono">{formatMoney(changeDue, lang)}</span>
        </div>
      )}
    </div>
  );
}
