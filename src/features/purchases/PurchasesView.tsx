import { useState } from 'react';
import { Building2, FilePlus2, ReceiptText, Users } from 'lucide-react';
import type { AuthUser, Language, Product, Purchase, Supplier, Unit } from '../../../shared/types';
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
import type { PurchasePayload, SupplierPayload } from './types';
import { productUnitName } from '../../units';

export interface PurchasesViewProps {
  lang: Language;
  /** New purchase, new supplier and payment follow this user's permissions. */
  currentUser: AuthUser;
  products: Product[];
  /** Units of measure (owner, 2026-12-13). */
  units?: Unit[];
  suppliers: Supplier[];
  purchases: Purchase[];
  pageSize?: number;
  onCreatePurchase: (payload: PurchasePayload) => Promise<boolean>;
  onPayPurchase: (purchaseId: number, amount: number) => Promise<boolean>;
  onVoidPurchase: (purchaseId: number, reason: string) => Promise<boolean>;
  onCreateSupplier: (payload: SupplierPayload) => Promise<number>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

type Section = 'invoices' | 'suppliers';

/**
 * Purchases (R4.6c, split from src/components): the suppliers' invoices,
 * their payments, and the suppliers. The screen gives its parts the language
 * it is shown in; their words are purchasesMessages (usePurchasesWords()).
 */
export function PurchasesView({
  lang,
  currentUser,
  products,
  units,
  suppliers,
  purchases,
  pageSize = 10,
  onCreatePurchase,
  onPayPurchase,
  onVoidPurchase,
  onCreateSupplier,
  onNotify,
}: PurchasesViewProps) {
  const t = purchasesMessages[lang];
  // purchases.view can browse; every write route needs purchases.manage.
  const canManage = hasPermission(currentUser, 'purchases.manage');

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

  // A void invoice counts in no figure (owner, 2026-12-12), as in the reports.
  const active = purchases.filter((p) => p.status !== 'void');
  const total = active.reduce((sum, p) => sum + p.grand_total, 0);
  const inputVat = active.reduce((sum, p) => sum + p.vat_total, 0);
  const payables = active.reduce((sum, p) => sum + Math.max(0, p.grand_total - p.paid_amount), 0);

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
          <KpiCard label={t.totalPurchases} value={formatMoney(total, lang)} />
          <KpiCard label={t.inputVat} value={formatMoney(inputVat, lang)} tone="good" />
          <KpiCard label={t.payables} value={formatMoney(payables, lang)} tone="warn" />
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
          <InvoicesTab purchases={purchases} pageSize={pageSize} onDetails={setDetails} />
        ) : (
          <SuppliersTab suppliers={suppliers} purchases={active} pageSize={pageSize} />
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
            onCreate={onCreatePurchase}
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
            onPay={onPayPurchase}
            onVoid={onVoidPurchase}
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
