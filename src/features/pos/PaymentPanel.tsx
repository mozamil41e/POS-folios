import type { Language } from '../../../shared/types';
import { formatMoney, translations } from '../../i18n';
import { numberKeys } from '../../ui/formats';
import { posMessages } from './messages';

interface PaymentPanelProps {
  lang: Language;
  /** The discount field shows only with pos.discount. */
  canDiscount: boolean;
  discountInput: string;
  onDiscount: (value: string) => void;
  cashTendered: string;
  onCashTendered: (value: string) => void;
  grandTotal: number;
  changeDue: number;
}

/**
 * The discount and the cash given: what was paid and the change for a cash
 * sale, or the cash part of a split one. The payment method itself is the
 * button that completes the sale (CartPanel; owner, 2026-12-15).
 */
export function PaymentPanel({
  lang,
  canDiscount,
  discountInput,
  onDiscount,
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

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="pos-cash-paid" className="text-sm text-slate-600 dark:text-slate-400">
            {words.cashPaid}
          </label>
          <input
            id="pos-cash-paid"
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
        <p className="text-xs text-slate-400 dark:text-slate-500">{words.cashPaidHint}</p>
      </div>

      {changeDue > 0 && (
        <div className="flex justify-between text-sm font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
          <span>{words.changeDue}</span>
          <span className="font-mono">{formatMoney(changeDue, lang)}</span>
        </div>
      )}
    </div>
  );
}
