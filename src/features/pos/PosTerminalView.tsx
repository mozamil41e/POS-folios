import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthUser, Category, Customer, HeldCart, Language, Product } from '../../../shared/types';
import { isSellable } from '../../../shared/constants';
import { hasPermission } from '../../../shared/permissions';
import { lazyScreen } from '../../stale-build';
import { byTillOrder } from '../../till-order';
import type { HeldCartPayload } from '../sales/actions';
import type { CustomerPayload, SalePayload } from '../sales/types';
import { CartLines } from './CartLines';
import { CartPanel } from './CartPanel';
import { CatalogBar } from './CatalogBar';
import { CustomerPicker } from './CustomerPicker';
import type { HeldCartItem } from './held-carts';
import { HeldCarts } from './HeldCarts';
import { posMessages } from './messages';
import { PaymentPanel } from './PaymentPanel';
import { ProductGrid } from './ProductGrid';
import { ShiftBar } from './ShiftBar';
import { shiftMessages } from '../shifts/messages';
import type { TillShift } from '../shifts/useTillShift';
import { tileColourAt } from './till-look';
import type { TillOrder } from './TillArrange';
import { useCart } from './useCart';

export { tileColourAt };
export type { CartLine } from './useCart';

// The arrange mode and its drag library load only when opened (owner, 2026-12-12).
const TillArrange = lazyScreen(() => import('./TillArrange').then((m) => m.TillArrange));

const NO_CATEGORIES: Category[] = [];

interface PosTerminalViewProps {
  lang: Language;
  /** Buttons for discount, hold and new customer follow this user's permissions. */
  currentUser: AuthUser;
  products: Product[];
  /** Gives the order of the category tabs (Inventory > Categories). */
  categories?: Category[];
  customers: Customer[];
  heldCarts: HeldCart[];
  onCheckout: (payload: SalePayload) => Promise<boolean>;
  onHoldCart: (payload: HeldCartPayload) => Promise<boolean>;
  onDeleteHeldCart: (id: number) => Promise<boolean>;
  onCreateCustomer: (payload: CustomerPayload) => Promise<number>;
  /** The till's order (owner, 2026-12-12): with inventory.manage, the arrange mode saves through these. */
  onReorderProducts?: (ids: number[]) => Promise<boolean>;
  onReorderCategories?: (ids: number[]) => Promise<boolean>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  /**
   * The drawer's shift (owner, 2026-12-16): with shifts.operate, its bar on top
   * of the cart, and no payment while none is open. Left out, the till leaves
   * the shift to the server (SHIFT_REQUIRED).
   */
  shift?: TillShift;
}

