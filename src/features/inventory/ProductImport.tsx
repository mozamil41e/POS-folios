import { useState } from 'react';
import { FileSpreadsheet, Upload, X } from 'lucide-react';
import type { Language } from '../../../shared/types';
import { IMPORT_MAX_ROWS, importTemplateCsv, type ImportFileProblem, type ImportReport } from '../../../shared/schemas/product-import';
import { reasonText } from '../../api-errors';
import { MODAL_PANEL, Modal, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../ui';
import { inventoryMessages } from './messages';

/**
 * Product import from CSV (R2.4a): choose a file, see a preview with every
 * problem (row, column, reason), then import all rows at once. The server
 * checks everything; this screen only reads the file and shows the report.
 */

/**
 * Excel saves "CSV UTF-8" or, in Arabic Windows, plain "CSV" in the Windows-1256
 * code page. Decode strict UTF-8 first and fall back to Windows-1256.
 */
export function decodeCsvBytes(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1256').decode(bytes);
  }
}

/** Downloads the empty template (Arabic headings, UTF-8 with BOM for Excel). */
export function downloadImportTemplate(): void {
  const blob = new Blob([importTemplateCsv()], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'rahmapoint-products-template.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function fileProblemText(problem: ImportFileProblem, t: (typeof inventoryMessages)['ar']): string {
  switch (problem.code) {
    case 'EMPTY_FILE':
      return t.emptyFile;
    case 'MISSING_COLUMNS':
      return t.missingColumns(problem.columns);
    case 'TOO_MANY_ROWS':
      return t.tooManyRows(problem.found, problem.max);
  }
}

interface ProductImportProps {
  lang: Language;
  /** Server preview (dry run); null when the request failed (already notified). */
  onPreview: (csv: string) => Promise<ImportReport | null>;
  /** Server import; resolves with the report, or null when it failed. */
  onImport: (csv: string) => Promise<ImportReport | null>;
  onClose: () => void;
}

export function ProductImport({ lang, onPreview, onImport, onClose }: ProductImportProps) {
  const t = inventoryMessages[lang];
  const [fileName, setFileName] = useState('');
  const [csv, setCsv] = useState('');
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);

  const problems = report ? report.fileProblems.length + report.rowProblems.length : 0;
  const canImport = Boolean(report && problems === 0 && report.validRows > 0 && !busy);

  const handleFile = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true);
    setReport(null);
    try {
      const text = decodeCsvBytes(await file.arrayBuffer());
      setFileName(file.name);
      setCsv(text);
      setReport(await onPreview(text));
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    if (!canImport) return;
    setBusy(true);
    try {
      const done = await onImport(csv);
      if (done && done.imported > 0) onClose();
      else if (done) setReport(done);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <div className={`${MODAL_PANEL} max-w-3xl text-xs`}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t.importTitle}</h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <ol className="list-decimal ps-5 space-y-1 text-slate-600 dark:text-slate-300 leading-relaxed">
          <li>
            {t.importStep1}
            <button type="button" onClick={downloadImportTemplate} className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold hover:underline">
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              {t.downloadTemplate}
            </button>
          </li>
          <li>{t.importStep2(IMPORT_MAX_ROWS)}</li>
          <li>{t.importStep3}</li>
        </ol>

        <label className="flex items-center gap-2 min-h-12 px-4 py-3 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 cursor-pointer hover:border-emerald-600">
          <Upload className="w-4 h-4 text-emerald-700" aria-hidden="true" />
          <span className="font-semibold">{fileName || t.chooseFile}</span>
          <input type="file" accept=".csv,text/csv" className="sr-only" aria-label={t.csvFile} disabled={busy} onChange={(e) => void handleFile(e.target.files?.[0])} />
        </label>

        {busy && <p className="text-slate-500">{t.checking}</p>}

        {report && (
          <div className="space-y-3">
            <p role="status" className="font-semibold">
              {t.reportSummary(report.totalRows, report.validRows, problems)}
            </p>

            {report.fileProblems.map((p) => (
              <p key={p.code} role="alert" className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300">
                {fileProblemText(p, t)}
              </p>
            ))}

            {report.newCategories.length > 0 && (
              <p className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300">{t.newCategories(report.newCategories)}</p>
            )}

            {report.rowProblems.length > 0 && (
              <div className="max-h-72 overflow-y-auto overscroll-contain border border-red-200 dark:border-red-900 rounded-lg">
                <table className="w-full">
                  <thead className="bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300">
                    <tr>
                      <th className="py-2 px-3 text-start">{t.colRow}</th>
                      <th className="py-2 px-3 text-start">{t.colColumn}</th>
                      <th className="py-2 px-3 text-start">{t.colProblem}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-red-100 dark:divide-red-900/60">
                    {report.rowProblems.map((p) => (
                      <tr key={`${p.row}-${p.field}`}>
                        <td className="py-1.5 px-3 font-mono">{p.row}</td>
                        <td className="py-1.5 px-3">{p.column}</td>
                        <td className="py-1.5 px-3">{reasonText(p.reason, lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="button" disabled={!canImport} onClick={() => void handleImport()} className={PRIMARY_BUTTON}>
            {t.importCount(report?.validRows ?? 0)}
          </button>
        </div>
      </div>
    </Modal>
  );
}
