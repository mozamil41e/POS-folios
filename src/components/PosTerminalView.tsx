import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Barcode,
  CreditCard,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Minus,
  PauseCircle,
  Plus,
  Search,
  ShoppingBag,
  Split,
  Trash2,
  UserPlus,
  Wallet,
} from 'lucide-react';
import type {
  AuthUser,
  Category,
  Customer,
  HeldCart,
  InvoiceSubtype,
  Language,
  PaymentMethod,
  Product,
} from '../../shared/types';
import { formatMoney, translations } from '../i18n';
import { holdsStock, isSellable } from '../../shared/constants';
import { hasPermission } from '../../shared/permissions';
import { isValidVatNumber } from '../../shared/validation';
import { roundMoney, saleLineAmounts, saleTotals } from '../../shared/money';
import { newIdempotencyKey } from '../idempotency';
import { productImageUrl } from '../images';
import { useConfirm } from '../ui/ConfirmDialog';
import { fieldsOf, formatErrors, keypadFor, numberKeys, typedValue } from '../ui/formats';
import { lazyScreen } from '../stale-build';
import { byTillOrder } from '../till-order';
import { CHOICE_BASE, CHOICE_OFF, CHOICE_ON, initialOf, tileColourAt } from './till-look';
import type { TillOrder } from './TillArrange';

export { tileColourAt };

// The arrange mode and its drag library load only when opened (owner, 2026-12-12).
const TillArrange = lazyScreen(() => import('./TillArrange').then((m) => m.TillArrange));

export interface CartLine {
  product: Product;
  qty: number;
}

type HeldCartItem = { product_id: number; qty: number };

const NO_CATEGORIES: Category[] = [];

/**
 * How many of a product the till may put in the cart (owner, 2026-12-01):
 * its stock, or no limit for a dish, which holds none (made to order).
 */
const availableOf = (product: Product) => (holdsStock(product) ? product.stock_qty : Number.POSITIVE_INFINITY);

/** Held carts are stored as JSON text; a damaged one must not crash the POS screen. */
function parseHeldCartItems(itemsJson: string): HeldCartItem[] | null {
  try {
    const parsed: unknown = JSON.parse(itemsJson);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(
      (item): item is HeldCartItem =>
        typeof item === 'object' &&
        item !== null &&
        Number.isInteger((item as HeldCartItem).product_id) &&
        Number.isFinite((item as HeldCartItem).qty) &&
        (item as HeldCartItem).qty > 0
    );
  } catch {
    return null;
  }
}

