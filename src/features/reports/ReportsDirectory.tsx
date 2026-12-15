import { ChevronDown } from 'lucide-react';
import type { Language } from '../../../shared/types';
import type { ReportCategoryId, ReportId } from './dataset';
import { reportsMessages } from './messages';
import { REPORT_GROUPS } from './report-catalog';

interface ReportsDirectoryProps {
  lang: Language;
  open: Record<ReportCategoryId, boolean>;
  onToggle: (group: ReportCategoryId) => void;
  onOpenReport: (report: ReportId) => void;
}

/** The reports screen's directory: a group per card, opened or closed, with a button per report. */
export function ReportsDirectory({ lang, open, onToggle, onOpenReport }: ReportsDirectoryProps) {
  const w = reportsMessages[lang];
  return (
    <div className="space-y-3">
      {REPORT_GROUPS.map((cat) => {
        const isOpen = open[cat.id];
        const Icon = cat.icon;
        const hasOddCount = cat.reports.length % 2 === 1;
        return (
          <section
            key={cat.id}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
          >
            <button
              type="button"
              onClick={() => onToggle(cat.id)}
              aria-expanded={isOpen}
              className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-start hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
            >
              <div className="flex items-center gap-3.5">
                <span
                  className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${cat.iconBg}`}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {w.groups[cat.id]}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {w.reportCount(cat.reports.length)}
                  </div>
                </div>
              </div>

              <ChevronDown
                className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                  isOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isOpen && (
              <div className="px-5 pb-5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {cat.reports.map((report, idx) => {
                    const isCenteredLast = hasOddCount && idx === cat.reports.length - 1;
                    return (
                      <button
                        key={report}
                        type="button"
                        onClick={() => onOpenReport(report)}
                        className={`w-full py-3.5 px-4 rounded-lg bg-slate-50 hover:bg-emerald-50/70 dark:bg-slate-950/70 dark:hover:bg-emerald-950/30 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-600/40 text-sm font-semibold text-slate-800 dark:text-slate-100 text-center transition-colors ${
                          isCenteredLast ? 'md:col-span-2 md:w-[calc(50%-0.375rem)] md:mx-auto' : ''
                        }`}
                      >
                        {w.reports[report]}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
