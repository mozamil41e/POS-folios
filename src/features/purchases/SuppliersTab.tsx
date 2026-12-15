import { useQuery } from '@tanstack/react-query';
import type { Supplier, SupplierPurchaseTotals } from '../../../shared/types';
import { formatMoney } from '../../i18n';
import { useLang } from '../../i18n-context';
import { DataTable, type Column } from '../../ui';
import { usePurchasesWords } from './messages';
import { PURCHASE_KEYS } from './usePurchaseList';

/**
 * The suppliers, each with what it supplied in all and what is still owed to
 * it, over every active invoice (owner, 2026-12-15: computed by the server,
 * not from the latest 100 the workspace holds). A supplier without invoices
 * shows 0; until the totals come (or when they failed) a dash.
 */
export function SuppliersTab({
  suppliers,
  pageSize,
  onLoadTotals,
}: {
  suppliers: Supplier[];
  pageSize: number;
  onLoadTotals: () => Promise<SupplierPurchaseTotals[] | null>;
}) {
  const t = usePurchasesWords();
  const lang = useLang();
  const isAr = lang === 'ar';
  const totals = useQuery({ queryKey: PURCHASE_KEYS.bySupplier, queryFn: onLoadTotals });
  const bySupplier = totals.data ? new Map(totals.data.map((s) => [s.supplier_id, s])) : null;
  const amount = (s: Supplier, pick: (row: SupplierPurchaseTotals) => number) => {
    if (!bySupplier) return '—';
    const row = bySupplier.get(s.id);
    return formatMoney(row ? pick(row) : 0, lang);
  };

  const columns: Column<Supplier>[] = [
    {
      key: 'name',
      header: t.colSupplierName,
      cell: (s) => (
        <>
          <div className="font-semibold text-slate-900 dark:text-white">{isAr ? s.name_ar : s.name_en}</div>
          <div className="text-[11px] text-slate-400">{s.email}</div>
        </>
      ),
    },
    { key: 'vat', header: t.colVatNumber, className: 'font-mono tabular-nums', cell: (s) => s.vat_number || '—' },
    { key: 'cr', header: t.colCrNumber, className: 'font-mono tabular-nums', cell: (s) => s.cr_number || '—' },
    { key: 'phone', header: t.colPhone, className: 'font-mono tabular-nums', cell: (s) => s.phone || '—' },
    { key: 'address', header: t.colAddress, cell: (s) => s.address_ar || '—' },
    {
      key: 'supplied',
      header: t.colSupplied,
      align: 'end',
      className: 'font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400',
      cell: (s) => amount(s, (row) => row.total),
    },
    {
      key: 'due',
      header: t.colSupplierDue,
      align: 'end',
      className: 'font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400',
      cell: (s) => amount(s, (row) => row.due),
    },
  ];

  return <DataTable lang={lang} columns={columns} rows={suppliers} rowKey={(s) => s.id} emptyText={t.noSuppliers} pageSize={pageSize} caption={t.suppliersTab} />;
}
