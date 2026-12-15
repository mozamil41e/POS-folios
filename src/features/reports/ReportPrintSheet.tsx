import type { Language, OrganizationSettings } from '../../../shared/types';
import { PrintSheet, type PrintSheetControl } from '../../ui/PrintSheet';
import type { ReportDataset, ReportRow } from './dataset';
import { reportsMessages } from './messages';

/** The print sheet's column alignment, as whole class names (Tailwind finds only those). */
const PRINT_ALIGN = { start: 'text-start', center: 'text-center', end: 'text-end' } as const;

interface ReportPrintSheetProps {
  control: PrintSheetControl;
  lang: Language;
  settings: OrganizationSettings;
  dataset: ReportDataset;
  /** Every row the search keeps, not a page: the paper has them all. */
  rows: ReportRow[];
  /** The period chosen, as the head writes it. */
  periodLabel: string;
  /** When the print was asked, Riyadh's YYYY-MM-DD HH:mm: what a report without a period is as of. */
  printedAt: string;
}

/**
 * The report on paper (R4.6g): the store and the period, the indicators, then
 * every row and the totals. A report without a period (the stock as it is now,
 * the balance sheet) says when it was printed instead (owner, 2026-12-15).
 */
export function ReportPrintSheet({ control, lang, settings, dataset, rows, periodLabel, printedAt }: ReportPrintSheetProps) {
  const isAr = lang === 'ar';
  const w = reportsMessages[lang];
  return (
    <PrintSheet control={control} className="report-sheet" lang={lang}>
      <div className="report-head">
        <div>
          <div className="report-store">{isAr ? settings.name_ar : settings.name_en}</div>
          <div>
            {w.vatNumber} {settings.vat_number}
          </div>
        </div>
        <div>
          <div className="report-title">{dataset.title}</div>
          <div>
            {dataset.supportsDateFilter ? (
              <>
                {w.period} {periodLabel}
              </>
            ) : (
              <>
                {w.asOf} {printedAt}
              </>
            )}
          </div>
        </div>
      </div>
      {dataset.kpis.length > 0 && (
        <div className="report-kpis">
          {dataset.kpis.map((k) => (
            <div key={k.label} className="report-kpi">
              <div>{k.label}</div>
              <div className="report-kpi-value">{k.value}</div>
            </div>
          ))}
        </div>
      )}
      <table>
        <thead>
          <tr>
            {dataset.columns.map((c) => (
              <th key={c.key} className={`${PRINT_ALIGN[c.align ?? 'start']}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              {dataset.columns.map((c) => (
                <td key={c.key} className={`${PRINT_ALIGN[c.align ?? 'start']}${c.mono ? ' num' : ''}`}>
                  {r.cells[c.key] ?? ''}
                </td>
              ))}
            </tr>
          ))}
          {dataset.totals && (
            <tr className="report-totals">
              {dataset.columns.map((c) => (
                <td key={c.key} className={`${PRINT_ALIGN[c.align ?? 'start']}${c.mono ? ' num' : ''}`}>
                  {dataset.totals?.[c.key] ?? ''}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </PrintSheet>
  );
}
