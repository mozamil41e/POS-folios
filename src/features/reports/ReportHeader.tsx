import { ArrowLeft, ArrowRight, Download, Plus, Printer } from 'lucide-react';
import type { Language } from '../../../shared/types';
import type { ReportDataset } from './dataset';
import { reportsMessages } from './messages';

interface ReportHeaderProps {
  lang: Language;
  dataset: ReportDataset;
  /** The voucher button: a voucher report, for a user who may manage vouchers. */
  showVoucherButton: boolean;
  /** The waste button: the wastage report, for a user who may adjust the stock. */
  showWasteButton: boolean;
  printing: boolean;
  onBack: () => void;
  onNewVoucher: () => void;
  onRecordWaste: () => void;
  onExport: () => void;
  onPrint: () => void;
}

/** A report's head: back to the directory, its title, and its buttons. */
export function ReportHeader({ lang, dataset, showVoucherButton, showWasteButton, printing, onBack, onNewVoucher, onRecordWaste, onExport, onPrint }: ReportHeaderProps) {
  const isAr = lang === 'ar';
  const w = reportsMessages[lang];
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={onBack}
          className="mt-0.5 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          {isAr ? <ArrowRight className="w-3.5 h-3.5" /> : <ArrowLeft className="w-3.5 h-3.5" />}
          {w.allReports}
        </button>
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {dataset.title}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {dataset.subtitle}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {showVoucherButton && (
          <button
            type="button"
            onClick={onNewVoucher}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            {w.newVoucher}
          </button>
        )}
        {showWasteButton && (
          <button
            type="button"
            onClick={onRecordWaste}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-rose-700 hover:bg-rose-800 text-white whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            {w.recordWaste}
          </button>
        )}
        <button
          type="button"
          onClick={onExport}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          {w.exportCsv}
        </button>
        <button
          type="button"
          disabled={printing}
          onClick={onPrint}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 whitespace-nowrap shrink-0"
        >
          <Printer className="w-3.5 h-3.5" />
          {w.printReport}
        </button>
      </div>
    </div>
  );
}
