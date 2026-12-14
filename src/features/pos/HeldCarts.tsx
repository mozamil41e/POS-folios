import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { HeldCart, Language } from '../../../shared/types';
import { translations } from '../../i18n';
import { useConfirm } from '../../ui/ConfirmDialog';
import { parseHeldCartItems, type HeldCartItem } from './held-carts';
import { posMessages } from './messages';

interface HeldCartsProps {
  lang: Language;
  heldCarts: HeldCart[];
  /** Shown when the user may hold and opened the list from the cart header. */
  open: boolean;
  /** A cart with lines is replaced only once the cashier confirms. */
  cartHasLines: boolean;
  onDeleteHeldCart: (id: number) => Promise<boolean>;
  /** Puts a resumed held cart's lines in the cart (it is already off the held list). */
  onRestore: (hc: HeldCart, items: HeldCartItem[]) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

/**
 * The held carts list: resume one into the cart, or delete it. Stays mounted
 * while closed, so a resume or delete in progress keeps its buttons disabled.
 */
export function HeldCarts({ lang, heldCarts, open, cartHasLines, onDeleteHeldCart, onRestore, onNotify }: HeldCartsProps) {
  const t = translations[lang];
  const words = posMessages[lang];
  const confirm = useConfirm();
  const [busyHeldCartId, setBusyHeldCartId] = useState<number | null>(null);

  const handleResumeHeldCart = async (hc: HeldCart) => {
    if (busyHeldCartId !== null) return;
    const items = parseHeldCartItems(hc.items_json);
    if (!items) {
      onNotify(words.heldUnreadable, 'error');
      return;
    }
    if (
      cartHasLines &&
      !(await confirm({ title: words.replaceCartTitle, message: words.replaceCartMessage, confirmLabel: words.replaceCartConfirm }))
    ) {
      return;
    }
    setBusyHeldCartId(hc.id);
    try {
      // Remove it from the held list first, so the same order cannot be resumed twice.
      if (!(await onDeleteHeldCart(hc.id))) return;
      onRestore(hc, items);
    } finally {
      setBusyHeldCartId(null);
    }
  };

  const handleDiscardHeldCart = async (hc: HeldCart) => {
    if (busyHeldCartId !== null) return;
    if (!(await confirm({ title: words.deleteHeldCartTitle(hc.label), confirmLabel: t.confirmDelete, tone: 'danger' }))) {
      return;
    }
    setBusyHeldCartId(hc.id);
    try {
      await onDeleteHeldCart(hc.id);
    } finally {
      setBusyHeldCartId(null);
    }
  };

  if (!open || heldCarts.length === 0) return null;

  return (
    <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2">
      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
        {words.heldOrders}
      </div>
      {heldCarts.map((hc) => (
        <div
          key={hc.id}
          className="flex items-center justify-between gap-2 text-sm py-1.5 border-b border-slate-200 dark:border-slate-800 last:border-0"
        >
          <span className="truncate">{hc.label}</span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busyHeldCartId !== null}
              onClick={() => void handleResumeHeldCart(hc)}
              className="min-h-10 px-3 rounded-lg bg-emerald-600 active:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
            >
              {words.resumeOrder}
            </button>
            <button
              type="button"
              disabled={busyHeldCartId !== null}
              onClick={() => void handleDiscardHeldCart(hc)}
              title={words.deleteHeldCart}
              className="w-10 h-10 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 active:bg-red-50 dark:active:bg-red-950/40 disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
