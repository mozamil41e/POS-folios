import { useState } from 'react';
import { ArrowLeftRight, Eye } from 'lucide-react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { riyadhToday } from '../../../shared/dates';
import type { Language, Shift, ShiftDetails, ShiftMovementKind } from '../../../shared/types';
import { formatDateTime, formatMoney } from '../../i18n';
import { isPeriod, periodRange, PERIODS, type Period } from '../../periods';
import { DataTable, FIELD_CLASS, KpiCard, KpiStrip, SECONDARY_BUTTON, type Column } from '../../ui';
import type { ShiftListPage, ShiftListQuery } from './actions';
import { CashMovementModal } from './CashMovementModal';
import { shiftMessages } from './messages';
import { ShiftDetailsModal } from './ShiftDetailsModal';
import type { ShiftPaper } from './ShiftReport';
import { SHIFT_KEYS } from './useTillShift';

export interface ShiftsViewProps {
  lang: Language;
  pageSize?: number;
  paper: ShiftPaper;
  restaurantName: string;
  loadShifts: (query: ShiftListQuery) => Promise<ShiftListPage | null>;
  loadShift: (id: number) => Promise<ShiftDetails | null>;
  addCashMovement: (id: number, kind: ShiftMovementKind, amount: number, reason: string) => Promise<ShiftDetails | null>;
  saveShiftNote: (id: number, notes: string) => Promise<ShiftDetails | null>;
}

const DIFFERENCE_TONES = {
  bad: 'text-red-600 dark:text-red-400',
  warn: 'text-amber-600 dark:text-amber-400',
  good: 'text-emerald-700 dark:text-emerald-400',
} as const;

/**
 * The drawer's shifts for the manager (owner, 2026-12-16; shifts.manage, see
 * src/routes.ts): the open one with what the drawer should hold now and its
 * withdrawal or deposit button, then every shift with its expected, counted
 * and differences, a shortage in red. The till opens and closes them.
 */
