import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuthUser, Language, OrganizationSettings, Product, Unit } from '../../../shared/types';
import { holdsStock } from '../../../shared/constants';
import { canViewCost, hasPermission } from '../../../shared/permissions';
import { riyadhDateTime, riyadhToday } from '../../../shared/dates';
import type { ReportQuery } from '../../../shared/schemas/reports';
import { WasteModal } from '../inventory/WasteModal';
import type { WastePayload } from '../inventory/types';
import { useTablePagination } from '../../components/TablePagination';
import { usePrintSheet } from '../../ui/PrintSheet';
import { saveFile } from '../../download';
import { datasetCsv, type ReportCategoryId, type ReportDataset, type ReportId } from './dataset';
import {
  SERVER_REPORT_PATHS,
  emptyServerReport,
  fetchServerReport,
  isServerReport,
  serverReportDataset,
  type LoadReport,
  type ServerReportView,
} from './server-reports';
import { reportsMessages } from './messages';
import { OPEN_FROM_START } from './report-catalog';
import { stockReportDataset } from './stock-report-tables';
import { ReportsDirectory } from './ReportsDirectory';
import { ReportHeader } from './ReportHeader';
import { ReportFilters, type ReportFilterState } from './ReportFilters';
import { ReportTable } from './ReportTable';
import { ReportPrintSheet } from './ReportPrintSheet';
import { VoucherFormModal } from './VoucherFormModal';
import { useVoucherForm, type VoucherPayload } from './useVoucherForm';

interface ReportsCenterViewProps {
  lang: Language;
  /** Voucher and wastage buttons follow this user's permissions. */
  currentUser: AuthUser;
  settings: OrganizationSettings;
  products: Product[];
  onCreateVoucher: (payload: VoucherPayload) => Promise<boolean>;
  /** Vouchers are voided with a reason, never deleted (R1.8). */
  onVoidVoucher: (id: number, reason: string) => Promise<boolean>;
  /** Stock thrown away with its reason (owner, 2026-12-14, stage C): the wastage report's button. */
  onRecordWaste: (payload: WastePayload) => Promise<boolean>;
  /** Units of measure, for the waste window's quantity (decimals for a weight or a volume). */
  units?: Unit[];
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  /** Every report but the three about the stock as it is now, computed by the server over every document of the period (R6.1b–e). */
  onLoadReport: LoadReport;
}

/**
 * The reports screen (split into src/features/reports/ in R6.3b, 2026-12-15):
 * the directory, then one report with its filters, figures, buttons and
 * print sheet. Its parts are beside it; their words are in messages.ts.
 */
