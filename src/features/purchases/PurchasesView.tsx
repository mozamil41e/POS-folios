import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Building2, FilePlus2, ReceiptText, Users } from 'lucide-react';
import type { PurchaseFilter } from '../../../shared/schemas/purchase-list';
import type { AuthUser, Language, Product, Purchase, PurchaseSummary, Supplier, SupplierPurchaseTotals, Unit } from '../../../shared/types';
import { isPurchasable } from '../../../shared/constants';
import { hasPermission } from '../../../shared/permissions';
import { formatMoney } from '../../i18n';
import { LanguageContext } from '../../i18n-context';
import { KpiCard, KpiStrip, PRIMARY_BUTTON, SECONDARY_BUTTON, Tabs } from '../../ui';
import { InvoicesTab } from './InvoicesTab';
import { purchasesMessages } from './messages';
import { PurchaseDetailsModal } from './PurchaseDetailsModal';
import { PurchaseFormModal } from './PurchaseFormModal';
import { SupplierFormModal } from './SupplierFormModal';
import { SuppliersTab } from './SuppliersTab';
import type { PurchaseListFilters, PurchaseListPage, PurchaseListQuery, PurchasePayload, SupplierPayload } from './types';
import { PURCHASE_KEYS, usePurchaseList } from './usePurchaseList';
import { productUnitName } from '../../units';

