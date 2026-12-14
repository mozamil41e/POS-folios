import { useMemo, useRef, useState } from 'react';
import type { Customer, HeldCart, InvoiceSubtype, Language, PaymentMethod, Product } from '../../../shared/types';
import { holdsStock } from '../../../shared/constants';
import { isValidVatNumber } from '../../../shared/validation';
import { roundMoney, saleLineAmounts, saleTotals } from '../../../shared/money';
import { newIdempotencyKey } from '../../idempotency';
import type { HeldCartPayload } from '../sales/actions';
import type { PendingSale, SalePayload } from '../sales/types';
import type { HeldCartItem } from './held-carts';
import { posMessages } from './messages';

export interface CartLine {
  product: Product;
  qty: number;
}

/**
 * How many of a product the till may put in the cart (owner, 2026-12-01):
 * its stock, or no limit for a dish, which holds none (made to order).
 */
export const availableOf = (product: Product) => (holdsStock(product) ? product.stock_qty : Number.POSITIVE_INFINITY);

interface CartOptions {
  lang: Language;
  /** The first one is the customer chosen when a tax invoice starts. */
  customers: Customer[];
  /** Without pos.discount the server refuses any discount, so the till applies none. */
  canDiscount: boolean;
  onCheckout: (payload: SalePayload) => Promise<boolean>;
  onHoldCart: (payload: HeldCartPayload) => Promise<boolean>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

/**
 * The sale on the till (R4.6f, moved from the screen unchanged): its lines
 * within the stock, the invoice type and customer, the discount, the payment,
 * the totals, and the checkout and hold that send it.
 */
export function useCart({ lang, customers, canDiscount, onCheckout, onHoldCart, onNotify }: CartOptions) {
  const words = posMessages[lang];
  const isAr = lang === 'ar';
  // R2.5a: the key of the sale being sent. Kept while the same sale is retried
  // (e.g. after a network error, when the server may already have saved it), so
  // the server answers with the first invoice instead of selling twice. A new
  // key after a successful sale or as soon as the sale changes.
  const pendingSale = useRef<PendingSale | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [invoiceSubtype, setInvoiceSubtype] = useState<InvoiceSubtype>('0200000');
  const [customerId, setCustomerId] = useState<number | null>(
    customers[0]?.id ?? null
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashTendered, setCashTendered] = useState<string>('');
  const [discountInput, setDiscountInput] = useState<string>('0');
  const [submitting, setSubmitting] = useState(false);
  const [holding, setHolding] = useState(false);

  const add = (product: Product) => {
    if (availableOf(product) <= 0) {
      onNotify(words.itemOutOfStock(isAr ? product.name_ar : product.name_en), 'error');
      return;
    }

    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (existing) {
        if (existing.qty + 1 > availableOf(product)) {
          onNotify(words.maxStock(product.stock_qty), 'error');
          return prev;
        }
        return prev.map((l) =>
          l.product.id === product.id ? { ...l, qty: l.qty + 1 } : l
        );
      }
      return [...prev, { product, qty: 1 }];
    });
  };

  const changeQty = (productId: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.product.id !== productId) return line;
          const nextQty = line.qty + delta;
          if (nextQty <= 0) return null;
          if (nextQty > availableOf(line.product)) {
            onNotify(words.onlyInStock(line.product.stock_qty), 'error');
            return line;
          }
          return { ...line, qty: nextQty };
        })
        .filter((x): x is CartLine => x !== null)
    );
  };

  // The server's own arithmetic (prices include VAT, the discount comes off the
  // total), so the till shows exactly what the invoice will say.
  const totals = useMemo(() => {
    const lines = cart.map((line) => saleLineAmounts(line.product.sell_price, line.qty, line.product.tax_rate));
    // Without pos.discount the server refuses any discount, so none is applied
    // here either (e.g. a held cart that someone else discounted).
    const sale = saleTotals(lines, canDiscount ? Number(discountInput) || 0 : 0);
    return { subtotal: sale.subtotal, discount: sale.discount, vat: sale.vat, grandTotal: sale.total };
  }, [cart, discountInput, canDiscount]);

  const cashReceivedNum = Number(cashTendered) || 0;
  const changeDue =
    paymentMethod === 'cash' && cashReceivedNum > totals.grandTotal
      ? roundMoney(cashReceivedNum - totals.grandTotal)
      : 0;

  const checkout = async () => {
    if (cart.length === 0 || submitting) return;
    if (invoiceSubtype === '0100000' && !customerId) {
      onNotify(words.needB2bCustomer, 'error');
      return;
    }
    // Same rule as the server (D12): checked here first so a rejected sale
    // never reaches the server and the cart stays intact.
    if (invoiceSubtype === '0100000') {
      const buyer = customers.find((c) => c.id === customerId);
      if (!isValidVatNumber(buyer?.vat_number)) {
        onNotify(words.invalidBuyerVat, 'error');
        return;
      }
    }

    setSubmitting(true);
    try {
      const sale = {
        items: cart.map((c) => ({ product_id: c.product.id, qty: c.qty })),
        invoice_subtype: invoiceSubtype,
        payment_method: paymentMethod,
        cash_amount:
          paymentMethod === 'split'
            ? Math.min(totals.grandTotal, Math.max(0, Number(cashTendered) || 0))
            : paymentMethod === 'cash'
            ? totals.grandTotal
            : 0,
        discount_total: totals.discount,
        customer_id: invoiceSubtype === '0100000' ? customerId : null,
      };
      const signature = JSON.stringify(sale);
      if (pendingSale.current?.signature !== signature) {
        pendingSale.current = { signature, key: newIdempotencyKey() };
      }
      const ok = await onCheckout({ ...sale, idempotency_key: pendingSale.current.key });
      // H1: a rejected sale keeps the cart so the cashier can fix it and retry,
      // with the payment method chosen for it.
      if (ok) {
        pendingSale.current = null;
        setCart([]);
        setDiscountInput('0');
        setCashTendered('');
        // Every sale starts on cash again, so a card or split payment is chosen
        // for each customer afresh, never kept from the last one (owner, 2026-12-06).
        setPaymentMethod('cash');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const hold = async () => {
    if (cart.length === 0 || holding) return;
    setHolding(true);
    try {
      const ok = await onHoldCart({
        label: words.heldLabel(cart.length),
        items: cart.map((c) => ({ product_id: c.product.id, qty: c.qty })),
        discount: totals.discount,
        customer_id: customerId,
        invoice_subtype: invoiceSubtype,
      });
      if (!ok) return;
      setCart([]);
      setDiscountInput('0');
      // The next customer starts on cash too; a held cart keeps no payment
      // method (owner's option 1b, 2026-12-06).
      setPaymentMethod('cash');
      onNotify(words.heldDone);
    } finally {
      setHolding(false);
    }
  };

  /** A resumed held cart: its lines still on sale, within today's stock, with its discount, type and customer. */
  const restore = (hc: HeldCart, items: HeldCartItem[], sellable: Product[]) => {
    const restored: CartLine[] = [];
    for (const item of items) {
      const prod = sellable.find((p) => p.id === item.product_id);
      if (prod && availableOf(prod) > 0) {
        restored.push({
          product: prod,
          qty: Math.min(item.qty, availableOf(prod)),
        });
      }
    }
    setCart(restored);
    setDiscountInput(String(hc.discount || 0));
    setInvoiceSubtype(hc.invoice_subtype);
    if (hc.customer_id) setCustomerId(hc.customer_id);
  };

  return {
    cart,
    clear: () => setCart([]),
    add,
    changeQty,
    restore,
    invoiceSubtype,
    setInvoiceSubtype,
    customerId,
    setCustomerId,
    paymentMethod,
    setPaymentMethod,
    cashTendered,
    setCashTendered,
    discountInput,
    setDiscountInput,
    totals,
    changeDue,
    submitting,
    holding,
    checkout,
    hold,
  };
}
