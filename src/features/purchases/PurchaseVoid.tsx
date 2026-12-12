import { useState, type FormEvent } from 'react';
import { Ban } from 'lucide-react';
import type { Purchase } from '../../../shared/types';
import { formatDateTime } from '../../i18n';
import { useLang } from '../../i18n-context';
import { DANGER_BUTTON, FIELD_CLASS, SECONDARY_BUTTON } from '../../ui';
import { usePurchasesWords } from './messages';

/** The reason rule of a void, as the server's (parseVoidReason): 3 to 300 characters. */
const REASON_MIN = 3;
const REASON_MAX = 300;

/** A void invoice: marked, with its reason, who voided it and when (owner, 2026-12-12). */
export function VoidBanner({ purchase }: { purchase: Purchase }) {
  const t = usePurchasesWords();
  const lang = useLang();
  const when = purchase.voided_at ? formatDateTime(purchase.voided_at, lang) : '';
  return (
    <div role="status" className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 space-y-1 text-xs text-red-800 dark:text-red-300">
      <div className="flex items-center gap-1.5 font-bold">
        <Ban className="w-4 h-4" aria-hidden="true" />
        {t.voidedBanner}
      </div>
      <div>
        {t.voidReason} {purchase.void_reason}
      </div>
      {when && <div>{purchase.voided_by_name ? t.voidedBy(purchase.voided_by_name, when) : t.voidedAt(when)}</div>}
    </div>
  );
}

interface VoidPurchaseFormProps {
  purchase: Purchase;
  onVoid: (purchaseId: number, reason: string) => Promise<boolean>;
  /** After the void was saved. */
  onDone: () => void;
}

/**
 * Voiding the whole invoice with a written reason (owner, 2026-12-12, option 2a).
 * Asked in two steps: the button opens the reason and what a void does; the
 * confirmation sends it. The server refuses it when the stock no longer holds
 * the quantities.
 */
export function VoidPurchaseForm({ purchase, onVoid, onDone }: VoidPurchaseFormProps) {
  const t = usePurchasesWords();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const trimmed = reason.trim();
  const valid = trimmed.length >= REASON_MIN && trimmed.length <= REASON_MAX;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !valid) return;
    setBusy(true);
    try {
      if (await onVoid(purchase.id, trimmed)) onDone();
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
        <button type="button" onClick={() => setOpen(true)} className={DANGER_BUTTON}>
          <Ban className="w-4 h-4" aria-hidden="true" />
          {t.voidPurchase}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
      <p className="text-xs text-red-700 dark:text-red-300 leading-relaxed">{t.voidExplain}</p>
      <label htmlFor={`void-reason-${purchase.id}`} className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
        {t.voidReasonLabel}
      </label>
      <textarea
        id={`void-reason-${purchase.id}`}
        required
        rows={2}
        maxLength={REASON_MAX}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        className={FIELD_CLASS}
      />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className={SECONDARY_BUTTON}>
          {t.keepPurchase}
        </button>
        <button type="submit" disabled={busy || !valid} className={DANGER_BUTTON}>
          {t.confirmVoid}
        </button>
      </div>
    </form>
  );
}
