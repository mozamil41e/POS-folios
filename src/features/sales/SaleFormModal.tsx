import { useState, type FormEvent, type MutableRefObject } from 'react';
import { Plus, X } from 'lucide-react';
import type { Customer, InvoiceSubtype, OrderType, PaymentMethod, Product } from '../../../shared/types';
import { holdsStock } from '../../../shared/constants';
import { roundMoney, saleLineAmounts, saleTotals } from '../../../shared/money';
import { INPUT_LIMITS } from '../../../shared/schemas/common';
import { isValidVatNumber } from '../../../shared/validation';
import { formatMoney } from '../../i18n';
import { useLang, useT } from '../../i18n-context';
import { newIdempotencyKey } from '../../idempotency';
import { ORDER_TYPE_LIST, ORDER_TYPE_WORDS, isOrderType } from '../../order-type';
import { FIELD_CLASS, FormField, MODAL_PANEL, Modal, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../ui';
import { useSalesWords } from './messages';
import { SaleLines } from './SaleLines';
import { isInvoiceSubtype, isPaymentMethod, type DraftSaleLine, type PendingSale, type SalePayload } from './types';
import { numberKeys } from '../../ui/formats';

interface SaleFormModalProps {
  products: Product[];
  customers: Customer[];
  /** The chosen customer ('' a walk-in); held by the screen, so a customer added meanwhile can be chosen. */
  customerId: number | '';
  onCustomerId: (id: number | '') => void;
  /** R2.5a: the key of the sale being sent, kept across retries and reopenings of the same sale. */
  pendingSale: MutableRefObject<PendingSale | null>;
  canDiscount: boolean;
  canViewCost: boolean;
  /** customers.manage: the "new customer" link. */
  onAddCustomer?: () => void;
  onCreate: (payload: SalePayload) => Promise<boolean>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  onClose: () => void;
}

/**
 * How many of a product a sale may hold: its stock, or for a dish (which holds
 * none, owner 2026-12-01) the largest quantity the server takes.
 */
const availableOf = (product: Product) => (holdsStock(product) ? product.stock_qty : INPUT_LIMITS.maxQty);

/**
 * A sale typed in the back office: the server prices it, as at the till
 * (prices include VAT). As at the till, the payment method and dine-in or
 * takeaway start empty and must be chosen (owner, 2026-12-15).
 */
export function SaleFormModal(props: SaleFormModalProps) {
  const { products, customers, customerId, onCustomerId, pendingSale, canDiscount, canViewCost, onAddCustomer, onCreate, onNotify, onClose } = props;
  const t = useSalesWords();
  const common = useT();
  const lang = useLang();
  const isAr = lang === 'ar';
  const [subtype, setSubtype] = useState<InvoiceSubtype>('0200000');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | ''>('');
  const [orderType, setOrderType] = useState<OrderType | ''>('');
  const [cashPart, setCashPart] = useState('');
  const [discount, setDiscount] = useState('0');
  const [lines, setLines] = useState<DraftSaleLine[]>([]);
  const [pickedId, setPickedId] = useState(() => products.find((p) => availableOf(p) > 0)?.id ?? products[0]?.id ?? 0);
  const [saving, setSaving] = useState(false);

  // The server's arithmetic: prices include VAT, the discount comes off the total.
  const totals = saleTotals(
    lines.map((l) => saleLineAmounts(l.sell_price, l.qty, l.tax_rate)),
    Number(discount) || 0
  );
  const profit = roundMoney(totals.subtotal - lines.reduce((s, l) => s + l.qty * l.cost_price, 0));

  const addLine = () => {
    const product = products.find((p) => p.id === pickedId);
    if (!product) return;
    if (availableOf(product) <= 0) {
      onNotify(t.outOfStock, 'error');
      return;
    }
    const existing = lines.find((l) => l.product_id === product.id);
    if (existing && existing.qty >= availableOf(product)) {
      onNotify(t.maxStock, 'error');
      return;
    }
    setLines((prev) =>
      existing
        ? prev.map((l) => (l.product_id === product.id ? { ...l, qty: l.qty + 1 } : l))
        : [
            ...prev,
            {
              product_id: product.id,
              sku: product.sku,
              name_ar: product.name_ar,
              name_en: product.name_en,
              qty: 1,
              sell_price: product.sell_price,
              cost_price: product.cost_price ?? 0,
              tax_rate: product.tax_rate,
              max_stock: availableOf(product),
            },
          ]
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (lines.length === 0) return onNotify(t.needItem, 'error');
    if (!paymentMethod) return onNotify(t.needPaymentMethod, 'error');
    if (!orderType) return onNotify(t.needOrderType, 'error');
    if (subtype === '0100000' && !customerId) return onNotify(t.needTaxCustomer, 'error');
    // Same rule as the server (D12): a tax invoice needs a valid customer VAT number.
    if (subtype === '0100000' && !isValidVatNumber(customers.find((c) => c.id === Number(customerId))?.vat_number)) {
      return onNotify(t.invalidBuyerVat, 'error');
    }
    setSaving(true);
    try {
      const sale = {
        items: lines.map((l) => ({ product_id: l.product_id, qty: l.qty })),
        invoice_subtype: subtype,
        payment_method: paymentMethod,
        cash_amount: paymentMethod === 'split' ? Number(cashPart) || 0 : paymentMethod === 'cash' ? totals.total : 0,
        order_type: orderType,
        discount_total: canDiscount ? Number(discount) || 0 : 0,
        customer_id: customerId ? Number(customerId) : null,
      };
      // The same sale sent again (after a network failure) keeps its key, so it is never sold twice.
      const signature = JSON.stringify(sale);
      if (pendingSale.current?.signature !== signature) pendingSale.current = { signature, key: newIdempotencyKey() };
      if (await onCreate({ ...sale, idempotency_key: pendingSale.current.key })) {
        pendingSale.current = null;
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <form onSubmit={handleSubmit} className={`${MODAL_PANEL} max-w-3xl space-y-5`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">{t.newSale}</h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          <FormField label={t.invoiceType}>
            {(field) => (
              <select
                {...field}
                value={subtype}
                onChange={(e) => {
                  const next = e.target.value;
                  if (!isInvoiceSubtype(next)) return;
                  setSubtype(next);
                  // A tax invoice needs a customer: start with the first one.
                  if (next === '0100000' && !customerId && customers[0]) onCustomerId(customers[0].id);
                }}
                className={FIELD_CLASS}
              >
                <option value="0200000">{common.b2cSimplified}</option>
                <option value="0100000">{common.b2bStandard}</option>
              </select>
            )}
          </FormField>
          <div className="space-y-1.5">
            <FormField label={t.customer}>
              {(field) => (
                <select
                  {...field}
                  required={subtype === '0100000'}
                  value={customerId}
                  onChange={(e) => onCustomerId(e.target.value ? Number(e.target.value) : '')}
                  className={FIELD_CLASS}
                >
                  {subtype === '0200000' && <option value="">{t.walkIn}</option>}
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {isAr ? c.name_ar : c.name_en}
                    </option>
                  ))}
                </select>
              )}
            </FormField>
            {onAddCustomer && (
              <button type="button" onClick={onAddCustomer} className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
                {common.addCustomer}
              </button>
            )}
          </div>
          <FormField label={t.paymentMethod}>
            {(field) => (
              <select
                {...field}
                required
                value={paymentMethod}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next === '' || isPaymentMethod(next)) setPaymentMethod(next);
                }}
                className={FIELD_CLASS}
              >
                <option value="">{t.choose}</option>
                <option value="cash">{common.cash}</option>
                <option value="card">{common.card}</option>
                <option value="split">{common.split}</option>
              </select>
            )}
          </FormField>
          <FormField label={t.orderType}>
            {(field) => (
              <select
                {...field}
                required
                value={orderType}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next === '' || isOrderType(next)) setOrderType(next);
                }}
                className={FIELD_CLASS}
              >
                <option value="">{t.choose}</option>
                {ORDER_TYPE_LIST.map((type) => (
                  <option key={type} value={type}>
                    {ORDER_TYPE_WORDS[type][lang]}
                  </option>
                ))}
              </select>
            )}
          </FormField>
        </div>

        {paymentMethod === 'split' && (
          <label className="flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 text-xs">
            <span>{t.splitCash}</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              onKeyDown={numberKeys()}
              max={totals.total}
              value={cashPart}
              onChange={(e) => setCashPart(e.target.value)}
              className="w-32 h-10 text-end font-mono px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          </label>
        )}

        <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
          <select aria-label={t.product} value={pickedId} onChange={(e) => setPickedId(Number(e.target.value))} className={`${FIELD_CLASS} flex-1 bg-white dark:bg-slate-900`}>
            {products.map((p) => (
              <option key={p.id} value={p.id} disabled={availableOf(p) <= 0}>
                {t.productOption(isAr ? p.name_ar : p.name_en, p.sku, formatMoney(p.sell_price, lang), holdsStock(p) ? p.stock_qty : null)}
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

        <SaleLines
          lines={lines}
          onQty={(productId, qty) => setLines((prev) => prev.map((l) => (l.product_id === productId ? { ...l, qty } : l)))}
          onRemove={(productId) => setLines((prev) => prev.filter((l) => l.product_id !== productId))}
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
          {canDiscount ? (
            <div className="flex items-center gap-2">
              <label className="text-slate-500">{common.discount}</label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                onKeyDown={numberKeys()}
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="w-28 h-10 text-end font-mono px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
              />
            </div>
          ) : (
            <div />
          )}
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            {canViewCost && (
              <div>
                <span className="text-slate-500 me-1">{t.profit}</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">{formatMoney(profit, lang)}</span>
              </div>
            )}
            <div>
              <span className="text-slate-500 me-1">{t.vat}</span>
              <span className="font-mono font-semibold">{formatMoney(totals.vat, lang)}</span>
            </div>
            <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
              <span className="me-1">{t.total}</span>
              <span className="font-mono">{formatMoney(totals.total, lang)}</span>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="submit" disabled={saving || lines.length === 0} className={PRIMARY_BUTTON}>
            {saving ? common.processing : t.issueSale}
          </button>
        </div>
      </form>
    </Modal>
  );
}
