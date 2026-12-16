import { useState } from 'react';
import { ArrowLeftRight, Printer, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { INPUT_LIMITS } from '../../../shared/schemas/common';
import type { Language, Shift, ShiftDetails } from '../../../shared/types';
import { formatDateTime, formatMoney, translations } from '../../i18n';
import { FIELD_CLASS, FormField, MODAL_PANEL, Modal, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../ui';
import { shiftMessages } from './messages';
import { ShiftReport, ShiftReportSheet, useShiftReportPrint, type ShiftPaper } from './ShiftReport';
import { SHIFT_KEYS } from './useTillShift';

export const shiftDetailsKey = (id: number) => [...SHIFT_KEYS.all, 'details', id] as const;

interface ShiftDetailsModalProps {
  lang: Language;
  shiftId: number;
  paper: ShiftPaper;
  restaurantName: string;
  loadShift: (id: number) => Promise<ShiftDetails | null>;
  /** The note saved; the screen asks its reads again. */
  onSaveNote: (id: number, notes: string) => Promise<ShiftDetails | null>;
  /** Withdrawal or deposit, for the open shift only. */
  onMovement: (shift: Shift) => void;
  onClose: () => void;
}

/** The manager's note: a draft from the stored one (the window remounts it with a key once saved). */
function NoteForm({ lang, shift, onSave }: { lang: Language; shift: ShiftDetails; onSave: (notes: string) => Promise<ShiftDetails | null> }) {
  const w = shiftMessages[lang];
  const [notes, setNotes] = useState(shift.notes);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await onSave(notes.trim());
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-2">
      <FormField label={w.noteLabel}>
        {(field) => (
          <textarea
            {...field}
            rows={3}
            maxLength={INPUT_LIMITS.notes}
            value={notes}
            placeholder={w.notePlaceholder}
            onChange={(e) => setNotes(e.target.value)}
            className={`${FIELD_CLASS} h-auto py-2`}
          />
        )}
      </FormField>
      <div className="flex justify-end">
        <button type="button" onClick={() => void save()} disabled={saving || notes.trim() === shift.notes} className={SECONDARY_BUTTON}>
          {saving ? w.saving : w.saveNote}
        </button>
      </div>
    </div>
  );
}

/**
 * One shift (owner, 2026-12-16): its report as printed, the withdrawals and
 * deposits with who recorded them, the manager's note, and the report printed
 * again. The figures never change here; only the note does.
 */
export function ShiftDetailsModal({ lang, shiftId, paper, restaurantName, loadShift, onSaveNote, onMovement, onClose }: ShiftDetailsModalProps) {
  const w = shiftMessages[lang];
  const query = useQuery({ queryKey: shiftDetailsKey(shiftId), queryFn: () => loadShift(shiftId) });
  const shift = query.data ?? null;
  const sheet = useShiftReportPrint(shift);

  let body;
  if (query.isPending) {
    body = <p className="py-8 text-center text-sm text-slate-500">{translations[lang].loading}</p>;
  } else if (!shift) {
    body = (
      <div className="py-8 text-center space-y-3">
        <p className="text-sm text-red-600 dark:text-red-400">{w.detailsFailed}</p>
        <button type="button" onClick={() => void query.refetch()} className={SECONDARY_BUTTON}>
          {w.retry}
        </button>
      </div>
    );
  } else {
    body = (
      <div className="grid gap-5 md:grid-cols-2">
        <div className="flex justify-center bg-slate-100 dark:bg-slate-950 rounded-xl p-3 self-start">
          <ShiftReport shift={shift} lang={lang} paper={paper} restaurantName={restaurantName} />
        </div>
        <div className="space-y-5">
          <section className="space-y-2">
            <h4 className="text-sm font-bold">{w.movements}</h4>
            {shift.movements.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">{w.noMovements}</p>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                {shift.movements.map((m) => (
                  <li key={m.id} className="p-3 space-y-0.5 text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className={`font-bold ${m.kind === 'withdrawal' ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                        {m.kind === 'withdrawal' ? w.withdrawal : w.deposit}
                      </span>
                      <span className="font-mono tabular-nums" dir="ltr">
                        {m.kind === 'withdrawal' ? '− ' : '+ '}
                        {formatMoney(m.amount, lang)}
                      </span>
                    </div>
                    <div className="text-slate-700 dark:text-slate-300 break-words">{m.reason}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {w.by} {m.created_by_name} · {formatDateTime(m.created_at, lang)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {shift.status === 'open' && (
              <button type="button" onClick={() => onMovement(shift)} className={SECONDARY_BUTTON}>
                <ArrowLeftRight className="w-4 h-4" />
                {w.cashMovement}
              </button>
            )}
          </section>
          <NoteForm key={`${shift.id}-${shift.notes}`} lang={lang} shift={shift} onSave={(notes) => onSaveNote(shift.id, notes)} />
        </div>
      </div>
    );
  }

  return (
    <Modal onClose={onClose}>
      <div className={`${MODAL_PANEL} max-w-4xl`}>
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-base font-bold">
            {w.reportTitle}
            {shift && (
              <>
                {' · '}
                <bdi className="font-mono">{shift.shift_number}</bdi>
              </>
            )}
          </h3>
          <button type="button" onClick={onClose} aria-label={w.closeWindow} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>
        {body}
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          {shift && (
            <button type="button" onClick={sheet.print} disabled={sheet.preparing} className={SECONDARY_BUTTON}>
              <Printer className="w-4 h-4" />
              {sheet.preparing ? w.preparingPrint : w.print}
            </button>
          )}
          <button type="button" onClick={onClose} className={PRIMARY_BUTTON}>
            {w.done}
          </button>
        </div>
      </div>
      {shift && <ShiftReportSheet control={sheet} shift={shift} lang={lang} paper={paper} restaurantName={restaurantName} />}
    </Modal>
  );
}
