import { useState, type FormEvent } from 'react';
import { WalletCards, X } from 'lucide-react';
import type { Purchase, PurchaseItem } from '../../../shared/types';
import { formatMoney } from '../../i18n';
import { useLang, useT } from '../../i18n-context';
import { MODAL_PANEL, Modal, PRIMARY_BUTTON } from '../../ui';
import { dueOf } from './InvoicesTab';
import { usePurchasesWords } from './messages';
import { VoidBanner, VoidPurchaseForm } from './PurchaseVoid';
import { numberKeys } from '../../ui/formats';

/** A line bought in a unit other than the base unit: a factor other than 1. */
const boughtInUnit = (item: PurchaseItem): boolean => item.unit_qty != null && item.unit_factor != null && item.unit_factor !== 1 && Boolean(item.unit_ar);

interface PurchaseDetailsModalProps {
  purchase: Purchase;
  /** purchases.manage: may record a payment or void the invoice. */
  canManage: boolean;
  /** The name of a product's base unit, to say what a line in another unit added to stock. */
  baseUnitName?: (productId: number) => string;
  onPay: (purchaseId: number, amount: number) => Promise<boolean>;
  onVoid: (purchaseId: number, reason: string) => Promise<boolean>;
  onClose: () => void;
}

/** An invoice's lines and totals; a payment toward what is still due; the void (owner, 2026-12-12). */
export function PurchaseDetailsModal({ purchase, canManage, baseUnitName, onPay, onVoid, onClose }: PurchaseDetailsModalProps) {
  const t = usePurchasesWords();
  const common = useT();
  const lang = useLang();
  const isAr = lang === 'ar';
  const isVoid = purchase.status === 'void';
  const due = dueOf(purchase);
  // What is still due is offered; the supplier may be paid less.
  const [amount, setAmount] = useState(due > 0 ? due.toFixed(2) : '');
  const [paying, setPaying] = useState(false);

  const handlePay = async (e: FormEvent) => {
    e.preventDefault();
    const value = Number(amount);
    if (paying || !value || value <= 0) return;
    setPaying(true);
    try {
      if (await onPay(purchase.id, value)) onClose();
    } finally {
      setPaying(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <div className={`${MODAL_PANEL} max-w-2xl`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-base font-bold font-mono">{purchase.purchase_number}</h3>
            <div className="text-xs text-slate-500">{purchase.supplier_name}</div>
          </div>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        {isVoid && <VoidBanner purchase={purchase} />}

        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-2.5 px-3 text-start">{common.productCol}</th>
                <th className="py-2.5 px-3 text-center">{t.colQty}</th>
                <th className="py-2.5 px-3 text-end">{t.colCost}</th>
                <th className="py-2.5 px-3 text-end">{t.colLineTotal}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(purchase.items ?? []).map((item, i) => (
                <tr key={i}>
                  <td className="py-2.5 px-3 font-medium">{isAr ? item.name_ar : item.name_en}</td>
                  <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                    {/* Bought in another unit (owner, 2026-12-13): as on the supplier's invoice, then what entered stock. */}
                    {boughtInUnit(item) ? (
                      <>
                        {item.unit_qty} <span className="font-sans">{isAr ? item.unit_ar : item.unit_en || item.unit_ar}</span>
                        <span className="block text-[11px] text-slate-500">{t.inBaseUnit(String(item.qty), baseUnitName?.(item.product_id) ?? '').trim()}</span>
                      </>
                    ) : (
                      item.qty
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-end font-mono tabular-nums">{boughtInUnit(item) ? String(item.unit_cost) : item.unit_cost.toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-end font-mono font-semibold tabular-nums">{item.line_total.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap justify-between gap-3 text-xs pt-2 border-t border-slate-200 dark:border-slate-800 tabular-nums">
          <span>
            {t.total} <strong className="font-mono">{formatMoney(purchase.grand_total, lang)}</strong>
          </span>
          <span>
            {t.paidSoFar} <strong className="font-mono text-emerald-700 dark:text-emerald-400">{formatMoney(purchase.paid_amount, lang)}</strong>
          </span>
          <span>
            {t.due} <strong className="font-mono text-amber-600 dark:text-amber-400">{formatMoney(due, lang)}</strong>
          </span>
        </div>

        {canManage && !isVoid && purchase.payment_status !== 'paid' && (
          <form onSubmit={handlePay} className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <WalletCards className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <span>{t.settlePayment}</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                required
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                onKeyDown={numberKeys()}
                aria-label={t.paymentAmount}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-32 h-10 text-end text-xs font-mono px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
              />
              <button type="submit" disabled={paying} className={PRIMARY_BUTTON}>
                {t.pay}
              </button>
            </div>
          </form>
        )}

        {canManage && !isVoid && <VoidPurchaseForm purchase={purchase} onVoid={onVoid} onDone={onClose} />}
      </div>
    </Modal>
  );
}