export function ShiftsView({ lang, pageSize = 10, paper, restaurantName, loadShifts, loadShift, addCashMovement, saveShiftNote }: ShiftsViewProps) {
  const w = shiftMessages[lang];
  const client = useQueryClient();
  const money = (value: number) => formatMoney(value, lang);
  const [period, setPeriod] = useState<Period>('all');
  const [page, setPage] = useState(1);
  const [detailsId, setDetailsId] = useState<number | null>(null);
  const [movementFor, setMovementFor] = useState<Shift | null>(null);

  // Only one shift is open at a time and the next opens after it closes, so the open one is always the latest.
  const latest = useQuery({
    queryKey: [...SHIFT_KEYS.list, 'latest'],
    queryFn: () => loadShifts({ page: 1, pageSize: 1 }),
  });
  const query: ShiftListQuery = { page, pageSize, ...periodRange(period, riyadhToday()) };
  const list = useQuery({
    queryKey: [...SHIFT_KEYS.list, query],
    queryFn: () => loadShifts(query),
    placeholderData: keepPreviousData,
  });
  const open = latest.data?.rows[0]?.status === 'open' ? latest.data.rows[0] : null;

  // A withdrawal, a deposit or a note: the list, the open shift and the details are asked again.
  const refresh = () => client.invalidateQueries({ queryKey: SHIFT_KEYS.all });
  const saveMovement = async (kind: ShiftMovementKind, amount: number, reason: string) => {
    if (!movementFor) return null;
    const saved = await addCashMovement(movementFor.id, kind, amount, reason);
    if (saved) await refresh();
    return saved;
  };
  const saveNote = async (id: number, notes: string) => {
    const saved = await saveShiftNote(id, notes);
    if (saved) await refresh();
    return saved;
  };

  const difference = (value: number | null) => {
    if (value === null) return <span className="text-slate-400">—</span>;
    const tone = value < 0 ? 'bad' : value > 0 ? 'warn' : 'good';
    const word = value < 0 ? w.shortage : value > 0 ? w.overage : w.balanced;
    return (
      <span className={`font-semibold ${DIFFERENCE_TONES[tone]}`}>
        {money(Math.abs(value))} <span className="text-xs">{word}</span>
      </span>
    );
  };

  const columns: Array<Column<Shift>> = [
    { key: 'number', header: w.colNumber, cell: (s) => <bdi className="font-mono">{s.shift_number}</bdi> },
    { key: 'cashier', header: w.colCashier, cell: (s) => s.opened_by_name },
    { key: 'opened', header: w.colOpened, cell: (s) => formatDateTime(s.opened_at, lang), className: 'whitespace-nowrap' },
    {
      key: 'closed',
      header: w.colClosed,
      className: 'whitespace-nowrap',
      cell: (s) =>
        s.closed_at ? (
          formatDateTime(s.closed_at, lang)
        ) : (
          s.expired ? (
            <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300">{w.expiredOpen}</span>
          ) : (
            <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">{w.stillOpen}</span>
          )
        ),
    },
    { key: 'expected', header: w.colExpected, align: 'end', className: 'font-mono tabular-nums', cell: (s) => (s.figures ? money(s.figures.expected_cash) : '—') },
    { key: 'counted', header: w.colCounted, align: 'end', className: 'font-mono tabular-nums', cell: (s) => (s.counted_cash === null ? '—' : money(s.counted_cash)) },
    { key: 'difference', header: w.colDifference, align: 'end', className: 'tabular-nums whitespace-nowrap', cell: (s) => difference(s.cash_difference) },
    { key: 'card', header: w.colCardDifference, align: 'end', className: 'tabular-nums whitespace-nowrap', cell: (s) => difference(s.card_difference) },
    {
      key: 'details',
      header: w.details,
      align: 'center',
      cell: (s) => (
        <button type="button" onClick={() => setDetailsId(s.id)} className="inline-flex items-center gap-1 min-h-9 px-2.5 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40">
          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          {w.details}
        </button>
      ),
    },
  ];

  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-sm font-bold">{w.list}</h3>
      <select
        aria-label={w.period}
        value={period}
        onChange={(e) => {
          if (!isPeriod(e.target.value)) return;
          setPeriod(e.target.value);
          setPage(1);
        }}
        className={`${FIELD_CLASS} sm:w-40`}
      >
        {PERIODS.map((p) => (
          <option key={p} value={p}>
            {w.periods[p]}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold">{w.title}</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">{w.subtitle}</p>
      </div>

      <section className="space-y-3" aria-label={w.current}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold">{w.current}</h3>
            {open && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                <bdi className="font-mono">{open.shift_number}</bdi> · {w.openedBy(open.opened_by_name, formatDateTime(open.opened_at, lang))}
              </p>
            )}
          </div>
          {open && (
            <div className="flex gap-2">
              <button type="button" onClick={() => setMovementFor(open)} className={SECONDARY_BUTTON}>
                <ArrowLeftRight className="w-4 h-4" />
                {w.cashMovement}
              </button>
              <button type="button" onClick={() => setDetailsId(open.id)} className={SECONDARY_BUTTON}>
                <Eye className="w-4 h-4" />
                {w.details}
              </button>
            </div>
          )}
        </div>
        {open?.figures ? (
          <KpiStrip columns={4}>
            <KpiCard label={w.float} value={money(open.opening_float)} />
            <KpiCard label={w.expectedNow} value={money(open.figures.expected_cash)} tone="good" />
            <KpiCard label={w.cardNow} value={money(open.figures.card_expected)} />
            <KpiCard label={w.salesNow} value={String(open.figures.sales_count)} sub={money(open.figures.sales_total)} />
          </KpiStrip>
        ) : (
          <p className="p-4 text-sm text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
            {latest.isPending ? '…' : w.noCurrent}
          </p>
        )}
      </section>

      <DataTable
        lang={lang}
        columns={columns}
        rows={list.data?.rows ?? []}
        rowKey={(s) => s.id}
        emptyText={list.isPending ? '…' : list.isError || list.data === null ? w.listFailed : w.empty}
        caption={w.list}
        toolbar={toolbar}
        pageSize={pageSize}
        paging={{ page, total: list.data?.total ?? 0, onPage: setPage }}
      />

      {detailsId !== null && (
        <ShiftDetailsModal
          lang={lang}
          shiftId={detailsId}
          paper={paper}
          restaurantName={restaurantName}
          loadShift={loadShift}
          onSaveNote={saveNote}
          onMovement={setMovementFor}
          onClose={() => setDetailsId(null)}
        />
      )}
      {movementFor && <CashMovementModal lang={lang} shift={movementFor} onSave={saveMovement} onClose={() => setMovementFor(null)} />}
    </div>
  );
}