/**
 * The till (R4.6f: split into src/features/pos/, unchanged): the catalog on
 * the start side, the cart on the end side, and the arrange mode in place of
 * the catalog while it is open. The sale itself is in useCart.
 */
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
  shift,
}: PosTerminalViewProps) {
  const words = posMessages[lang];
  const isAr = lang === 'ar';
  const barcodeRef = useRef<HTMLInputElement>(null);
  // The server enforces these too; hiding the controls keeps cashiers out of dead ends.
  const canDiscount = hasPermission(currentUser, 'pos.discount');
  const canHold = hasPermission(currentUser, 'pos.hold');
  const canAddCustomer = hasPermission(currentUser, 'customers.manage');
  const canArrange = hasPermission(currentUser, 'inventory.manage') && onReorderProducts !== undefined && onReorderCategories !== undefined;
  const [arranging, setArranging] = useState(false);

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const tillShift = shift?.canOperate ? shift : undefined;
  // A refused sale may mean the shift was closed on another device: ask for it again.
  const checkout = tillShift
    ? async (payload: SalePayload) => {
        const sold = await onCheckout(payload);
        if (!sold) tillShift.onReload();
        return sold;
      }
    : onCheckout;
  const payBlockedReason =
    tillShift && tillShift.status === 'ready'
      ? !tillShift.current
        ? shiftMessages[lang].payNeedsShift
        : tillShift.current.expired
          ? shiftMessages[lang].payShiftExpired
          : undefined
      : undefined;
  const sale = useCart({ lang, customers, canDiscount, onCheckout: checkout, onHoldCart, onNotify });
  const [showHeldDrawer, setShowHeldDrawer] = useState(false);
  const [showNewCustomer, setShowNewCustomer] = useState(false);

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

  /** A scanned or typed code: its product goes into the cart, or the cashier hears it was not found. */
  const scan = (code: string) => {
    const match = sellable.find((p) => p.sku === code);
    if (match) {
      sale.add(match);
      return true;
    }
    onNotify(words.barcodeNotFound(code), 'error');
    return false;
  };

  const restoreHeldCart = (hc: HeldCart, items: HeldCartItem[]) => {
    sale.restore(hc, items, sellable);
    setShowHeldDrawer(false);
  };

  /** The arrange mode's save: the categories, then the products; one message once both are saved. */
  const saveArrangement = async (order: TillOrder): Promise<boolean> => {
    if (order.categories && !(await onReorderCategories?.(order.categories))) return false;
    if (order.products && !(await onReorderProducts?.(order.products))) return false;
    onNotify(words.arrangementSaved);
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
        <Suspense fallback={<div className="w-full lg:flex-1 p-12 text-center text-base text-slate-500">{words.arrangeLoading}</div>}>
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
        <CatalogBar
          lang={lang}
          barcodeRef={barcodeRef}
          onScan={scan}
          search={search}
          onSearch={setSearch}
          canArrange={canArrange}
          onArrange={() => setArranging(true)}
          isFullscreen={isFullscreen}
          onToggleFullscreen={onToggleFullscreen}
          categories={categories}
          selectedCategory={selectedCategory}
          onSelectCategory={setSelectedCategory}
          colourOf={tileColourOf}
        />
        <ProductGrid lang={lang} products={filteredProducts} colourOf={tileColourOf} onAdd={sale.add} />
      </div>

      <CartPanel
        lang={lang}
        itemCount={sale.cart.reduce((count, line) => count + line.qty, 0)}
        hasLines={sale.cart.length > 0}
        heldCount={heldCarts.length}
        canHold={canHold}
        onToggleHeld={() => setShowHeldDrawer(!showHeldDrawer)}
        onHold={sale.hold}
        onClear={sale.clear}
        holding={sale.holding}
        submitting={sale.submitting}
        totals={sale.totals}
        orderType={sale.orderType}
        onOrderType={sale.chooseOrderType}
        orderTypeMissing={sale.orderTypeMissing}
        payingWith={sale.payingWith}
        onPay={sale.checkout}
        top={tillShift && <ShiftBar lang={lang} shift={tillShift} />}
        payBlockedReason={payBlockedReason}
      >
        <HeldCarts
          lang={lang}
          heldCarts={heldCarts}
          open={canHold && showHeldDrawer}
          cartHasLines={sale.cart.length > 0}
          onDeleteHeldCart={onDeleteHeldCart}
          onRestore={restoreHeldCart}
          onNotify={onNotify}
        />
        <CustomerPicker
          lang={lang}
          customers={customers}
          invoiceSubtype={sale.invoiceSubtype}
          onSubtype={sale.setInvoiceSubtype}
          customerId={sale.customerId}
          onCustomer={sale.setCustomerId}
          canAddCustomer={canAddCustomer}
          showNewCustomer={showNewCustomer}
          onShowNewCustomer={setShowNewCustomer}
          onCreateCustomer={onCreateCustomer}
        />
        <CartLines lang={lang} cart={sale.cart} onQty={sale.changeQty} />
        <PaymentPanel
          lang={lang}
          canDiscount={canDiscount}
          discountInput={sale.discountInput}
          onDiscount={sale.setDiscountInput}
          cashTendered={sale.cashTendered}
          onCashTendered={sale.setCashTendered}
          grandTotal={sale.totals.grandTotal}
          changeDue={sale.changeDue}
        />
      </CartPanel>
    </div>
  );
}
