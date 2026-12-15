import { useMemo, useRef, useState } from 'react';
import { BarChart3, Download, FilePlus2, ReceiptText, UserPlus, Users } from 'lucide-react';
import type { InvoiceFilter } from '../../../shared/schemas/invoice-list';
import type { AuthUser, Customer, Invoice, InvoiceExport, Language, LedgerInvoice, OrganizationSettings, Product } from '../../../shared/types';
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
import { ledgerCsv, salesAnalytics, salesMetrics, type LedgerFilters } from './figures';
import { InvoiceDetailsModal } from './InvoiceDetailsModal';
import { LedgerTab } from './LedgerTab';
import { salesMessages } from './messages';
import { SaleFormModal } from './SaleFormModal';
import type { CustomerPayload, LedgerPage, LedgerQuery, PendingSale, SalePayload } from './types';
import { useLedger } from './useLedger';

export interface SalesViewProps {
  lang: Language;
  /** Sale, return and customer buttons follow this user's permissions. */
  currentUser: AuthUser;
  settings: OrganizationSettings;
  products: Product[];
  customers: Customer[];
  invoices: Invoice[];
  /** A page of the ledger from the server (GET /api/v1/invoices); null after a failure, already reported. */
  onLoadInvoices: (query: LedgerQuery) => Promise<LedgerPage | null>;
  /** Every document the ledger's filters keep, for its CSV file (R6.4, reports.view); null after a failure, already reported. */
  onExportInvoices: (filter: InvoiceFilter) => Promise<InvoiceExport | null>;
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
 * (owner, 2026-12-05); the figures, the analytics and the customers still
 * come from the latest invoices the workspace holds.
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

  const costOf = useMemo(() => {
    // cost_price is absent for users without cost permission; profit is hidden for them.
    const costs = new Map(products.map((p) => [p.id, p.cost_price ?? 0]));
    return (productId: number) => costs.get(productId) ?? 0;
  }, [products]);
  const metrics = useMemo(() => salesMetrics(invoices, costOf), [invoices, costOf]);
  const analytics = useMemo(() => salesAnalytics(invoices, costOf), [invoices, costOf]);
  const pageSize = settings.table_page_size || 10;
  // A sale or a credit note made here or at the till changes the latest invoice: the page is asked again.
  const ledger = useLedger({ filters, page, pageSize, version: invoices[0]?.id ?? 0, onLoad: onLoadInvoices });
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

        <KpiStrip columns={canViewCost ? 4 : 3}>
          <KpiCard label={t.netSales} value={formatMoney(metrics.netSales, lang)} sub={t.salesAndReturns(metrics.salesCount, metrics.returnsCount)} tone="good" />
          {canViewCost && <KpiCard label={t.grossProfit} value={formatMoney(metrics.grossProfit, lang)} sub={t.margin(metrics.profitMargin)} />}
          <KpiCard label={t.cashVsCard} value={formatMoney(metrics.cashTotal, lang)} sub={`${t.cardShort} ${formatMoney(metrics.cardTotal, lang)}`} />
          <KpiCard label={t.netOutputVat} value={formatMoney(metrics.netVat, lang)} sub={`${t.returnsShort} ${formatMoney(metrics.returnsTotal, lang)}`} />
        </KpiStrip>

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
          <AnalyticsTab metrics={metrics} dailyRows={analytics.dailyRows} topProducts={analytics.topProducts} pageSize={pageSize} canViewCost={canViewCost} />
        ) : (
          <CustomersTab customers={customers} invoices={invoices} pageSize={pageSize} canEdit={canManageCustomers} onEdit={(customer) => setCustomerForm({ customer })} />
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
