import { useState, type FormEvent } from 'react';
import { Lock, Printer, X } from 'lucide-react';
import type { Language, Shift, ShiftDetails } from '../../../shared/types';
import { translations } from '../../i18n';
import { FormField, MODAL_PANEL, Modal, MoneyInput, PRIMARY_BUTTON, SECONDARY_BUTTON, useConfirm } from '../../ui';
import { amountOf } from './amount';
import { shiftMessages } from './messages';
import { ShiftReport, ShiftReportSheet, useShiftReportPrint, type ShiftPaper } from './ShiftReport';

interface CloseShiftModalProps {
  lang: Language;
  shift: Shift;
  paper: ShiftPaper;
  restaurantName: string;
  onCloseShift: (countedCash: number, terminalTotal: number | null) => Promise<ShiftDetails | null>;
  onClose: () => void;
}

/**
 * Closing the drawer's shift (owner, 2026-12-16), a blind count (decision 4):
 * the cashier types the cash counted, and the card terminal's total if they
 * have it (decision 6), before anything expected is shown. Once closed, the
 * window shows the shift report with both differences, ready to print.
 */
export function CloseShiftModal({ lang, shift, paper, restaurantName, onCloseShift, onClose }: CloseShiftModalProps) {
  const w = shiftMessages[lang];
  const confirm = useConfirm();
  const [counted, setCounted] = useState('');
  const [terminal, setTerminal] = useState('');
  const [tried, setTried] = useState(false);
  const [closing, setClosing] = useState(false);
  const [report, setReport] = useState<ShiftDetails | null>(null);
  const sheet = useShiftReportPrint(report);

  const countedAmount = amountOf(counted);
  const terminalAmount = amountOf(terminal);
  const countedError = !tried ? undefined : countedAmount === null ? w.countedRequired : Number.isNaN(countedAmount) ? w.amountInvalid : undefined;
  const terminalError = tried && terminalAmount !== null && Number.isNaN(terminalAmount) ? w.amountInvalid : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (closing || countedAmount === null || Number.isNaN(countedAmount) || (terminalAmount !== null && Number.isNaN(terminalAmount))) return;
    const sure = await confirm({ title: w.confirmCloseTitle(shift.shift_number), message: w.confirmCloseMessage, confirmLabel: w.confirmClose, tone: 'danger' });
    if (!sure) return;
    setClosing(true);
    try {
      const closed = await onCloseShift(countedAmount, terminalAmount);
      if (closed) setReport(closed);
    } finally {
      setClosing(false);
    }
  };

  const header = (title: string) => (
    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
      <h3 className="text-base font-bold">{title}</h3>
      <button type="button" onClick={onClose} aria-label={w.closeWindow} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
        <X className="w-4 h-4" />
      </button>
    </div>
  );

  // Its own window (key): a window is named by its heading when it opens, so the report is announced as such.
  if (report) {
    return (
      <Modal key="report" onClose={onClose}>
        <div className={`${MODAL_PANEL} max-w-md`}>
          {header(w.reportTitle)}
          <div className="flex justify-center bg-slate-100 dark:bg-slate-950 rounded-xl p-3">
            <ShiftReport shift={report} lang={lang} paper={paper} restaurantName={restaurantName} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={sheet.print} disabled={sheet.preparing} className={SECONDARY_BUTTON}>
              <Printer className="w-4 h-4" />
              {sheet.preparing ? w.preparingPrint : w.print}
            </button>
            <button type="button" onClick={onClose} className={PRIMARY_BUTTON}>
              {w.done}
            </button>
          </div>
        </div>
        <ShiftReportSheet control={sheet} shift={report} lang={lang} paper={paper} restaurantName={restaurantName} />
      </Modal>
    );
  }

  return (
    <Modal key="count" onClose={onClose}>
      <form onSubmit={submit} noValidate className={`${MODAL_PANEL} max-w-md`}>
        {header(`${w.closeTitle} ⁨${shift.shift_number}⁩`)}
        <p className="text-sm text-slate-600 dark:text-slate-300">{w.closeHint}</p>
        <FormField label={w.countedCash} error={countedError}>
          {(field) => <MoneyInput {...field} value={counted} onChange={setCounted} currency={translations[lang].sar} />}
        </FormField>
        <FormField label={w.terminalTotal} error={terminalError} hint={terminalError ? undefined : w.terminalHint}>
          {(field) => <MoneyInput {...field} value={terminal} onChange={setTerminal} currency={translations[lang].sar} />}
        </FormField>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {w.cancel}
          </button>
          <button type="submit" disabled={closing} className={`${PRIMARY_BUTTON} min-h-12 text-sm bg-slate-800 hover:bg-slate-900 active:bg-black`}>
            <Lock className="w-4 h-4" />
            {closing ? w.closing : w.closeShift}
          </button>
        </div>
      </form>
    </Modal>
  );
}
