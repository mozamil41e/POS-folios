import type { StockMovement } from '../../../shared/types';
import { formatDateTime } from '../../i18n';
import { useLang, useT } from '../../i18n-context';
import { DataTable, type Column } from '../../ui';
import { wasteReasonName } from '../../waste';
import { useInventoryWords } from './messages';

/** The stock ledger: every sale, purchase, return, adjustment, production and waste (with its reason), newest first. */
export function MovementsTab({ movements, pageSize }: { movements: StockMovement[]; pageSize: number }) {
  const t = useInventoryWords();
  const common = useT();
  const lang = useLang();
  const isAr = lang === 'ar';
  const kind: Record<StockMovement['type'], string> = {
    sale: t.moveSale,
    purchase: t.movePurchase,
    return: t.moveReturn,
    adjustment: t.moveAdjustment,
    purchase_void: t.movePurchaseVoid,
    production_out: t.moveProductionOut,
    production_in: t.moveProductionIn,
    production_void: t.moveProductionVoid,
    waste: t.moveWaste,
  };

  const columns: Column<StockMovement>[] = [
    { key: 'date', header: t.colDate, className: 'font-mono tabular-nums text-slate-500', cell: (m) => formatDateTime(m.created_at, lang) },
    {
      key: 'product',
      header: common.productCol,
      cell: (m) => (
        <span className="font-medium text-slate-900 dark:text-white">
          {isAr ? m.product_name_ar : m.product_name_en}
          <span className="text-slate-400 font-mono ms-2">{m.sku}</span>
        </span>
      ),
    },
    { key: 'type', header: t.colType, cell: (m) => (m.type === 'waste' ? `${kind.waste} · ${wasteReasonName(m.waste_reason, lang)}` : kind[m.type]) },
    {
      key: 'delta',
      header: t.colDelta,
      align: 'end',
      cell: (m) => (
        <span className={`font-mono font-bold tabular-nums ${m.qty_delta > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
          {m.qty_delta > 0 ? `+${m.qty_delta}` : m.qty_delta}
        </span>
      ),
    },
    { key: 'balance', header: t.colBalance, align: 'end', className: 'font-mono tabular-nums', cell: (m) => m.balance_after },
    {
      key: 'reference',
      header: t.colReference,
      className: 'font-mono text-slate-500',
      cell: (m) => `${m.reference_no}${m.notes ? ` · ${m.notes}` : ''}`,
    },
  ];

  return (
    <DataTable lang={lang} columns={columns} rows={movements} rowKey={(m) => m.id} emptyText={t.noMovements} pageSize={pageSize} caption={t.movementsTab} />
  );
}
