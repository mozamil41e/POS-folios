import { useState, type ReactNode } from 'react';
import type { Language, Shift } from '../../../shared/types';
import { formatDateTime, formatMoney } from '../../i18n';
import { PrintSheet, usePrintSheet } from '../../ui/PrintSheet';
import { shiftMessages } from './messages';

/** The paper the report is printed on: the till's roll (80 or 58 mm), as the receipt. */
export type ShiftPaper = 'thermal80' | 'thermal58';

export const paperFor = (thermalWidthMm: number | undefined): ShiftPaper => (thermalWidthMm === 58 ? 'thermal58' : 'thermal80');

/** A difference in words: below 0 a shortage, above 0 an overage. */
export function differenceTone(value: number | null): 'bad' | 'warn' | 'good' | 'default' {
  if (value === null) return 'default';
  if (value < 0) return 'bad';
  if (value > 0) return 'warn';
  return 'good';
}

function Row({ label, value, strong = false, sign }: { label: string; value: ReactNode; strong?: boolean; sign?: '+' | '−' }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${strong ? 'font-bold text-slate-950' : 'text-slate-700'}`}>
      <span>{label}</span>
      <span className="font-mono tabular-nums whitespace-nowrap" dir="ltr">
        {sign ? `${sign} ` : ''}
        {value}
      </span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="pt-2.5 mt-2.5 border-t border-dashed border-slate-300 space-y-1">
      <div className="font-bold text-slate-950">{title}</div>
      {children}
    </div>
  );
}

interface ShiftReportProps {
  shift: Shift;
  lang: Language;
  paper: ShiftPaper;
  /** The restaurant's name, printed on top. */
  restaurantName?: string;
  /** When it is printed (the paper only). */
  printedAt?: string;
}

/**
 * The shift report (owner, 2026-12-16): the cash the drawer should hold and
 * how it got there, what was counted and the difference, the card side, and
 * the sales. The same paper on the screen and on the till's printer, black
 * and bold there as the receipt (.receipt-sheet .receipt-paper in index.css).
 */
export function ShiftReport({ shift, lang, paper, restaurantName, printedAt }: ShiftReportProps) {
  const w = shiftMessages[lang];
  const money = (value: number) => formatMoney(value, lang);
  const f = shift.figures;
  const differenceWord = (value: number | null) => (value === null ? '' : value < 0 ? w.shortage : value > 0 ? w.overage : w.balanced);
  const differenceText = (value: number | null) =>
    value === null ? w.notTyped : `${money(Math.abs(value))} ${differenceWord(value)}`;

  return (
    <div className={`receipt-paper bg-white text-slate-950 border border-slate-200 rounded-xl p-5 ${paper === 'thermal58' ? 'w-full max-w-[260px] text-[11px]' : 'w-full max-w-[340px] text-xs'}`}>
      <div className="text-center space-y-1 pb-2.5 border-b border-dashed border-slate-300">
        {restaurantName && <div className="text-base font-bold">{restaurantName}</div>}
        <div className="text-sm font-bold">{w.reportTitle}</div>
        <div className="font-mono font-bold" dir="ltr">
          {shift.shift_number}
        </div>
      </div>

      <div className="pt-2.5 space-y-1">
        <Row label={w.status} value={shift.status === 'open' ? w.statusOpen : w.statusClosed} />
        <Row label={w.businessDate} value={shift.business_date} />
        <Row label={w.openedByLabel} value={shift.opened_by_name} />
        <Row label={w.openedAt} value={formatDateTime(shift.opened_at, lang)} />
        {shift.closed_at && (
          <>
            <Row label={w.closedByLabel} value={shift.closed_by_name ?? ''} />
            <Row label={w.closedAt} value={formatDateTime(shift.closed_at, lang)} />
          </>
        )}
      </div>

      {f ? (
        <>
          <Section title={w.cashSection}>
            <Row label={w.float} value={money(shift.opening_float)} />
            <Row label={w.cashSales} value={money(f.cash_sales)} sign="+" />
            <Row label={w.cashReturns} value={money(f.cash_returns)} sign="−" />
            <Row label={w.cashReceipts} value={money(f.cash_receipts)} sign="+" />
            <Row label={w.cashPayments} value={money(f.cash_payments)} sign="−" />
            <Row label={w.withdrawals} value={money(f.withdrawals)} sign="−" />
            <Row label={w.deposits} value={money(f.deposits)} sign="+" />
            <Row label={w.expectedCash} value={money(f.expected_cash)} strong />
            {shift.counted_cash !== null && (
              <>
                <Row label={w.counted} value={money(shift.counted_cash)} strong />
                <Row label={w.cashDifference} value={differenceText(shift.cash_difference)} strong />
              </>
            )}
          </Section>

          <Section title={w.cardSection}>
            <Row label={w.cardSales} value={money(f.card_sales)} sign="+" />
            <Row label={w.cardReturns} value={money(f.card_returns)} sign="−" />
            <Row label={w.cardExpected} value={money(f.card_expected)} strong />
            {shift.status === 'closed' && (
              <>
                <Row label={w.terminal} value={shift.card_terminal_total === null ? w.notTyped : money(shift.card_terminal_total)} />
                {shift.card_terminal_total !== null && <Row label={w.cardDifference} value={differenceText(shift.card_difference)} strong />}
              </>
            )}
          </Section>

          <Section title={w.salesSection}>
            <Row label={w.salesCount} value={f.sales_count} />
            <Row label={w.salesTotal} value={money(f.sales_total)} />
            <Row label={w.returnsCount} value={f.returns_count} />
            <Row label={w.returnsTotal} value={money(f.returns_total)} />
            <Row label={w.discounts} value={money(f.discount_total)} />
          </Section>
        </>
      ) : (
        <Section title={w.cashSection}>
          <Row label={w.float} value={money(shift.opening_float)} />
          <p className="text-slate-500">{w.hiddenWhileOpen}</p>
        </Section>
      )}

      {shift.notes && (
        <Section title={w.notes}>
          <p className="whitespace-pre-wrap break-words">{shift.notes}</p>
        </Section>
      )}

      {printedAt && <div className="pt-2.5 mt-2.5 border-t border-dashed border-slate-300 text-center text-[10px]">{w.printedAt(formatDateTime(printedAt, lang))}</div>}
    </div>
  );
}

/**
 * The report's print: its own sheet under <body> (src/ui/PrintSheet.tsx), on
 * the till's roll like the receipt. The print button calls `sheet.print`,
 * which also stamps the time printed at the bottom of the paper.
 */
export function useShiftReportPrint(shift: Shift | null) {
  const control = usePrintSheet(shift ? `${shift.id}-${shift.closed_at ?? 'open'}-${shift.notes}` : '');
  const [printedAt, setPrintedAt] = useState('');
  return {
    ...control,
    printedAt,
    print: () => {
      setPrintedAt(new Date().toISOString());
      control.print();
    },
  };
}

export function ShiftReportSheet({
  control,
  shift,
  lang,
  paper,
  restaurantName,
}: {
  control: ReturnType<typeof useShiftReportPrint>;
  shift: Shift;
  lang: Language;
  paper: ShiftPaper;
  restaurantName?: string;
}) {
  return (
    <PrintSheet control={control} className={`receipt-sheet receipt-${paper}`} lang={lang}>
      <ShiftReport shift={shift} lang={lang} paper={paper} restaurantName={restaurantName} printedAt={control.printedAt || undefined} />
    </PrintSheet>
  );
}
