import { useState } from 'react';
import { Lock, RotateCw, Wallet } from 'lucide-react';
import type { Language, Shift } from '../../../shared/types';
import { formatDateTime, translations } from '../../i18n';
import { CloseShiftModal } from '../shifts/CloseShiftModal';
import { shiftMessages } from '../shifts/messages';
import { OpenShiftModal } from '../shifts/OpenShiftModal';
import type { TillShift } from '../shifts/useTillShift';

// On top of the cart: its rounded corners, which the cart clips only on large screens.
const BAR = 'shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b rounded-t-2xl';
const BAR_BUTTON =
  'inline-flex items-center gap-1.5 min-h-11 px-3 rounded-lg text-sm font-bold whitespace-nowrap shrink-0 transition-colors';

/**
 * The drawer's shift on top of the cart (owner, 2026-12-16): its number and
 * who opened it, with "إغلاق الوردية"; without one, "فتح وردية", and the
 * payment buttons stay off (PosTerminalView). The open window comes up by
 * itself once, when the till finds no shift open; after a close here it does
 * not, so the report stays in view until the cashier is done with it.
 */
export function ShiftBar({ lang, shift }: { lang: Language; shift: TillShift }) {
  const w = shiftMessages[lang];
  // auto: the open window shows by itself while no shift is open; none: closed by the cashier.
  const [asking, setAsking] = useState<'auto' | 'open' | 'none'>('auto');
  // The shift being closed: kept here, since the till's shift is gone once it is closed.
  const [closing, setClosing] = useState<Shift | null>(null);
  const { current, status } = shift;

  const showOpen = !closing && (asking === 'open' || (asking === 'auto' && status === 'ready' && !current));

  let bar;
  if (status === 'loading') {
    bar = (
      <div className={`${BAR} border-slate-200 dark:border-slate-800 text-sm text-slate-500`} role="status">
        {translations[lang].loading}
      </div>
    );
  } else if (status === 'failed') {
    bar = (
      <div className={`${BAR} border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40`}>
        <span className="text-sm font-semibold text-red-700 dark:text-red-300">{w.shiftLoadFailed}</span>
        <button type="button" onClick={shift.onReload} className={`${BAR_BUTTON} bg-white dark:bg-slate-900 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 active:bg-red-100`}>
          <RotateCw className="w-4 h-4" />
          {w.retry}
        </button>
      </div>
    );
  } else if (!current) {
    bar = (
      <div className={`${BAR} border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40`}>
        <div className="min-w-0">
          <div className="text-sm font-bold text-amber-900 dark:text-amber-200">{w.noShift}</div>
          <div className="text-xs text-amber-800 dark:text-amber-300">{w.noShiftHint}</div>
        </div>
        <button type="button" onClick={() => setAsking('open')} className={`${BAR_BUTTON} text-white bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800`}>
          <Wallet className="w-4 h-4" />
          {w.openShift}
        </button>
      </div>
    );
  } else if (current.expired) {
    // The midnight close (owner, 2026-12-20): no sale until it is counted and closed.
    bar = (
      <div className={`${BAR} border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40`} role="alert">
        <div className="min-w-0">
          <div className="text-sm font-bold text-red-800 dark:text-red-200">{w.shiftExpired(current.shift_number)}</div>
          <div className="text-xs text-red-700 dark:text-red-300">{w.shiftExpiredHint}</div>
        </div>
        <button
          type="button"
          onClick={() => {
            // After the close, the open window comes up by itself for the new shift.
            setAsking('auto');
            setClosing(current);
          }}
          className={`${BAR_BUTTON} text-white bg-red-600 hover:bg-red-700 active:bg-red-800`}
        >
          <Lock className="w-4 h-4" />
          {w.closeShift}
        </button>
      </div>
    );
  } else {
    bar = (
      <div className={`${BAR} border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40`}>
        <div className="min-w-0">
          <div className="text-sm font-bold text-slate-900 dark:text-white">{w.shiftLabel(current.shift_number)}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{w.openedBy(current.opened_by_name, formatDateTime(current.opened_at, lang))}</div>
        </div>
        <button
          type="button"
          onClick={() => {
            setAsking('none');
            setClosing(current);
          }}
          className={`${BAR_BUTTON} bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 active:bg-slate-100 dark:active:bg-slate-800`}
        >
          <Lock className="w-4 h-4" />
          {w.closeShift}
        </button>
      </div>
    );
  }

  return (
    <>
      {bar}
      {showOpen && <OpenShiftModal lang={lang} onOpen={shift.onOpen} onClose={() => setAsking('none')} />}
      {closing && (
        <CloseShiftModal
          lang={lang}
          shift={closing}
          paper={shift.paper}
          restaurantName={shift.restaurantName}
          onCloseShift={(counted, terminal) => shift.onClose(closing.id, counted, terminal)}
          onClose={() => setClosing(null)}
        />
      )}
    </>
  );
}
