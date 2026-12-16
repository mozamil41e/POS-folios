import { useState, type FormEvent } from 'react';
import { Wallet, X } from 'lucide-react';
import type { Language } from '../../../shared/types';
import { translations } from '../../i18n';
import { FormField, MODAL_PANEL, Modal, MoneyInput, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../ui';
import { amountOf } from './amount';
import { shiftMessages } from './messages';

/**
 * Opening the drawer's shift (owner, 2026-12-16): the cashier counts the cash
 * in the drawer and types it, 0 when there is none. Never a made-up default:
 * the field starts empty and an empty one is refused. Closes once opened.
 */
export function OpenShiftModal({ lang, onOpen, onClose }: { lang: Language; onOpen: (openingFloat: number) => Promise<boolean>; onClose: () => void }) {
  const w = shiftMessages[lang];
  const [text, setText] = useState('');
  const [tried, setTried] = useState(false);
  const [opening, setOpening] = useState(false);
  const amount = amountOf(text);
  const error = !tried ? undefined : amount === null ? w.floatRequired : Number.isNaN(amount) ? w.amountInvalid : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (opening || amount === null || Number.isNaN(amount)) return;
    setOpening(true);
    try {
      if (await onOpen(amount)) onClose();
    } finally {
      setOpening(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <form onSubmit={submit} noValidate className={`${MODAL_PANEL} max-w-md`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-base font-bold">{w.openTitle}</h3>
          <button type="button" onClick={onClose} aria-label={w.closeWindow} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">{w.openHint}</p>
        <FormField label={w.openingFloat} error={error}>
          {(field) => <MoneyInput {...field} value={text} onChange={setText} currency={translations[lang].sar} />}
        </FormField>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {w.cancel}
          </button>
          <button type="submit" disabled={opening} className={`${PRIMARY_BUTTON} min-h-12 text-sm`}>
            <Wallet className="w-4 h-4" />
            {opening ? w.opening : w.openShift}
          </button>
        </div>
      </form>
    </Modal>
  );
}
