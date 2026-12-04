import type { ReactNode } from 'react';
import type { Language } from '../../shared/types';
import { TablePagination, useTablePagination } from '../components/TablePagination';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'start' | 'center' | 'end';
  /** Extra classes for this column's cells (e.g. font-mono). */
  className?: string;
}

const ALIGN = { start: 'text-start', center: 'text-center', end: 'text-end' } as const;

/**
 * The list table of the screens (R4.4): header, rows, the "nothing here"
 * line, and pages of the size the settings choose (TablePagination). The
 * screens move to it as they are split in R4.6.
 */
export function DataTable<T>({
  lang,
  columns,
  rows,
  rowKey,
  emptyText,
  pageSize,
  resetKey,
  caption,
  toolbar,
  paging,
}: {
  lang: Language;
  columns: ReadonlyArray<Column<T>>;
  rows: readonly T[];
  rowKey: (row: T) => string | number;
  emptyText: string;
  /** Rows per page; none: every row on one page. */
  pageSize?: number;
  /** Back to the first page when it changes (the search and the filters). */
  resetKey?: string;
  /** What the table lists, for screen readers. */
  caption?: string;
  /** Search and filters, in the same card above the table. */
  toolbar?: ReactNode;
  /**
   * The rows are one page the server cut (with pageSize): which page it is and
   * how many rows there are in all (the ledger, owner 2026-12-05).
   */
  paging?: { page: number; total: number; onPage: (page: number) => void };
}) {
  const pages = useTablePagination([...rows], pageSize ?? Math.max(rows.length, 1), resetKey);
  const shown = pageSize && !paging ? pages.pagedItems : rows;
  const size = pages.pageSize;
  const pager = paging
    ? {
        currentPage: paging.page,
        totalPages: Math.max(1, Math.ceil(paging.total / size)),
        totalItems: paging.total,
        startItem: paging.total === 0 ? 0 : (paging.page - 1) * size + 1,
        endItem: Math.min(paging.total, (paging.page - 1) * size + rows.length),
        onPageChange: paging.onPage,
      }
    : { ...pages, onPageChange: pages.setPage };
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      {toolbar && <div className="p-4 border-b border-slate-100 dark:border-slate-800">{toolbar}</div>}
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className="bg-slate-50 dark:bg-slate-950/40 text-slate-500 dark:text-slate-400">
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={`px-4 py-2.5 font-semibold ${ALIGN[c.align ?? 'start']}`}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {shown.map((row) => (
              <tr key={rowKey(row)} className="hover:bg-slate-50/60 dark:hover:bg-slate-950/30">
                {columns.map((c) => (
                  <td key={c.key} className={`px-4 py-2.5 text-slate-700 dark:text-slate-300 ${ALIGN[c.align ?? 'start']} ${c.className ?? ''}`}>
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <div className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">{emptyText}</div>}
      </div>
      {pageSize !== undefined && (
        <TablePagination
          lang={lang}
          currentPage={pager.currentPage}
          totalPages={pager.totalPages}
          totalItems={pager.totalItems}
          startItem={pager.startItem}
          endItem={pager.endItem}
          onPageChange={pager.onPageChange}
        />
      )}
    </div>
  );
}