export interface PurchasesViewProps {
  lang: Language;
  /** New purchase, new supplier and payment follow this user's permissions. */
  currentUser: AuthUser;
  products: Product[];
  /** Units of measure (owner, 2026-12-13). */
  units?: Unit[];
  suppliers: Supplier[];
  pageSize?: number;
  /**
   * The server's reads (owner, 2026-12-15): a page of the invoices the
   * filters keep, their figures, each supplier's totals; null after a failure.
   */
  onLoadPurchases: (query: PurchaseListQuery) => Promise<PurchaseListPage | null>;
  onLoadPurchaseSummary: (filter: PurchaseFilter) => Promise<PurchaseSummary | null>;
  onLoadSupplierTotals: () => Promise<SupplierPurchaseTotals[] | null>;
  onCreatePurchase: (payload: PurchasePayload) => Promise<boolean>;
  onPayPurchase: (purchaseId: number, amount: number) => Promise<boolean>;
  onVoidPurchase: (purchaseId: number, reason: string) => Promise<boolean>;
  onCreateSupplier: (payload: SupplierPayload) => Promise<number>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

type Section = 'invoices' | 'suppliers';

const NO_FILTERS: PurchaseListFilters = { search: '', status: 'all', period: 'all' };

/**
 * Purchases (R4.6c, split from src/components): the suppliers' invoices,
 * their payments, and the suppliers. The screen gives its parts the language
 * it is shown in; their words are purchasesMessages (usePurchasesWords()).
 * The invoices and the figures come from the server (owner, 2026-12-15),
 * over every invoice; a save from here asks them again.
 */
export function PurchasesView({
  lang,
  currentUser,
  products,
  units,
  suppliers,
  pageSize = 10,
  onLoadPurchases,
  onLoadPurchaseSummary,
  onLoadSupplierTotals,
  onCreatePurchase,
  onPayPurchase,
  onVoidPurchase,
  onCreateSupplier,
  onNotify,
}: PurchasesViewProps) {
  const t = purchasesMessages[lang];
  // purchases.view can browse; every write route needs purchases.manage.
  const canManage = hasPermission(currentUser, 'purchases.manage');
  const queryClient = useQueryClient();

  const [section, setSection] = useState<Section>('invoices');
  const [purchaseFormOpen, setPurchaseFormOpen] = useState(false);
  const [supplierFormOpen, setSupplierFormOpen] = useState(false);
  const [details, setDetails] = useState<Purchase | null>(null);
  // A supplier just added is the one the next purchase starts with.
  const [lastSupplierId, setLastSupplierId] = useState(0);
  // The supplier of the purchase being typed: one added from inside it is chosen.
  const [purchaseSupplierId, setPurchaseSupplierId] = useState(0);
  const openPurchaseForm = () => {
    setPurchaseSupplierId(lastSupplierId || suppliers[0]?.id || 0);
    setPurchaseFormOpen(true);
  };

  const [filters, setFilters] = useState<PurchaseListFilters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const list = usePurchaseList({ filters, page, pageSize, onLoad: onLoadPurchases, onLoadSummary: onLoadPurchaseSummary });
  const changeFilters = (next: PurchaseListFilters) => {
    setFilters(next);
    setPage(1);
  };
  // The figures add up every active invoice the filters keep: a void one counts in none (owner, 2026-12-12), as in the reports.
  const figures = list.summary;
  const money = (value: number | undefined) => (value === undefined ? '—' : formatMoney(value, lang));

  // A save changes the invoices, their figures and the suppliers' totals: all are asked again.
  const refresh = () => queryClient.invalidateQueries({ queryKey: PURCHASE_KEYS.all });
  const createPurchase = async (payload: PurchasePayload) => {
    const saved = await onCreatePurchase(payload);
    if (saved) {
      // The new invoice is the newest: the first page shows it.
      setPage(1);
      await refresh();
    }
    return saved;
  };
  const payPurchase = async (purchaseId: number, amount: number) => {
    const paid = await onPayPurchase(purchaseId, amount);
    if (paid) await refresh();
    return paid;
  };
  const voidPurchase = async (purchaseId: number, reason: string) => {
    const voided = await onVoidPurchase(purchaseId, reason);
    if (voided) await refresh();
    return voided;
  };

  return (
    <LanguageContext.Provider value={lang}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{t.title}</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{t.subtitle}</p>
          </div>
          {canManage && (
            <div className="flex items-center gap-2 self-start">
              <button type="button" onClick={() => setSupplierFormOpen(true)} className={`${SECONDARY_BUTTON} whitespace-nowrap`}>
                <Building2 className="w-4 h-4" aria-hidden="true" />
                {t.newSupplier}
              </button>
              <button type="button" onClick={openPurchaseForm} className={`${PRIMARY_BUTTON} whitespace-nowrap`}>
                <FilePlus2 className="w-4 h-4" aria-hidden="true" />
                {t.newPurchase}
              </button>
            </div>
          )}
        </div>

        <KpiStrip>
          <KpiCard label={t.totalPurchases} value={money(figures?.total)} sub={figures ? t.invoicesCount(figures.invoices) : undefined} />
          <KpiCard label={t.inputVat} value={money(figures?.vat)} tone="good" />
          <KpiCard label={t.payables} value={money(figures?.due)} tone="warn" />
          <KpiCard label={t.suppliersCount} value={String(suppliers.length)} />
        </KpiStrip>

        <Tabs<Section>
          label={t.sections}
          value={section}
          onChange={setSection}
          items={[
            { value: 'invoices', label: t.purchasesTab, icon: <ReceiptText className="w-3.5 h-3.5" aria-hidden="true" /> },
            { value: 'suppliers', label: t.suppliersTab, icon: <Users className="w-3.5 h-3.5" aria-hidden="true" /> },
          ]}
        />

        {section === 'invoices' ? (
          <InvoicesTab
            rows={list.rows}
            page={page}
            total={list.total}
            onPage={setPage}
            loading={list.loading}
            failed={list.failed}
            filters={filters}
            onFilters={changeFilters}
            pageSize={pageSize}
            onDetails={setDetails}
          />
        ) : (
          <SuppliersTab suppliers={suppliers} pageSize={pageSize} onLoadTotals={onLoadSupplierTotals} />
        )}

        {purchaseFormOpen && (
          <PurchaseFormModal
            suppliers={suppliers}
            // A dish holds no stock and a prepared product is made, so neither is bought (owner, 2026-12-01 and 2026-12-13): their ingredients are.
            products={products.filter(isPurchasable)}
            units={units}
            supplierId={purchaseSupplierId}
            onSupplierId={setPurchaseSupplierId}
            onAddSupplier={() => setSupplierFormOpen(true)}
            onCreate={createPurchase}
            onNotify={onNotify}
            onClose={() => setPurchaseFormOpen(false)}
          />
        )}
        {details && (
          <PurchaseDetailsModal
            key={details.id}
            purchase={details}
            canManage={canManage}
            baseUnitName={(productId) => {
              const product = products.find((p) => p.id === productId);
              return product ? productUnitName(product, units ?? [], lang) : '';
            }}
            onPay={payPurchase}
            onVoid={voidPurchase}
            onClose={() => setDetails(null)}
          />
        )}
        {supplierFormOpen && (
          <SupplierFormModal
            onCreate={onCreateSupplier}
            onCreated={(id) => {
              setLastSupplierId(id);
              // A supplier added while typing a purchase is chosen for it.
              if (purchaseFormOpen) setPurchaseSupplierId(id);
              setSupplierFormOpen(false);
            }}
            onClose={() => setSupplierFormOpen(false)}
          />
        )}
      </div>
    </LanguageContext.Provider>
  );
}
