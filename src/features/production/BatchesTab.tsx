import type { ProductionBatch } from '../../../shared/types';
import { formatDateTime, formatMoney } from '../../i18n';
import { useLang } from '../../i18n-context';
import { DataTable, type Column } from '../../ui';
import { qtyText, unitCostText } from './figures';
import { useProductionWords } from './messages';

interface BatchesTabProps {
  rows: ProductionBatch[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  failed: boolean;
  canViewCost: boolean;
  onPage: (page: number) => void;
  onDetails: (batch: ProductionBatch) => void;
}

/** The batches, newest first, a page at a time from the server. */
export function BatchesTab({ rows, total, page, pageSize, loading, failed, canViewCost, onPage, onDetails }: BatchesTabProps) {
  const t = useProductionWords();
  const lang = useLang();
  const isAr = lang === 'ar';

  const columns: Column<ProductionBatch>[] = [
    {
      key: 'number',
      header: t.colNumber,
      className: 'font-mono',
      cell: (b) => (
        <button
          type="button"
          onClick={() => onDetails(b)}
          className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
        >
          {b.batch_number}
        </button>
      ),
    },
    { key: 'date', header: t.colDate, cell: (b) => formatDateTime(b.created_at, lang) },
    { key: 'product', header: t.colProduct, cell: (b) => (isAr ? b.name_ar : b.name_en || b.name_ar) },
    {
      key: 'qty',
      header: t.colQty,
      align: 'center',
      className: 'font-mono tabular-nums',
      cell: (b) => `${qtyText(b.qty)} ${isAr ? b.unit_ar : b.unit_en || b.unit_ar}`,
    },
    ...(canViewCost
      ? [
          { key: 'unit_cost', header: t.colUnitCost, align: 'end', className: 'font-mono tabular-nums', cell: (b) => unitCostText(b.unit_cost ?? 0, lang) } satisfies Column<ProductionBatch>,
          { key: 'total_cost', header: t.colTotalCost, align: 'end', className: 'font-mono tabular-nums', cell: (b) => formatMoney(b.total_cost ?? 0, lang) } satisfies Column<ProductionBatch>,
        ]
      : []),
    { key: 'by', header: t.colBy, cell: (b) => b.created_by_name ?? '' },
    {
      key: 'status',
      header: t.colStatus,
      align: 'center',
      cell: (b) =>
        b.status === 'void' ? (
          <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-400">{t.statusVoid}</span>
        ) : (
          <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">{t.statusActive}</span>
        ),
    },
  ];

  return (
    <DataTable
      lang={lang}
      caption={t.batchesCaption}
      columns={columns}
      rows={rows}
      rowKey={(b) => b.id}
      emptyText={loading ? t.loading : failed ? t.loadFailed : t.noBatches}
      pageSize={pageSize}
      paging={{ page, total, onPage }}
    />
  );
}
