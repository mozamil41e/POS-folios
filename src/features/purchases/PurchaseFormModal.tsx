import { useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import type { Product, PurchasePaymentStatus, Supplier, Unit } from '../../../shared/types';
import { purchaseLineAmounts, roundMoney, sumMoney } from '../../../shared/money';
import { formatMoney } from '../../i18n';
import { useLang } from '../../i18n-context';
import { FIELD_CLASS, FormField, MODAL_PANEL, Modal, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../ui';
import { usePurchasesWords } from './messages';
import { PurchaseLines } from './PurchaseLines';
import { isPaymentStatus, type DraftLine, type PurchasePayload } from './types';
import { numberKeys } from '../../ui/formats';
import { inUnit, itemOf, lineUnits, startingLine } from './line-units';

const NO_UNITS: Unit[] = [];

interface PurchaseFormModalProps {
  suppliers: Supplier[];
  products: Product[];
  /** Units of measure (owner, 2026-12-13): a line is bought in one of its product's units. */
  units?: Unit[];
  /** The supplier chosen, kept by the screen so one added meanwhile is chosen. */
  supplierId: number;
  onSupplierId: (supplierId: number) => void;
  /** Opens the new supplier form over this one (owner, 2026-12-06); absent, no link. */
  onAddSupplier?: () => void;
  onCreate: (payload: PurchasePayload) => Promise<boolean>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  onClose: () => void;
}

/**
 * Records a supplier's invoice; saving adds the stock and updates the costs
 * (server). The prices are typed as the invoice shows them: VAT included by
 * default, or before VAT (owner, 2026-12-12, option 1b); the stored cost is
 * always before VAT. Stays open with what was typed when refused.
 */
export function PurchaseFormModal({ suppliers, products, units = NO_UNITS, supplierId, onSupplierId, onAddSupplier, onCreate, onNotify, onClose }: PurchaseFormModalProps) {
  const t = usePurchasesWords();
  const lang = useLang();
  const isAr = lang === 'ar';
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PurchasePaymentStatus>('paid');
  const [paidUpFront, setPaidUpFront] = useState('0');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [pricesIncludeVat, setPricesIncludeVat] = useState(true);
  const [pickedProductId, setPickedProductId] = useState(products[0]?.id ?? 0);
  const [saving, setSaving] = useState(false);

  // The estimate shown while typing, with the server's own helper; the server computes the stored amounts.
  const amounts = lines.map((l) => purchaseLineAmounts(l.unit_cost, l.qty, l.tax_rate, pricesIncludeVat));
  const net = sumMoney(amounts.map((a) => a.subtotal));
  const vat = sumMoney(amounts.map((a) => a.vat));

  const addLine = () => {
    const product = products.find((p) => p.id === pickedProductId);
    if (!product) return;
    // The product's cost is before VAT and per base unit: offered for the line's unit, with its VAT when the prices include it.
    const fresh = startingLine(product, units, pricesIncludeVat);
    setLines((prev) =>
      prev.some((l) => l.product_id === product.id)
        ? prev.map((l) => (l.product_id === product.id ? { ...l, qty: l.qty + (l.unit_id === null ? 10 : 1) } : l))
        : [...prev, fresh]
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supplierId || lines.length === 0) {
      onNotify(t.needSupplierAndLine, 'error');
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      const ok = await onCreate({
        supplier_id: supplierId,
        supplier_invoice_no: supplierInvoiceNo,
        payment_status: paymentStatus,
        paid_amount: Number(paidUpFront) || 0,
        notes,
        prices_include_vat: pricesIncludeVat,
        items: lines.map((l) =>
          itemOf(
            l,
            lineUnits(
              products.find((p) => p.id === l.product_id),
              units
            )
          )
        ),
      });
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <form onSubmit={handleSubmit} className={`${MODAL_PANEL} max-w-3xl space-y-5`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-base font-bold">{t.newPurchase}</h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1.5">
            <FormField label={t.supplier}>
              {(field) => (
                <select {...field} required value={supplierId} onChange={(e) => onSupplierId(Number(e.target.value))} className={FIELD_CLASS}>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {isAr ? s.name_ar : s.name_en}
                    </option>
                  ))}
                </select>
              )}
            </FormField>
            {onAddSupplier && (
              <button type="button" onClick={onAddSupplier} className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
                {t.addSupplierHere}
              </button>
            )}
          </div>
          <FormField label={t.supplierInvoiceNo}>
            {(field) => (
              <input {...field} type="text" value={supplierInvoiceNo} onChange={(e) => setSupplierInvoiceNo(e.target.value)} placeholder="SUP-2026-001" className={`${FIELD_CLASS} font-mono`} />
            )}
          </FormField>
          <FormField label={t.paymentStatus}>
            {(field) => (
              <select {...field} value={paymentStatus} onChange={(e) => isPaymentStatus(e.target.value) && setPaymentStatus(e.target.value)} className={FIELD_CLASS}>
                <option value="paid">{t.paid}</option>
                <option value="credit">{t.credit}</option>
                <option value="partial">{t.partial}</option>
              </select>
            )}
          </FormField>
        </div>

        {paymentStatus === 'partial' && (
          <label className="flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 text-xs">
            <span>{t.paidUpFront}</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              onKeyDown={numberKeys()}
              value={paidUpFront}
              onChange={(e) => setPaidUpFront(e.target.value)}
              className="w-32 h-10 text-end font-mono px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          </label>
        )}

        <label className="flex items-start gap-3 min-h-11 cursor-pointer">
          <input
            type="checkbox"
            checked={pricesIncludeVat}
            onChange={(e) => setPricesIncludeVat(e.target.checked)}
            className="mt-0.5 w-5 h-5 shrink-0 accent-emerald-600"
          />
          <span>
            <span className="block text-sm font-semibold">{t.pricesIncludeVat}</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">{t.pricesIncludeVatHint}</span>
          </span>
        </label>

        <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
          <select
            aria-label={t.receivedProduct}
            value={pickedProductId}
            onChange={(e) => setPickedProductId(Number(e.target.value))}
            className={`${FIELD_CLASS} flex-1 bg-white dark:bg-slate-900`}
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {t.productOption(isAr ? p.name_ar : p.name_en, p.sku, p.stock_qty)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={addLine}
            className="inline-flex items-center gap-1 min-h-11 px-3.5 text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-lg whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {t.addItem}
          </button>
        </div>

        <PurchaseLines
          lines={lines}
          products={products}
          units={units}
          pricesIncludeVat={pricesIncludeVat}
          onChange={(productId, change) => setLines((prev) => prev.map((l) => (l.product_id === productId ? { ...l, ...change } : l)))}
          onUnit={(productId, unitId) =>
            setLines((prev) =>
              prev.map((l) =>
                l.product_id === productId
                  ? inUnit(
                      l,
                      products.find((p) => p.id === productId),
                      units,
                      unitId,
                      pricesIncludeVat
                    )
                  : l
              )
            )
          }
          onRemove={(productId) => setLines((prev) => prev.filter((l) => l.product_id !== productId))}
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <input
            type="text"
            aria-label={t.notes}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t.notesPlaceholder}
            className={`${FIELD_CLASS} flex-1`}
          />
          <div className="flex items-center gap-5 text-xs tabular-nums">
            <div>
              <span className="text-slate-500 me-1">{t.net}</span>
              <span className="font-mono font-semibold">{formatMoney(roundMoney(net), lang)}</span>
            </div>
            <div>
              <span className="text-slate-500 me-1">{t.vat}</span>
              <span className="font-mono font-semibold">{formatMoney(roundMoney(vat), lang)}</span>
            </div>
            <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
              <span className="me-1">{t.total}</span>
              <span className="font-mono">{formatMoney(roundMoney(net + vat), lang)}</span>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="submit" disabled={saving || lines.length === 0} className={PRIMARY_BUTTON}>
            {t.savePurchase}
          </button>
        </div>
      </form>
    </Modal>
  );
}
