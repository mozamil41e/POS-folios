import { Search } from 'lucide-react';
import { riyadhDate, riyadhToday } from '../../../shared/dates';
import type { Language, Product } from '../../../shared/types';
import type { ReportDataset } from './dataset';
import { reportsMessages } from './messages';
import type { StockKindFilter } from './stock-report-tables';

/** What the reports show: the period (Riyadh days, empty for no end), the search and the filters. */
export interface ReportFilterState {
  fromDate: string;
  toDate: string;
  search: string;
  selectedProductId: string;
  expiryDaysFilter: number;
  kindFilter: StockKindFilter;
}

export type PeriodPreset = 'all' | 'today' | 'week' | 'month';

/** The period a preset button gives, in Riyadh days: the 7 days end today. */
export function presetPeriod(preset: PeriodPreset): Pick<ReportFilterState, 'fromDate' | 'toDate'> {
  const now = new Date();
  const todayStr = riyadhToday();
  if (preset === 'all') return { fromDate: '', toDate: '' };
  if (preset === 'today') return { fromDate: todayStr, toDate: todayStr };
  if (preset === 'week') return { fromDate: riyadhDate(new Date(now.getTime() - 6 * 86_400_000)), toDate: todayStr };
  return { fromDate: `${todayStr.slice(0, 7)}-01`, toDate: todayStr };
}

interface ReportFiltersProps {
  lang: Language;
  dataset: ReportDataset;
  products: Product[];
  filters: ReportFilterState;
  onChange: (change: Partial<ReportFilterState>) => void;
}

/** The filters a report has: its period, product, kind or expiry, and its search. Nothing when it has none. */
export function ReportFilters({ lang, dataset, products, filters, onChange }: ReportFiltersProps) {
  const isAr = lang === 'ar';
  const w = reportsMessages[lang];
  if (!(dataset.supportsDateFilter || dataset.supportsSearch || dataset.supportsProductFilter || dataset.supportsExpiryFilter || dataset.supportsKindFilter)) {
    return null;
  }
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {dataset.supportsDateFilter && (
          <>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 dark:text-slate-400">
                {w.from}
              </span>
              <input
                type="date"
                value={filters.fromDate}
                onChange={(e) => onChange({ fromDate: e.target.value })}
                className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 dark:text-slate-400">
                {w.to}
              </span>
              <input
                type="date"
                value={filters.toDate}
                onChange={(e) => onChange({ toDate: e.target.value })}
                className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(
                [
                  ['all', w.presetAll],
                  ['today', w.presetToday],
                  ['week', w.presetWeek],
                  ['month', w.presetMonth],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onChange(presetPeriod(key))}
                  className="px-2.5 py-1 text-[11px] font-medium rounded-md text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-900 whitespace-nowrap"
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}

        {dataset.supportsProductFilter && (
          <select
            value={filters.selectedProductId}
            onChange={(e) => onChange({ selectedProductId: e.target.value })}
            className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg max-w-xs"
          >
            <option value="all">{w.allProducts}</option>
            {products.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {isAr ? p.name_ar : p.name_en} ({p.sku})
              </option>
            ))}
          </select>
        )}

        {dataset.supportsKindFilter && (
          <div role="group" aria-label={w.productKind} className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(
              [
                ['all', w.kindAll],
                ['stocked', w.kindStocked],
                ['raw', w.kindRaw],
                ['prepared', w.kindPrepared],
              ] as Array<[StockKindFilter, string]>
            ).map(([kind, label]) => (
              <button
                key={kind}
                type="button"
                aria-pressed={filters.kindFilter === kind}
                onClick={() => onChange({ kindFilter: kind })}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap transition-colors ${
                  filters.kindFilter === kind
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {dataset.supportsExpiryFilter && (
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(
              [
                [30, w.within30],
                [60, w.within60],
                [90, w.within90],
                [3650, w.allExpiries],
              ] as Array<[number, string]>
            ).map(([days, label]) => (
              <button
                key={days}
                type="button"
                onClick={() => onChange({ expiryDaysFilter: days })}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap transition-colors ${
                  filters.expiryDaysFilter === days
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {dataset.supportsSearch && (
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => onChange({ search: e.target.value })}
            placeholder={w.searchRows}
            className="w-full ps-9 pe-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/30"
          />
        </div>
      )}
    </div>
  );
}