export function ReportsCenterView({
  lang,
  currentUser,
  settings,
  products,
  onCreateVoucher,
  onVoidVoucher,
  onRecordWaste,
  units = [],
  onNotify,
  onLoadReport,
}: ReportsCenterViewProps) {
  const w = reportsMessages[lang];
  // reports.view can read every report; the write buttons need the route's own key.
  const canManageVouchers = hasPermission(currentUser, 'vouchers.manage');
  const canRecordWastage = hasPermission(currentUser, 'inventory.adjust');

  const [openCategories, setOpenCategories] = useState<Record<ReportCategoryId, boolean>>(OPEN_FROM_START);
  const [activeReport, setActiveReport] = useState<ReportId | null>(null);
  // The reports open on this month, Riyadh days (owner, 2026-12-05): "all
  // periods" reads every document since R6.1b, seconds once there are years of them.
  const [filters, setFilters] = useState<ReportFilterState>(() => ({
    fromDate: `${riyadhToday().slice(0, 7)}-01`,
    toDate: riyadhToday(),
    search: '',
    selectedProductId: 'all',
    expiryDaysFilter: 90,
    kindFilter: 'all',
  }));
  const changeFilters = (change: Partial<ReportFilterState>) => setFilters((prev) => ({ ...prev, ...change }));
  const { fromDate, toDate, search, selectedProductId, expiryDaysFilter, kindFilter } = filters;
  const [showWastageModal, setShowWastageModal] = useState(false);
  // When the print was asked: the paper of a report without a period is as of then.
  const [printedAt, setPrintedAt] = useState('');

  // The sales, returns, purchases, vouchers and stock movement reports come
  // from the server, over every document of the period (R6.1b/c/d, owner
  // 2026-12-05); the three about the stock as it is now from the products the
  // workspace loads (stock-report-tables.ts).
  const serverPath = activeReport && isServerReport(activeReport) ? SERVER_REPORT_PATHS[activeReport] : null;
  const badRange = Boolean(fromDate && toDate && fromDate > toDate);
  // An item's operations, and the purchased items, are about one product when one is chosen.
  const productId = (serverPath === 'stock-movements' || serverPath === 'purchase-items') && selectedProductId !== 'all' ? Number(selectedProductId) : null;
  const serverReport = useQuery({
    queryKey: ['report', serverPath, fromDate, toDate, productId],
    queryFn: () => {
      const period: ReportQuery = {
        ...(fromDate ? { from: fromDate } : {}),
        ...(toDate ? { to: toDate } : {}),
        ...(productId ? { productId } : {}),
      };
      return serverPath ? fetchServerReport(serverPath, period, onLoadReport) : Promise.resolve(null);
    },
    enabled: serverPath !== null && !badRange,
  });
  const serverData = serverReport.data;
  // A voucher added or voided, or a write-off recorded, here changes the server's figures: ask them again
  // (the reports and the sales summary above them, which counts the vouchers too).
  const queryClient = useQueryClient();
  const refreshServerFigures = () => {
    void queryClient.invalidateQueries({ queryKey: ['report'] });
    void queryClient.invalidateQueries({ queryKey: ['sales-summary'] });
  };
  const serverPending = serverReport.isPending;
  const voucher = useVoucherForm(onCreateVoucher, refreshServerFigures);

  const dataset = useMemo((): ReportDataset | null => {
    if (!activeReport) return null;
    if (isServerReport(activeReport)) {
      const view: ServerReportView = serverData ?? emptyServerReport(SERVER_REPORT_PATHS[activeReport]);
      const state = badRange ? 'bad-range' : serverData ? 'ready' : serverPending ? 'loading' : 'failed';
      return serverReportDataset(view, state, lang);
    }
    return stockReportDataset(activeReport, products, { kind: kindFilter, expiryDays: expiryDaysFilter }, lang);
  }, [activeReport, badRange, expiryDaysFilter, kindFilter, lang, products, serverData, serverPending]);

  const filteredRows = useMemo(() => {
    if (!dataset) return [];
    const q = search.trim().toLowerCase();
    if (!q) return dataset.rows;
    return dataset.rows.filter((r) => r.searchBlob.toLowerCase().includes(q));
  }, [dataset, search]);

  // What the report shows now: its rows, its page and its print sheet follow it.
  const reportViewKey = `${activeReport ?? ''}|${fromDate}|${toDate}|${search}|${selectedProductId}|${expiryDaysFilter}|${kindFilter}`;
  const pagination = useTablePagination(filteredRows, settings.table_page_size || 10, reportViewKey);
  // The report prints from its sheet, as the receipt does (R4.6g): every row, on any printer.
  const reportSheet = usePrintSheet(reportViewKey);

  const handleExportCsv = () => {
    if (!dataset) return;
    // The shared writer (R6.4): safe from formulas, amounts and dates raw.
    const blob = new Blob([datasetCsv(dataset, filteredRows)], { type: 'text/csv;charset=utf-8' });
    saveFile(blob, `rahmapoint-${activeReport ?? 'report'}-${riyadhToday()}.csv`);
    onNotify(w.exported);
  };

  const periodLabel = fromDate || toDate ? `${fromDate || '...'} → ${toDate || '...'}` : w.allDates;

  const handleVoidVoucher = (id: number) => {
    // Simple prompt for now; a proper dialog comes with the UI kit (R4).
    const reason = window.prompt(w.voidReasonPrompt);
    if (reason === null) return;
    if (reason.trim().length < 3) {
      onNotify(w.voidReasonShort, 'error');
      return;
    }
    void onVoidVoucher(id, reason.trim()).then((ok) => {
      if (ok) refreshServerFigures();
    });
  };

  if (!activeReport || !dataset) {
    return (
      <ReportsDirectory
        lang={lang}
        open={openCategories}
        onToggle={(group) => setOpenCategories((prev) => ({ ...prev, [group]: !prev[group] }))}
        onOpenReport={(report) => {
          changeFilters({ search: '' });
          setActiveReport(report);
        }}
      />
    );
  }

  // Voucher create/void need vouchers.manage, not just reports.view.
  const showVoucherActions = dataset.supportsVoucherCreate && canManageVouchers;

  return (
    <div className="space-y-4">
      <ReportHeader
        lang={lang}
        dataset={dataset}
        showVoucherButton={showVoucherActions}
        showWasteButton={Boolean(dataset.supportsWastageCreate) && canRecordWastage}
        printing={reportSheet.preparing}
        onBack={() => setActiveReport(null)}
        onNewVoucher={voucher.open}
        onRecordWaste={() => setShowWastageModal(true)}
        onExport={handleExportCsv}
        onPrint={() => {
          setPrintedAt(riyadhDateTime(new Date().toISOString()));
          reportSheet.print();
        }}
      />
      <ReportFilters lang={lang} dataset={dataset} products={products} filters={filters} onChange={changeFilters} />
      <ReportTable
        lang={lang}
        dataset={dataset}
        rows={filteredRows}
        pagination={pagination}
        showVoidColumn={showVoucherActions}
        onVoidVoucher={handleVoidVoucher}
      />
      {voucher.isOpen && <VoucherFormModal lang={lang} voucher={voucher} />}
      {showWastageModal && (
        <WasteModal
          products={products.filter(holdsStock)}
          units={units}
          canViewCost={canViewCost(currentUser)}
          onSubmit={async (payload) => {
            const ok = await onRecordWaste(payload);
            // A write-off recorded here changes the server's figures: ask them again.
            if (ok) refreshServerFigures();
            return ok;
          }}
          onClose={() => setShowWastageModal(false)}
        />
      )}
      <ReportPrintSheet control={reportSheet} lang={lang} settings={settings} dataset={dataset} rows={filteredRows} periodLabel={periodLabel} printedAt={printedAt} />
    </div>
  );
}
