import { useRef, useState } from 'react';
import { BarChart3, Download, FilePlus2, ReceiptText, UserPlus, Users } from 'lucide-react';
import type { InvoiceFilter } from '../../../shared/schemas/invoice-list';
import type {
  AuthUser,
  Customer,
  CustomerSalesTotals,
  Invoice,
  InvoiceAnalytics,
  InvoiceExport,
  InvoiceSummary,
  Language,
  LedgerInvoice,
  OrganizationSettings,
  Product,
} from '../../../shared/types';
import { isSellable } from '../../../shared/constants';
import { riyadhToday } from '../../../shared/dates';
import { hasPermission } from '../../../shared/permissions';
import { saveFile } from '../../download';
import { formatMoney, translations } from '../../i18n';
import { LanguageContext } from '../../i18n-context';
import { orderTypeWords } from '../../order-type';
import { KpiCard, KpiStrip, PRIMARY_BUTTON, SECONDARY_BUTTON, Tabs, useConfirm } from '../../ui';
import { AnalyticsTab } from './AnalyticsTab';
import { CustomerFormModal } from './CustomerFormModal';
import { CustomersTab } from './CustomersTab';
import { ledgerCsv, type LedgerFilters } from './figures';
import { InvoiceDetailsModal } from './InvoiceDetailsModal';
import { LedgerTab } from './LedgerTab';
import { salesMessages } from './messages';
import { SaleFormModal } from './SaleFormModal';
import type { CustomerPayload, LedgerPage, LedgerQuery, PendingSale, SalePayload } from './types';
import { useLedger } from './useLedger';
import { useSalesFigures } from './useSalesFigures';

export interface SalesViewProps {
  lang: Language;
  /** Sale, return and customer buttons follow this user's permissions. */
  currentUser: AuthUser;
  settings: OrganizationSettings;
  products: Product[];
  customers: Customer[];
  /** The latest invoices the workspace holds: only the newest one's id is used, to ask the server again after a sale. */
  invoices: Invoice[];
  /** A page of the ledger from the server (GET /api/v1/invoices); null after a failure, already reported. */
  onLoadInvoices: (query: LedgerQuery) => Promise<LedgerPage | null>;
  /** Every document the ledger's filters keep, for its CSV file (R6.4, reports.view); null after a failure, already reported. */
  onExportInvoices: (filter: InvoiceFilter) => Promise<InvoiceExport | null>;
  /** The figures above the ledger for its filters, over every document (GET /api/v1/invoices/summary); null after a failure, already reported. */
  onLoadSummary: (filter: InvoiceFilter) => Promise<InvoiceSummary | null>;
  /** The analytics tab for the same filters (GET /api/v1/invoices/analytics); null after a failure, already reported. */
  onLoadAnalytics: (filter: InvoiceFilter) => Promise<InvoiceAnalytics | null>;
  /** Each customer's documents, all of them (GET /api/v1/invoices/by-customer); null after a failure, already reported. */
  onLoadCustomerTotals: () => Promise<CustomerSalesTotals[] | null>;
  onCreateSale: (payload: SalePayload) => Promise<boolean>;
  onCreditNote: (invoiceId: number) => Promise<boolean>;
  onCreateCustomer: (payload: CustomerPayload) => Promise<number>;
  onUpdateCustomer: (id: number, payload: CustomerPayload) => Promise<boolean>;
  onOpenReceipt: (invoice: Invoice) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  /** False for users without cost permission: cost, profit and margin are hidden (D11). */
  canViewCost: boolean;
}

type Section = 'ledger' | 'analytics' | 'customers';

const NO_FILTERS: LedgerFilters = { search: '', period: 'all', type: 'all', payment: 'all' };

/**
 * Sales (R4.6d, split from src/components): the ledger, the analytics, the
 * customers, the back-office sale and the credit note. The screen gives its
 * parts the language it is shown in; their words are salesMessages. The
 * ledger is searched and paged by the server, so it finds any document
 * (owner, 2026-12-05); the figures above it and the analytics add up every
 * document its filters keep, and the customers tab every document of each
 * customer, all computed by the server (owner, 2026-12-15, options 3a 4a).
 */
