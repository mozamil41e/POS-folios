import { Ban } from 'lucide-react';
import type { Language } from '../../../shared/types';
import { TablePagination, type useTablePagination } from '../../components/TablePagination';
import type { ReportDataset, ReportRow } from './dataset';
import { reportsMessages } from './messages';

interface ReportTableProps {
  lang: Language;
  dataset: ReportDataset;
  /** The rows the search keeps: the totals show only when there is one. */
  rows: ReportRow[];
  pagination: ReturnType<typeof useTablePagination<ReportRow>>;
  /** The void column: a voucher report, for a user who may manage vouchers. */
  showVoidColumn: boolean;
  onVoidVoucher: (id: number) => void;
}

/** A report's figures: its notice, its indicators, then its table with the totals and the pages. */
export function ReportTable({ lang, dataset, rows, pagination, showVoidColumn, onVoidVoucher }: ReportTableProps) {
  const w = reportsMessages[lang];
  return (
    <>
      {dataset.notice && (
        <p
          role="status"
          className={`text-xs font-medium rounded-lg px-3 py-2 border ${
            dataset.notice.tone === 'warning'
              ? 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900'
              : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          {dataset.notice.text}
        </p>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {dataset.kpis.map((kpi, idx) => {
          const valColor =
            kpi.tone === 'emerald'
              ? 'text-emerald-700 dark:text-emerald-400'
              : kpi.tone === 'amber'
              ? 'text-amber-700 dark:text-amber-400'
              : kpi.tone === 'red'
              ? 'text-red-700 dark:text-red-400'
              : 'text-slate-900 dark:text-white';
          return (
            <div
              key={idx}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</div>
              <div className={`text-lg font-bold font-mono tabular-nums mt-1 ${valColor}`}>
                {kpi.value}
              </div>
            </div>
          );
        })}
      </div>

      {/* Report Data Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-xs text-start">
          <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
            <tr>
              {dataset.columns.map((col) => (
                <th
                  key={col.key}
                  className={`py-3 px-4 font-semibold whitespace-nowrap ${
                    col.align === 'end'
                      ? 'text-end'
                      : col.align === 'center'
                      ? 'text-center'
                      : 'text-start'
                  }`}
                >
                  {col.label}
                </th>
              ))}
              {showVoidColumn && (
                <th className="py-3 px-4 text-end font-semibold whitespace-nowrap">
                  {w.voidColumn}
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {pagination.pagedItems.length === 0 ? (
              <tr>
                <td
                  colSpan={dataset.columns.length + (showVoidColumn ? 1 : 0)}
                  className="py-10 text-center text-slate-400"
                >
                  {w.noRows}
                </td>
              </tr>
            ) : (
              pagination.pagedItems.map((row) => (
                <tr
                  key={row.id}
                  className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  {dataset.columns.map((col, cIdx) => {
                    const isLastCol = cIdx === dataset.columns.length - 1;
                    const toneClass =
                      isLastCol && row.tone === 'positive'
                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                        : isLastCol && row.tone === 'negative'
                        ? 'text-red-700 dark:text-red-400 font-semibold'
                        : isLastCol && row.tone === 'warning'
                        ? 'text-amber-700 dark:text-amber-400 font-semibold'
                        : 'text-slate-800 dark:text-slate-200';

                    return (
                      <td
                        key={col.key}
                        className={`py-3 px-4 ${
                          col.align === 'end'
                            ? 'text-end'
                            : col.align === 'center'
                            ? 'text-center'
                            : 'text-start'
                        } ${col.mono ? 'font-mono tabular-nums' : ''} ${toneClass}`}
                      >
                        {row.cells[col.key] ?? '—'}
                      </td>
                    );
                  })}
                  {showVoidColumn && (
                    <td className="py-3 px-4 text-end">
                      {row.voucherId ? (
                        <button
                          type="button"
                          onClick={() => onVoidVoucher(row.voucherId!)}
                          title={w.voidVoucher}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <span className="text-slate-300 dark:text-slate-700">—</span>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
          {dataset.totals && rows.length > 0 && (
            <tfoot className="bg-slate-50 dark:bg-slate-950/80 border-t-2 border-slate-200 dark:border-slate-800 font-bold text-slate-900 dark:text-white">
              <tr>
                {dataset.columns.map((col) => (
                  <td
                    key={col.key}
                    className={`py-3 px-4 ${
                      col.align === 'end'
                        ? 'text-end'
                        : col.align === 'center'
                        ? 'text-center'
                        : 'text-start'
                    } ${col.mono ? 'font-mono tabular-nums' : ''}`}
                  >
                    {dataset.totals?.[col.key] ?? ''}
                  </td>
                ))}
                {showVoidColumn && <td />}
              </tr>
            </tfoot>
          )}
        </table>

        <TablePagination
          lang={lang}
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          totalItems={pagination.totalItems}
          startItem={pagination.startItem}
          endItem={pagination.endItem}
          onPageChange={pagination.setPage}
        />
      </div>
    </>
  );
}
