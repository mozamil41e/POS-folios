import type { Purchase, Supplier } from '../../../shared/types';
import { formatMoney } from '../../i18n';
import { useLang } from '../../i18n-context';
import { DataTable, type Column } from '../../ui';
import { usePurchasesWords } from './messages';

/** The suppliers, each with what it supplied in all. */
export function SuppliersTab({ suppliers, purchases, pageSize }: { suppliers: Supplier[]; purchases: Purchase[]; pageSize: number }) {
  const t = usePurchasesWords();
  const lang = useLang();
  const isAr = lang === 'ar';
  const supplied = (s: Supplier) => purchases.filter((p) => p.supplier_id === s.id).reduce((sum, p) => sum + p.grand_total, 0);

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
      cell: (s) => formatMoney(supplied(s), lang),
    },
  ];

  return <DataTable lang={lang} columns={columns} rows={suppliers} rowKey={(s) => s.id} emptyText={t.noSuppliers} pageSize={pageSize} caption={t.suppliersTab} />;
}