interface PosTerminalViewProps {
  lang: Language;
  /** Buttons for discount, hold and new customer follow this user's permissions. */
  currentUser: AuthUser;
  products: Product[];
  /** Gives the order of the category tabs (Inventory > Categories). */
  categories?: Category[];
  customers: Customer[];
  heldCarts: HeldCart[];
  onCheckout: (payload: {
    items: Array<{ product_id: number; qty: number }>;
    invoice_subtype: InvoiceSubtype;
    payment_method: PaymentMethod;
    cash_amount: number;
    discount_total: number;
    customer_id: number | null;
    /** One key per sale attempt (R2.5a): a retry of the same sale reuses it. */
    idempotency_key: string;
  }) => Promise<boolean>;
  onHoldCart: (payload: {
    label: string;
    items: Array<{ product_id: number; qty: number }>;
    discount: number;
    customer_id: number | null;
    invoice_subtype: InvoiceSubtype;
  }) => Promise<boolean>;
  onDeleteHeldCart: (id: number) => Promise<boolean>;
  onCreateCustomer: (payload: {
    name_ar: string;
    name_en: string;
    vat_number: string;
    cr_number: string;
    address_ar: string;
    phone: string;
  }) => Promise<number>;
  /** The till's order (owner, 2026-12-12): with inventory.manage, the arrange mode saves through these. */
  onReorderProducts?: (ids: number[]) => Promise<boolean>;
  onReorderCategories?: (ids: number[]) => Promise<boolean>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export function PosTerminalView({
  lang,
  currentUser,
  products,
  categories: categoryList = NO_CATEGORIES,
  customers,
  heldCarts,
  onCheckout,
  onHoldCart,
  onDeleteHeldCart,
  onCreateCustomer,
  onReorderProducts,
  onReorderCategories,
  onNotify,
  isFullscreen = false,
  onToggleFullscreen,
}: PosTerminalViewProps) {
  const t = translations[lang];
  const isAr = lang === 'ar';
  const confirm = useConfirm();
  const barcodeRef = useRef<HTMLInputElement>(null);
  // R2.5a: the key of the sale being sent. Kept while the same sale is retried
  // (e.g. after a network error, when the server may already have saved it), so
  // the server answers with the first invoice instead of selling twice. A new
  // key after a successful sale or as soon as the sale changes.
  const pendingSale = useRef<{ signature: string; key: string } | null>(null);
  // The server enforces these too; hiding the controls keeps cashiers out of dead ends.
  const canDiscount = hasPermission(currentUser, 'pos.discount');
  const canHold = hasPermission(currentUser, 'pos.hold');
  const canAddCustomer = hasPermission(currentUser, 'customers.manage');
  const canArrange = hasPermission(currentUser, 'inventory.manage') && onReorderProducts !== undefined && onReorderCategories !== undefined;
  const [arranging, setArranging] = useState(false);

  const [barcodeInput, setBarcodeInput] = useState('');
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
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
  const [busyHeldCartId, setBusyHeldCartId] = useState<number | null>(null);
  const [savingCustomer, setSavingCustomer] = useState(false);
  // The owner's input rules (2026-12-06), shown once a save was tried.
  const [customerTried, setCustomerTried] = useState(false);
  const [showHeldDrawer, setShowHeldDrawer] = useState(false);
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCustomer, setNewCustomer] = useState({
    name_ar: '',
    name_en: '',
    vat_number: '',
    cr_number: '',
    address_ar: '',
    phone: '',
  });

