import { useMemo, useState } from 'react';
import { Pencil } from 'lucide-react';
import type { Customer, Invoice } from '../../../shared/types';
import { formatMoney } from '../../i18n';
import { useLang, useT } from '../../i18n-context';
import { DataTable, ICON_BUTTON, SearchInput, type Column } from '../../ui';
import { customerRows, type CustomerRow } from './figures';
import { useSalesWords } from './messages';

interface CustomersTabProps {
  customers: Customer[];
  invoices: Invoice[];
  pageSize: number;
  /** customers.manage */
  canEdit: boolean;
  onEdit: (customer: Customer) => void;
}

/** The customers with their sales count and what they bought, net of returns. */
export function CustomersTab({ customers, invoices, pageSize, canEdit, onEdit }: CustomersTabProps) {
  const t = useSalesWords();
  const common = useT();
  const lang = useLang();
  const isAr = lang === 'ar';
  const [search, setSearch] = useState('');
  const rows = useMemo(() => customerRows(customers, invoices, search), [customers, invoices, search]);

  const columns: Column<CustomerRow>[] = [
    {
      key: 'name',
      header: t.colCustomerName,
      cell: (c) => (
        <>
          <div className="font-semibold text-slate-900 dark:text-white">{isAr ? c.name_ar : c.name_en}</div>
          {c.cr_number && <div className="text-[11px] font-mono text-slate-400">CR: {c.cr_number}</div>}
        </>
      ),
    },
    { key: 'vat', header: t.colVatNumber, className: 'font-mono tabular-nums', cell: (c) => c.vat_number || '—' },
    {
      key: 'contact',
      header: t.colPhoneAddress,
      cell: (c) => (
        <>
          <div className="font-mono tabular-nums">{c.phone || '—'}</div>
          {c.address_ar && <div className="text-[11px] text-slate-400 truncate max-w-xs">{c.address_ar}</div>}
        </>
      ),
    },
    { key: 'orders', header: t.colOrders, align: 'center', className: 'font-mono tabular-nums', cell: (c) => c.count },
    {
      key: 'total',
      header: t.colTotalSpent,
      align: 'end',
      className: 'font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400',
      cell: (c) => formatMoney(c.netTotal, lang),
    },
    ...(canEdit
      ? [
          {
            key: 'actions',
            header: common.actionsCol,
            align: 'end' as const,
            cell: (c: CustomerRow) => (
              <button
                type="button"
                onClick={() => onEdit(c)}
                className={`${ICON_BUTTON} gap-1 px-2.5 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap`}
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                {common.editAction}
              </button>
            ),
          },
        ]
      : []),
  ];

  return (
    <DataTable
      lang={lang}
      columns={columns}
      rows={rows}
      rowKey={(c) => c.id}
      emptyText={t.noCustomers}
      pageSize={pageSize}
      resetKey={search}
      caption={t.customersTab}
      toolbar={<SearchInput value={search} onChange={setSearch} placeholder={t.customerSearch} className="max-w-sm" />}
    />
  );
}
