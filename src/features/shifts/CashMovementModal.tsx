import { useState, type FormEvent } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, X } from 'lucide-react';
import { INPUT_LIMITS } from '../../../shared/schemas/common';
import type { Language, Shift, ShiftDetails, ShiftMovementKind } from '../../../shared/types';
import { translations } from '../../i18n';
import { FIELD_CLASS, FormField, MODAL_PANEL, Modal, MoneyInput, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../ui';
import { amountOf } from './amount';
import { shiftMessages } from './messages';

const KIND_BASE = 'inline-flex items-center justify-center gap-2 min-h-12 px-3 rounded-xl border-2 text-sm font-bold transition-colors';
const KIND_ON = 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-600 text-emerald-800 dark:text-emerald-300';
const KIND_OFF = 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200';
const KIND_MISSING = 'bg-red-50 dark:bg-red-950/40 border-red-500 text-red-700 dark:text-red-300';

/**
 * A withdrawal from the open shift's drawer or a deposit into it (owner,
 * 2026-12-16, decision 7): cash taken to the bank or change brought in. Not a
 * voucher, so never an expense; it moves only what the drawer should hold.
 * Nothing is chosen in advance: a withdrawal typed as a deposit would move the
 * expected cash twice the amount the wrong way.
 */
export function CashMovementModal({
  lang,
  shift,
  onSave,
  onClose,
}: {
  lang: Language;
  shift: Shift;
  onSave: (kind: ShiftMovementKind, amount: number, reason: string) => Promise<ShiftDetails | null>;
  onClose: () => void;
}) {
  const w = shiftMessages[lang];
  const [kind, setKind] = useState<ShiftMovementKind | null>(null);
  const [amountText, setAmountText] = useState('');
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);

  const amount = amountOf(amountText);
  const amountOk = amount !== null && !Number.isNaN(amount) && amount > 0;
  const amountError = tried && !amountOk ? (amount !== null && Number.isNaN(amount) ? w.amountInvalid : w.amountRequired) : undefined;
  const reasonError = tried && !reason.trim() ? w.reasonRequired : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (saving || !kind || !amountOk || !reason.trim()) return;
    setSaving(true);
    try {
      if (await onSave(kind, amount, reason.trim())) onClose();
    } finally {
      setSaving(false);
    }
  };

  const kinds: Array<{ value: ShiftMovementKind; label: string; Icon: typeof ArrowUpFromLine }> = [
    { value: 'withdrawal', label: w.withdrawal, Icon: ArrowUpFromLine },
    { value: 'deposit', label: w.deposit, Icon: ArrowDownToLine },
  ];

  return (
    <Modal onClose={onClose}>
      <form onSubmit={submit} noValidate className={`${MODAL_PANEL} max-w-md`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-base font-bold">
            {w.movementTitle} · <bdi className="font-mono">{shift.shift_number}</bdi>
          </h3>
          <button type="button" onClick={onClose} aria-label={w.closeWindow} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">{w.movementHint}</p>

        <div role="group" aria-label={w.movementKind} className="space-y-1.5">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">{w.movementKind}</div>
          <div className="grid grid-cols-2 gap-2">
            {kinds.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={kind === value}
                onClick={() => setKind(value)}
                className={`${KIND_BASE} ${kind === value ? KIND_ON : tried && !kind ? KIND_MISSING : KIND_OFF}`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            ))}
          </div>
          {tried && !kind && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {w.kindRequired}
            </p>
          )}
        </div>

        <FormField label={w.amount} error={amountError}>
          {(field) => <MoneyInput {...field} value={amountText} onChange={setAmountText} currency={translations[lang].sar} />}
        </FormField>
        <FormField label={w.reason} error={reasonError}>
          {(field) => (
            <input {...field} type="text" maxLength={INPUT_LIMITS.notes} value={reason} onChange={(e) => setReason(e.target.value)} className={FIELD_CLASS} />
          )}
        </FormField>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {w.cancel}
          </button>
          <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
            {saving ? w.saving : w.save}
          </button>
        </div>
      </form>
    </Modal>
  );
}