  // Keyboard shortcut F2 to focus barcode input, Escape to exit sell-only fullscreen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        barcodeRef.current?.focus();
      } else if (e.key === 'Escape' && isFullscreen && onToggleFullscreen && !arranging) {
        // While arranging, Escape belongs to the drag (it puts the item back).
        if (showNewCustomer) {
          setShowNewCustomer(false);
        } else if (showHeldDrawer) {
          setShowHeldDrawer(false);
        } else {
          e.preventDefault();
          onToggleFullscreen();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, onToggleFullscreen, showNewCustomer, showHeldDrawer, arranging]);

  // Raw materials are bought and counted, never sold (owner, 2026-12-01): the
  // till never shows them, nor a category that holds nothing else. They come
  // in the order set in the arrange mode (owner, 2026-12-12).
  const sellable = useMemo(() => products.filter(isSellable).sort(byTillOrder), [products]);

  const categories = useMemo(() => {
    const map = new Map<string, { ar: string; en: string }>();
    for (const p of sellable) {
      if (!map.has(p.category_ar)) {
        map.set(p.category_ar, { ar: p.category_ar, en: p.category_en });
      }
    }
    // Tabs follow the order set in Inventory > Categories (R1.11c); names not
    // found there (older data) keep their first-seen order at the end.
    const order = new Map(categoryList.map((c) => [c.name_ar, c.sort_order]));
    const firstSeen = Array.from(map.keys());
    return Array.from(map.entries())
      .sort(([a], [b]) => {
        const byOrder = (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER);
        return byOrder !== 0 ? byOrder : firstSeen.indexOf(a) - firstSeen.indexOf(b);
      })
      .map(([key, val]) => ({
        key,
        label: isAr ? val.ar : val.en,
      }));
  }, [sellable, categoryList, isAr]);

  const tileColourOf = useMemo(() => {
    const byCategory = new Map(categories.map((cat, index) => [cat.key, tileColourAt(index)]));
    return (category: string) => byCategory.get(category) ?? 'bg-slate-500';
  }, [categories]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sellable.filter((p) => {
      const catMatch =
        selectedCategory === 'all' || p.category_ar === selectedCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        p.name_ar.toLowerCase().includes(q) ||
        p.name_en.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category_ar.toLowerCase().includes(q)
      );
    });
  }, [sellable, search, selectedCategory]);

  const addProductToCart = (product: Product) => {
    if (availableOf(product) <= 0) {
      onNotify(
        isAr
          ? `الصنف "${product.name_ar}" غير متوفر في المخزون`
          : `"${product.name_en}" is out of stock`,
        'error'
      );
      return;
    }

    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (existing) {
        if (existing.qty + 1 > availableOf(product)) {
          onNotify(
            isAr
              ? `الحد الأقصى المتوفر في المخزون هو ${product.stock_qty}`
              : `Maximum available stock is ${product.stock_qty}`,
            'error'
          );
          return prev;
        }
        return prev.map((l) =>
          l.product.id === product.id ? { ...l, qty: l.qty + 1 } : l
        );
      }
      return [...prev, { product, qty: 1 }];
    });
  };

  const updateCartQty = (productId: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.product.id !== productId) return line;
          const nextQty = line.qty + delta;
          if (nextQty <= 0) return null;
          if (nextQty > availableOf(line.product)) {
            onNotify(
              isAr
                ? `المخزون المتاح ${line.product.stock_qty} فقط`
                : `Only ${line.product.stock_qty} available in stock`,
              'error'
            );
            return line;
          }
          return { ...line, qty: nextQty };
        })
        .filter((x): x is CartLine => x !== null)
    );
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    const match = sellable.find((p) => p.sku === code);
    if (match) {
      addProductToCart(match);
      setBarcodeInput('');
    } else {
      onNotify(
        isAr ? `لم يتم العثور على باركود: ${code}` : `Barcode not found: ${code}`,
        'error'
      );
    }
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

  const handleCompleteCheckout = async () => {
    if (cart.length === 0 || submitting) return;
    if (invoiceSubtype === '0100000' && !customerId) {
      onNotify(
        isAr
          ? 'يرجى اختيار عميل مسجل لإصدار الفاتورة الضريبية B2B'
          : 'Select a B2B customer for a Standard Tax Invoice',
        'error'
      );
      return;
    }
    // Same rule as the server (D12): checked here first so a rejected sale
    // never reaches the server and the cart stays intact.
    if (invoiceSubtype === '0100000') {
      const buyer = customers.find((c) => c.id === customerId);
      if (!isValidVatNumber(buyer?.vat_number)) {
        onNotify(
          isAr
            ? 'الفاتورة الضريبية تتطلب رقماً ضريبياً صحيحاً للعميل (15 رقماً يبدأ وينتهي بـ 3)'
            : 'A tax invoice requires the customer to have a valid 15-digit VAT number (starting and ending with 3)',
          'error'
        );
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

  const handleHoldCurrentCart = async () => {
    if (cart.length === 0 || holding) return;
    setHolding(true);
    try {
      const ok = await onHoldCart({
        label: isAr
          ? `سلة معلقة (${cart.length} أصناف)`
          : `Held Order (${cart.length} items)`,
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
      onNotify(isAr ? 'تم تعليق الفاتورة بنجاح' : 'Order placed on hold');
    } finally {
      setHolding(false);
    }
  };

  const handleResumeHeldCart = async (hc: HeldCart) => {
    if (busyHeldCartId !== null) return;
    const items = parseHeldCartItems(hc.items_json);
    if (!items) {
      onNotify(
        isAr ? 'تعذر قراءة الفاتورة المعلقة' : 'This held order could not be read',
        'error'
      );
      return;
    }
    if (
      cart.length > 0 &&
      !(await confirm({ title: t.replaceCartTitle, message: t.replaceCartMessage, confirmLabel: t.replaceCartConfirm }))
    ) {
      return;
    }
    setBusyHeldCartId(hc.id);
    try {
      // Remove it from the held list first, so the same order cannot be resumed twice.
      if (!(await onDeleteHeldCart(hc.id))) return;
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
      setShowHeldDrawer(false);
    } finally {
      setBusyHeldCartId(null);
    }
  };

  const handleDiscardHeldCart = async (hc: HeldCart) => {
    if (busyHeldCartId !== null) return;
    if (!(await confirm({ title: t.deleteHeldCartTitle(hc.label), confirmLabel: t.confirmDelete, tone: 'danger' }))) {
      return;
    }
    setBusyHeldCartId(hc.id);
    try {
      await onDeleteHeldCart(hc.id);
    } finally {
      setBusyHeldCartId(null);
    }
  };

  const customerChecks = formatErrors(fieldsOf(newCustomer, { name_ar: 'arabic', vat_number: 'vat' }), lang, customerTried);

  const handleSaveNewCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomerTried(true);
    if (!customerChecks.ok || !newCustomer.name_ar.trim() || savingCustomer) return;
    setSavingCustomer(true);
    let id = 0;
    try {
      id = await onCreateCustomer(newCustomer);
    } finally {
      setSavingCustomer(false);
    }
    // Keep the form open with what was typed when the customer was not saved.
    if (!id) return;
    setCustomerId(id);
    setShowNewCustomer(false);
    setCustomerTried(false);
    setNewCustomer({
      name_ar: '',
      name_en: '',
      vat_number: '',
      cr_number: '',
      address_ar: '',
      phone: '',
    });
  };

  /** The arrange mode's save: the categories, then the products; one message once both are saved. */
  const saveArrangement = async (order: TillOrder): Promise<boolean> => {
    if (order.categories && !(await onReorderCategories?.(order.categories))) return false;
    if (order.products && !(await onReorderProducts?.(order.products))) return false;
    onNotify(t.arrangementSaved);
    return true;
  };

  return (
    // Till layout (SUNMI T2, 1920×1080 touch): products on the start side, the
    // cart on the end side. On large screens the till fills the height App
    // gives it and the page itself never scrolls: the search and categories
    // stay on top while only the product grid scrolls under them (owner,
    // 2026-11-29), and the cart scrolls on its own.
    <div className="flex flex-col lg:flex-row gap-4 lg:flex-1 lg:min-h-0">
      {arranging && (
        <Suspense fallback={<div className="w-full lg:flex-1 p-12 text-center text-base text-slate-500">{t.arrangeLoading}</div>}>
          <TillArrange
            lang={lang}
            products={products}
            categories={categoryList}
            colourOf={tileColourOf}
            onSave={saveArrangement}
            onClose={() => setArranging(false)}
          />
        </Suspense>
      )}

      {/* Main Catalog & Scanner Column: hidden, not unmounted, while arranging (the search and tab stay). */}
      <div className={`w-full lg:flex-1 min-w-0 flex-col gap-4 lg:min-h-0 ${arranging ? 'hidden' : 'flex'}`}>
        {/* Scanner & Search Bar */}
        <div className="shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 space-y-3">
          <div className="flex flex-col md:flex-row gap-3">
            <form onSubmit={handleBarcodeSubmit} className="flex-3 min-w-0 flex gap-2">
              <div className="relative flex-1">
                <Barcode className="w-5 h-5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
                <input
                  ref={barcodeRef}
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder={t.barcodePlaceholder}
                  className="w-full h-12 ps-10 pe-3 text-base font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700/30 focus:border-emerald-700"
                />
              </div>
              <button
                type="submit"
                className="h-12 px-5 text-sm font-semibold bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white rounded-xl transition-colors whitespace-nowrap shrink-0"
              >
                {t.addByBarcode}
              </button>
            </form>

            {/* Shares the row with the barcode field: a fixed width left the
                barcode field a few letters wide beside the side navigation. */}
            <div className="relative md:flex-2 md:min-w-0">
              <Search className="w-5 h-5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.searchProducts}
                className="w-full h-12 ps-10 pe-3 text-base bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700/30 focus:border-emerald-700"
              />
            </div>

            {canArrange && (
              <button
                type="button"
                onClick={() => setArranging(true)}
                title={t.arrangeProducts}
                aria-label={t.arrangeProducts}
                className="inline-flex items-center justify-center gap-2 h-12 min-w-12 px-3 2xl:px-4 text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 active:bg-emerald-100 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-300 dark:hover:border-emerald-800"
              >
                <ArrowUpDown className="w-5 h-5 shrink-0" aria-hidden="true" />
                {/* Icon only beside the side navigation, as the fullscreen button. */}
                <span className="hidden 2xl:inline">{t.arrangeProducts}</span>
              </button>
            )}

            {onToggleFullscreen && (
              <button
                type="button"
                onClick={onToggleFullscreen}
                title={
                  isFullscreen
                    ? isAr
                      ? 'إظهار القوائم والهيدر (Esc)'
                      : 'Show navigation & header (Esc)'
                    : isAr
                    ? 'تكبير شاشة البيع وإخفاء كافة القوائم'
                    : 'Sell-only fullscreen mode'
                }
                aria-label={
                  isFullscreen
                    ? isAr
                      ? 'إظهار القوائم'
                      : 'Exit Fullscreen'
                    : isAr
                    ? 'شاشة البيع فقط'
                    : 'Sell Fullscreen'
                }
                className={`inline-flex items-center justify-center gap-2 h-12 min-w-12 px-3 2xl:px-4 text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
                  isFullscreen
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white hover:opacity-90'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-300 dark:hover:border-emerald-800'
                }`}
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="w-5 h-5 shrink-0" />
                    <span>{isAr ? 'إظهار القوائم' : 'Exit Fullscreen'}</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                    {/* Icon only beside the side navigation on the till, so the
                        barcode field keeps its width (owner, 2026-11-29); the
                        name stays in the tooltip and for screen readers. The
                        way back ("إظهار القوائم") always shows its text. */}
                    <span className="hidden 2xl:inline">{isAr ? 'شاشة البيع فقط' : 'Sell Fullscreen'}</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Category Filter Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`${CHOICE_BASE} gap-2 min-h-12 px-4 ${selectedCategory === 'all' ? CHOICE_ON : CHOICE_OFF}`}
            >
              <LayoutGrid className="w-5 h-5 shrink-0" aria-hidden="true" />
              {t.allCategories}
            </button>
            {categories.map((cat) => (
              <button
                key={cat.key}
                type="button"
                onClick={() => setSelectedCategory(cat.key)}
                className={`${CHOICE_BASE} gap-2 min-h-12 px-4 ${selectedCategory === cat.key ? CHOICE_ON : CHOICE_OFF}`}
              >
                <span aria-hidden="true" className={`w-3 h-3 rounded-full shrink-0 ${tileColourOf(cat.key)}`} />
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Product Grid: the only part of this column that scrolls. `contain`
            keeps a swipe at its top from reaching the page, where Android
            Chrome would take it as pull-to-refresh and reload mid-sale. */}
        <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto overscroll-contain">
          {filteredProducts.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center">
              <p className="text-base text-slate-500">
                {isAr ? 'لا توجد أصناف مطابقة للبحث' : 'No matching products found'}
              </p>
            </div>
          ) : (
            // As many columns as fit (about 7 beside the cart at 1920px).
            <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3">
              {filteredProducts.map((product) => {
                const priceInclVat = product.sell_price; // the sell price includes VAT (D5)
                const isOut = availableOf(product) <= 0;
                const isLow =
                  holdsStock(product) &&
                  product.stock_qty > 0 &&
                  product.stock_qty <= product.min_stock_alert;
                const name = isAr ? product.name_ar : product.name_en;
                const picture = productImageUrl(product);

                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={isOut}
                    onClick={() => addProductToCart(product)}
                    className={`group text-start bg-white dark:bg-slate-900 border rounded-2xl p-2.5 transition-colors flex flex-col gap-2 ${
                      isOut
                        ? 'border-slate-200 dark:border-slate-800 opacity-55 cursor-not-allowed'
                        : 'border-slate-200 dark:border-slate-800 hover:border-emerald-600 dark:hover:border-emerald-500 active:border-emerald-600 active:bg-emerald-50 dark:active:bg-emerald-950/40 active:scale-[0.99]'
                    }`}
                  >
                    {picture ? (
                      // Its picture beside the name (owner, 2026-12-12, option b): the card keeps its size.
                      <div className="flex items-start gap-2">
                        <img
                          src={picture}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="w-16 h-16 shrink-0 rounded-xl object-cover bg-slate-100 dark:bg-slate-800"
                        />
                        <h3 className="min-w-0 text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-3">{name}</h3>
                      </div>
                    ) : (
                      <>
                        <div
                          aria-hidden="true"
                          className={`h-20 rounded-xl flex items-center justify-center text-3xl font-bold text-white ${tileColourOf(product.category_ar)}`}
                        >
                          {initialOf(name)}
                        </div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 min-h-10">{name}</h3>
                      </>
                    )}
                    <div
                      className={`text-xs font-medium tabular-nums truncate ${
                        isOut
                          ? 'text-red-600 dark:text-red-400'
                          : isLow
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isOut
                        ? t.outOfStock
                        : holdsStock(product)
                        ? `${t.stockLabel} ${product.stock_qty} ${isAr ? product.unit_ar : product.unit_en}${isLow ? ` (${t.lowStock})` : ''}`
                        : // A dish holds no stock: the line stays, empty, so the cards keep one height.
                          '\u00a0'}
                    </div>
                    <div className="mt-auto text-lg font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                      {formatMoney(priceInclVat, lang)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Checkout & Cart Sidebar */}
      {/* The till's full height in three parts: the header on top, the total
          and the checkout button pinned at the bottom, and between them the
          lines (which take the free space), invoice type, discount and payment,
          which scroll together when the screen is short. The checkout button
          is therefore always in view. */}
      <div className="w-full lg:w-100 xl:w-110 shrink-0 flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl lg:min-h-0 lg:overflow-hidden">
        {/* Cart Header */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {t.currentOrder}
            </h2>
            <span className="min-w-7 h-7 px-2 inline-flex items-center justify-center rounded-full bg-emerald-600 text-white text-sm font-bold tabular-nums">
              {cart.reduce((count, line) => count + line.qty, 0)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {canHold && heldCarts.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHeldDrawer(!showHeldDrawer)}
                className="min-h-10 px-3 rounded-lg text-sm font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 active:bg-amber-100 whitespace-nowrap shrink-0"
              >
                {t.heldOrders} ({heldCarts.length})
              </button>
            )}
            {cart.length > 0 && (
              <>
                {canHold && (
                  <button
                    type="button"
                    disabled={holding || submitting}
                    onClick={() => void handleHoldCurrentCart()}
                    className="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-lg text-sm font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 active:bg-slate-200 dark:active:bg-slate-700 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <PauseCircle className="w-4 h-4" />
                    {t.holdCart}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="min-h-10 px-3 rounded-lg text-sm font-semibold bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 active:bg-red-100 whitespace-nowrap shrink-0"
                >
                  {t.clearCart}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Middle: scrolls when the screen is too short for all of it. */}
        <div className="flex-1 flex flex-col gap-3 px-4 py-3 lg:min-h-0 lg:overflow-y-auto overscroll-contain">
          {/* Held Carts List */}
          {canHold && showHeldDrawer && heldCarts.length > 0 && (
            <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t.heldOrders}
              </div>
              {heldCarts.map((hc) => (
                <div
                  key={hc.id}
                  className="flex items-center justify-between gap-2 text-sm py-1.5 border-b border-slate-200 dark:border-slate-800 last:border-0"
                >
                  <span className="truncate">{hc.label}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyHeldCartId !== null}
                      onClick={() => void handleResumeHeldCart(hc)}
                      className="min-h-10 px-3 rounded-lg bg-emerald-600 active:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
                    >
                      {t.resumeOrder}
                    </button>
                    <button
                      type="button"
                      disabled={busyHeldCartId !== null}
                      onClick={() => void handleDiscardHeldCart(hc)}
                      title={isAr ? 'حذف الفاتورة المعلقة' : 'Delete held order'}
                      className="w-10 h-10 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 active:bg-red-50 dark:active:bg-red-950/40 disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Invoice Type (B2C vs B2B) */}
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setInvoiceSubtype('0200000')}
                className={`${CHOICE_BASE} min-h-12 px-2 ${invoiceSubtype === '0200000' ? CHOICE_ON : CHOICE_OFF}`}
              >
                {t.b2cSimplified}
              </button>
              <button
                type="button"
                onClick={() => setInvoiceSubtype('0100000')}
                className={`${CHOICE_BASE} min-h-12 px-2 ${invoiceSubtype === '0100000' ? CHOICE_ON : CHOICE_OFF}`}
              >
                {t.b2bStandard}
              </button>
            </div>

            {invoiceSubtype === '0100000' && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center gap-2">
                  <select
                    value={customerId ?? ''}
                    onChange={(e) => setCustomerId(Number(e.target.value) || null)}
                    className="flex-1 min-w-0 h-12 text-base bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3"
                  >
                    <option value="">{t.selectCustomer}</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {isAr ? c.name_ar : c.name_en} ({c.vat_number})
                      </option>
                    ))}
                  </select>
                  {canAddCustomer && (
                    <button
                      type="button"
                      onClick={() => setShowNewCustomer(!showNewCustomer)}
                      className="w-12 h-12 shrink-0 inline-flex items-center justify-center border border-slate-200 dark:border-slate-800 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 dark:active:bg-slate-700"
                      title={t.addCustomer}
                      aria-label={t.addCustomer}
                    >
                      <UserPlus className="w-5 h-5" />
                    </button>
                  )}
                </div>

                {canAddCustomer && showNewCustomer && (
                  <form
                    onSubmit={handleSaveNewCustomer}
                    className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2"
                  >
                    <input
                      required
                      type="text"
                      placeholder={isAr ? 'اسم المنشأة (عربي)' : 'Company Name (AR)'}
                      value={newCustomer.name_ar}
                      onChange={(e) =>
                        setNewCustomer({ ...newCustomer, name_ar: e.target.value })
                      }
                      aria-invalid={customerChecks.errors.name_ar ? true : undefined}
                      className="w-full h-11 text-base px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                    />
                    {customerChecks.errors.name_ar && <p className="text-xs text-red-600 dark:text-red-400">{customerChecks.errors.name_ar}</p>}
                    <input
                      required
                      type="text"
                      placeholder={isAr ? 'الرقم الضريبي (15 خانة)' : 'VAT Number (15 digits)'}
                      {...keypadFor('vat')}
                      value={newCustomer.vat_number}
                      onChange={(e) =>
                        setNewCustomer({ ...newCustomer, vat_number: typedValue('vat', e.target.value) })
                      }
                      aria-invalid={customerChecks.errors.vat_number ? true : undefined}
                      className="w-full h-11 text-base font-mono px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                    />
                    {customerChecks.errors.vat_number && <p className="text-xs text-red-600 dark:text-red-400">{customerChecks.errors.vat_number}</p>}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowNewCustomer(false)}
                        className="min-h-10 px-4 text-sm font-semibold text-slate-600 dark:text-slate-300 rounded-lg active:bg-slate-100 dark:active:bg-slate-800"
                      >
                        {isAr ? 'إلغاء' : 'Cancel'}
                      </button>
                      <button
                        type="submit"
                        disabled={savingCustomer}
                        className="min-h-10 px-4 text-sm font-semibold bg-emerald-700 active:bg-emerald-800 text-white rounded-lg disabled:opacity-50"
                      >
                        {isAr ? 'حفظ' : 'Save'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>

          {/* Cart Line Items */}
          <div className="flex-1 min-h-32 max-h-80 lg:max-h-none overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800">
            {cart.length === 0 ? (
              // Small enough for the lines area's minimum height even with the
              // large font setting, so the empty cart shows no scrollbar.
              <div className="min-h-full flex flex-col items-center justify-center gap-1.5 py-3 text-center">
                <ShoppingBag className="w-8 h-8 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <div className="text-base font-semibold text-slate-600 dark:text-slate-300">
                  {t.emptyCartTitle}
                </div>
                <p className="text-sm text-slate-400 px-4">{t.emptyCartHint}</p>
              </div>
            ) : (
              cart.map((line) => {
                const lineTotalInclVat = roundMoney(line.product.sell_price * line.qty);
                return (
                  <div
                    key={line.product.id}
                    className="py-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {isAr ? line.product.name_ar : line.product.name_en}
                      </div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums">
                        {line.product.sell_price.toFixed(2)} × {line.qty}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.product.id, -1)}
                        className="w-11 h-11 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 dark:active:bg-slate-700"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-8 text-center text-base font-mono font-bold tabular-nums">
                        {line.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.product.id, 1)}
                        className="w-11 h-11 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 dark:active:bg-slate-700"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="text-sm font-mono font-bold text-slate-900 dark:text-white w-20 text-end tabular-nums">
                      {lineTotalInclVat.toFixed(2)}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Discount & Payment Method */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            {canDiscount && (
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="pos-discount" className="text-sm text-slate-600 dark:text-slate-400">
                  {t.discount}
                </label>
                <input
                  id="pos-discount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.5"
                  onKeyDown={numberKeys()}
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  className="w-28 h-11 text-end text-base font-mono px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 tabular-nums"
                />
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`${CHOICE_BASE} flex-col gap-1 min-h-14 px-2 ${paymentMethod === 'cash' ? CHOICE_ON : CHOICE_OFF}`}
              >
                <Wallet className="w-5 h-5" />
                {t.cash}
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('card')}
                className={`${CHOICE_BASE} flex-col gap-1 min-h-14 px-2 ${paymentMethod === 'card' ? CHOICE_ON : CHOICE_OFF}`}
              >
                <CreditCard className="w-5 h-5" />
                {t.card}
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('split')}
                className={`${CHOICE_BASE} flex-col gap-1 min-h-14 px-2 ${paymentMethod === 'split' ? CHOICE_ON : CHOICE_OFF}`}
              >
                <Split className="w-5 h-5" />
                {t.split}
              </button>
            </div>

            {(paymentMethod === 'cash' || paymentMethod === 'split') && (
              <div className="flex items-center justify-between gap-3">
                <label className="text-sm text-slate-600 dark:text-slate-400">
                  {t.cashPaid}
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="1"
                  onKeyDown={numberKeys()}
                  placeholder={totals.grandTotal.toFixed(2)}
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                  className="w-32 h-11 text-end text-base font-mono px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 tabular-nums"
                />
              </div>
            )}

            {changeDue > 0 && (
              <div className="flex justify-between text-sm font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                <span>{t.changeDue}</span>
                <span className="font-mono">{formatMoney(changeDue, lang)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer: the total and the checkout button, always in view. */}
        <div className="shrink-0 px-4 pt-3 pb-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          {/* Totals Summary */}
          <div className="space-y-1.5 text-sm tabular-nums">
            <div className="flex justify-between text-slate-500 dark:text-slate-400">
              <span>{t.subtotal}</span>
              <span className="font-mono">{formatMoney(totals.subtotal, lang)}</span>
            </div>
            <div className="flex justify-between text-slate-500 dark:text-slate-400">
              <span>{t.vatAmount}</span>
              <span className="font-mono">{formatMoney(totals.vat, lang)}</span>
            </div>
            <div className="flex items-baseline justify-between text-lg font-bold text-slate-900 dark:text-white pt-2 border-t border-slate-100 dark:border-slate-800">
              <span>{t.grandTotal}</span>
              <span className="text-3xl font-mono text-emerald-700 dark:text-emerald-400">
                {formatMoney(totals.grandTotal, lang)}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={cart.length === 0 || submitting}
            onClick={handleCompleteCheckout}
            className="w-full shrink-0 min-h-14 py-4 px-4 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white text-lg font-bold rounded-xl transition-colors whitespace-nowrap"
          >
            {submitting
              ? t.processing
              : t.checkoutBtnDirect}
          </button>
        </div>
      </div>
    </div>
  );
}