export function SalesView(props: SalesViewProps) {
  const {
    lang,
    currentUser,
    settings,
    products,
    customers,
    invoices,
    onLoadInvoices,
    onExportInvoices,
    onLoadSummary,
    onLoadAnalytics,
    onLoadCustomerTotals,
    onCreateSale,
    onCreditNote,
    onCreateCustomer,
    onUpdateCustomer,
    onOpenReceipt,
    onNotify,
    canViewCost,
  } = props;
  const t = salesMessages[lang];
  const common = translations[lang];
  const confirm = useConfirm();
  // Same keys the server checks on each route; hidden buttons avoid dead ends.
  const canSell = hasPermission(currentUser, 'pos.access');
  const canDiscount = hasPermission(currentUser, 'pos.discount');
  const canReturn = hasPermission(currentUser, 'sales.return');
  const canManageCustomers = hasPermission(currentUser, 'customers.manage');
  // The ledger's file is for the reports' readers (owner, 2026-12-06), not the cashier.
  const canExport = hasPermission(currentUser, 'reports.view');

  const [section, setSection] = useState<Section>('ledger');
  const [filters, setFilters] = useState<LedgerFilters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [details, setDetails] = useState<LedgerInvoice | null>(null);
  const [saleOpen, setSaleOpen] = useState(false);
  const [saleCustomerId, setSaleCustomerId] = useState<number | ''>('');
  /** The customer form: null closed, { customer: null } a new one. */
  const [customerForm, setCustomerForm] = useState<{ customer: Customer | null } | null>(null);
  const [returningId, setReturningId] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  // R2.5a: the Idempotency-Key of the sale being sent, kept while the same sale is retried.
  const pendingSale = useRef<PendingSale | null>(null);

  const pageSize = settings.table_page_size || 10;
  // A sale or a credit note made here or at the till changes the latest invoice: the page and the figures are asked again.
  const version = invoices[0]?.id ?? 0;
  const ledger = useLedger({ filters, page, pageSize, version, onLoad: onLoadInvoices });
  const figures = useSalesFigures({
    filter: ledger.filter,
    version,
    showAnalytics: section === 'analytics',
    showCustomers: section === 'customers',
    onLoadSummary,
    onLoadAnalytics,
    onLoadCustomerTotals,
  });
  const summary = figures.summary;
  // The profit is null for a user who may not see costs (the server leaves it out).
  const money = (amount: number | null | undefined) => (amount === null || amount === undefined ? '—' : formatMoney(amount, lang));
  const filtered = Object.keys(ledger.filter).length > 0;
  const changeFilters = (next: LedgerFilters) => {
    setFilters(next);
    setPage(1);
  };

  // Every document the filters on screen keep, not only the page (R6.4).
  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const file = await onExportInvoices(ledger.filter);
      if (!file) return;
      if (file.rows.length === 0) {
        onNotify(t.nothingToExport, 'error');
        return;
      }
      const csv = ledgerCsv(file.rows, {
        ...t,
        payment: { cash: common.cash, card: common.card, split: common.split },
        orderType: orderTypeWords(lang),
      });
      saveFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `rahmapoint-sales-${riyadhToday()}.csv`);
      onNotify(file.row_count > file.rows.length ? t.exportCut(file.rows.length, file.row_count) : t.exported(file.rows.length));
    } finally {
      setExporting(false);
    }
  };

  const issueReturn = async (inv: Invoice) => {
    if (returningId !== null) return;
    // A credit note is a permanent financial document: ask first.
    const confirmed = await confirm({
      title: common.creditNoteTitle(inv.invoice_number),
      message: common.creditNoteMessage(formatMoney(inv.grand_total, lang)),
      confirmLabel: common.creditNoteConfirm,
      tone: 'danger',
    });
    if (!confirmed) return;
    setReturningId(inv.id);
    try {
      if (await onCreditNote(inv.id)) setDetails(null);
    } finally {
      setReturningId(null);
    }
  };

  const openSale = () => {
    setSaleCustomerId('');
    setSaleOpen(true);
  };

  return (
    <LanguageContext.Provider value={lang}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{t.title}</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{t.subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start">
            {canExport && (
              <button type="button" onClick={() => void exportCsv()} disabled={exporting} className={`${SECONDARY_BUTTON} whitespace-nowrap`}>
                <Download className="w-4 h-4" aria-hidden="true" />
                {exporting ? t.exporting : t.exportCsv}
              </button>
            )}
            {canManageCustomers && (
              <button type="button" onClick={() => setCustomerForm({ customer: null })} className={`${SECONDARY_BUTTON} whitespace-nowrap`}>
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                {t.newCustomer}
              </button>
            )}
            {canSell && (
              <button type="button" onClick={openSale} className={`${PRIMARY_BUTTON} whitespace-nowrap`}>
                <FilePlus2 className="w-4 h-4" aria-hidden="true" />
                {t.newSale}
              </button>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <KpiStrip columns={canViewCost ? 4 : 3}>
            <KpiCard
              label={t.netSales}
              value={money(summary?.net_sales)}
              sub={summary ? t.salesAndReturns(summary.sales_count, summary.returns_count) : figures.summaryFailed ? t.figuresFailed : t.loadingFigures}
              tone="good"
            />
            {canViewCost && (
              <KpiCard
                label={t.grossProfit}
                value={money(summary?.gross_profit)}
                sub={summary && summary.profit_margin !== null ? t.margin(summary.profit_margin) : undefined}
              />
            )}
            <KpiCard label={t.cashVsCard} value={money(summary?.cash_total)} sub={`${t.cardShort} ${money(summary?.card_total)}`} />
            <KpiCard label={t.netOutputVat} value={money(summary?.net_vat)} sub={`${t.returnsShort} ${money(summary?.returns_total)}`} />
          </KpiStrip>
          {filtered && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs text-slate-500 dark:text-slate-400">
              <span>{t.figuresFiltered}</span>
              <button
                type="button"
                onClick={() => changeFilters(NO_FILTERS)}
                className="min-h-8 px-2 rounded-md font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 active:bg-emerald-100 dark:hover:bg-emerald-950/40"
              >
                {t.clearFilters}
              </button>
            </p>
          )}
        </div>

        <Tabs<Section>
          label={t.sections}
          value={section}
          onChange={setSection}
          items={[
            { value: 'ledger', label: t.ledgerTab, icon: <ReceiptText className="w-3.5 h-3.5" aria-hidden="true" /> },
            { value: 'analytics', label: t.analyticsTab, icon: <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" /> },
            { value: 'customers', label: t.customersTab, icon: <Users className="w-3.5 h-3.5" aria-hidden="true" /> },
          ]}
        />

        {section === 'ledger' ? (
          <LedgerTab
            rows={ledger.rows}
            page={page}
            total={ledger.total}
            onPage={setPage}
            loading={ledger.loading}
            failed={ledger.failed}
            filters={filters}
            onFilters={changeFilters}
            pageSize={pageSize}
            publicBaseUrl={settings.public_base_url}
            publicLinkEnabled={settings.public_link_enabled !== 0}
            canReturn={canReturn}
            busyReturning={returningId !== null}
            onDetails={setDetails}
            onPrint={onOpenReceipt}
            onReturn={(inv) => void issueReturn(inv)}
            onNotify={onNotify}
          />
        ) : section === 'analytics' ? (
          <AnalyticsTab
            summary={summary}
            analytics={figures.analytics}
            failed={figures.analyticsFailed}
            filterKey={JSON.stringify(ledger.filter)}
            pageSize={pageSize}
            canViewCost={canViewCost}
          />
        ) : (
          <CustomersTab
            customers={customers}
            totals={figures.customerTotals}
            pageSize={pageSize}
            canEdit={canManageCustomers}
            onEdit={(customer) => setCustomerForm({ customer })}
          />
        )}

        {saleOpen && (
          <SaleFormModal
            // Raw materials are never sold (owner, 2026-12-01).
            products={products.filter(isSellable)}
            customers={customers}
            customerId={saleCustomerId}
            onCustomerId={setSaleCustomerId}
            pendingSale={pendingSale}
            canDiscount={canDiscount}
            canViewCost={canViewCost}
            onAddCustomer={canManageCustomers ? () => setCustomerForm({ customer: null }) : undefined}
            onCreate={onCreateSale}
            onNotify={onNotify}
            onClose={() => setSaleOpen(false)}
          />
        )}
        {details && (
          <InvoiceDetailsModal
            key={details.id}
            invoice={details}
            canReturn={canReturn && details.invoice_type_code === '388' && !details.returned_by}
            busyReturning={returningId !== null}
            publicLinkEnabled={settings.public_link_enabled !== 0}
            onReturn={(inv) => void issueReturn(inv)}
            onPrint={(inv) => {
              setDetails(null);
              onOpenReceipt(inv);
            }}
            onClose={() => setDetails(null)}
          />
        )}
        {customerForm && (
          <CustomerFormModal
            key={customerForm.customer?.id ?? 'new'}
            customer={customerForm.customer}
            onCreate={onCreateCustomer}
            onUpdate={onUpdateCustomer}
            onCreated={(id) => {
              // A customer added while typing a sale is chosen for it.
              if (saleOpen) setSaleCustomerId(id);
              setCustomerForm(null);
            }}
            onClose={() => setCustomerForm(null)}
          />
        )}
      </div>
    </LanguageContext.Provider>
  );
}
