// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PosTerminalView } from '../../src/features/pos/PosTerminalView.tsx';
import { InventoryView } from '../../src/features/inventory/InventoryView.tsx';
import { PurchasesView } from '../../src/features/purchases/PurchasesView.tsx';
import { SalesView } from '../../src/features/sales/SalesView.tsx';
import type { Product } from '../../shared/types.ts';
import { CATEGORIES, CUSTOMER, PRODUCT, SETTINGS, admin, callback, cashier, fakeExport, fakeSalesFigures, fakeLedger, fakePurchases, resolves, typeProductNumbers, withQueries } from './fixtures.ts';

// Product kinds (owner, 2026-12-01): a dish is sold without stock, a raw
// material is bought and counted but never shown for sale.

const DISH: Product = { ...PRODUCT, id: 31, sku: 'SHAW-1', name_ar: 'شاورما', name_en: 'Shawarma', kind: 'dish', stock_qty: 0, min_stock_alert: 0, unit_ar: 'ساندويتش', unit_en: 'Sandwich' };
const RAW: Product = {
  ...PRODUCT,
  id: 32,
  sku: 'MEAT-1',
  name_ar: 'لحم غنم',
  name_en: 'Lamb Meat',
  kind: 'raw',
  sell_price: 0,
  stock_qty: 15,
  category_id: 5,
  category_ar: 'مواد خام',
  category_en: 'Raw materials',
};
const WATER: Product = { ...PRODUCT, id: 33, sku: 'WATER-1', name_ar: 'ماء', name_en: 'Water', kind: 'stocked', stock_qty: 48 };
const PRODUCTS = [DISH, RAW, WATER];

describe('the till', () => {
  function renderPos() {
    const handlers = { onCheckout: resolves(true), onHoldCart: resolves(true), onDeleteHeldCart: resolves(true), onCreateCustomer: resolves(0), onNotify: callback() };
    render(<PosTerminalView lang="en" currentUser={cashier()} products={PRODUCTS} customers={[CUSTOMER]} heldCarts={[]} {...handlers} />);
    return handlers;
  }

  it('never shows a raw material, nor a category holding only raw materials', () => {
    renderPos();
    expect(screen.queryByRole('button', { name: /Lamb Meat/ })).toBeNull();
    expect(screen.queryByText('Raw materials')).toBeNull();
    expect(screen.getByRole('button', { name: /Water/ })).toBeTruthy();
  });

  it('sells a dish that holds no stock, as many as asked, showing no balance', async () => {
    const { onCheckout } = renderPos();
    const card = screen.getByRole('button', { name: /Shawarma/ });
    expect(card.hasAttribute('disabled')).toBe(false);
    expect(card.textContent).not.toMatch(/Out of stock|Stock/i);
    fireEvent.click(card);
    fireEvent.click(card);
    fireEvent.click(card);
    fireEvent.click(screen.getByRole('button', { name: 'Dine-in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pay Cash' }));
    await waitFor(() => expect(onCheckout).toHaveBeenCalledWith(expect.objectContaining({ items: [{ product_id: DISH.id, qty: 3 }] })));
  });
});

describe('the inventory screen', () => {
  function renderInventory() {
    const handlers = {
      onCreateProduct: resolves(true),
      onUpdateProduct: resolves(true),
      onStockMovement: resolves(true),
      onCreateCategory: resolves(0),
      onUpdateCategory: resolves(true),
      onDeleteCategory: resolves(true),
      onReorderCategories: resolves(true),
    };
    render(<InventoryView lang="ar" currentUser={admin()} products={PRODUCTS} categories={CATEGORIES} movements={[]} canViewCost {...handlers} />);
    return handlers;
  }
  const dialog = () => screen.getByRole('dialog');
  const hasField = (label: string) => within(dialog()).queryByText(label, { selector: 'label' }) !== null;
  const openNew = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: '+ إضافة صنف جديد' }));
    fireEvent.change(within(dialog()).getByText('الاسم بالعربية', { selector: 'label' }).parentElement!.querySelector('input')!, { target: { value: name } });
  };
  const save = () => fireEvent.click(within(dialog()).getByRole('button', { name: 'حفظ الصنف' }));

  it('starts a new product as a stocked item, as before', () => {
    renderInventory();
    openNew('مياه');
    expect(within(dialog()).getByRole('button', { name: 'صنف مخزني' }).getAttribute('aria-pressed')).toBe('true');
    expect(hasField('الرصيد الافتتاحي')).toBe(true);
  });

  it('adds a dish without opening stock or a low-stock alert', async () => {
    const { onCreateProduct } = renderInventory();
    openNew('كبسة');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'طبق' }));
    expect(within(dialog()).getByText(/يُحضَّر عند الطلب/)).toBeTruthy();
    expect(hasField('الرصيد الافتتاحي')).toBe(false);
    expect(hasField('حد التنبيه الأدنى')).toBe(false);
    expect(hasField('سعر البيع (شامل الضريبة)')).toBe(true);
    typeProductNumbers();
    save();
    await waitFor(() =>
      expect(onCreateProduct).toHaveBeenCalledWith(expect.objectContaining({ name_ar: 'كبسة', kind: 'dish', stock_qty: 0, min_stock_alert: 0, sell_price: 15 }))
    );
  });

  it('adds a raw material without a sell price', async () => {
    const { onCreateProduct } = renderInventory();
    openNew('رز');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'مادة خام' }));
    expect(hasField('سعر البيع (شامل الضريبة)')).toBe(false);
    expect(hasField('الرصيد الافتتاحي')).toBe(true);
    typeProductNumbers();
    save();
    await waitFor(() => expect(onCreateProduct).toHaveBeenCalledWith(expect.objectContaining({ name_ar: 'رز', kind: 'raw', sell_price: 0, stock_qty: 25 })));
  });

  it('lists a dish with no balance and nothing to restock, and marks a raw material', () => {
    renderInventory();
    const dishRow = screen.getByText('شاورما').closest('tr')!;
    expect(within(dishRow).getByText('طبق')).toBeTruthy();
    expect(within(dishRow).getByText('يُحضَّر عند الطلب')).toBeTruthy();
    expect(within(dishRow).queryByRole('button', { name: /توريد/ })).toBeNull();
    const rawRow = screen.getByText('لحم غنم').closest('tr')!;
    expect(within(rawRow).getByText('مادة خام')).toBeTruthy();
    expect(within(rawRow).getByRole('button', { name: /توريد/ })).toBeTruthy();
  });

  it('counts only what holds stock as out of stock', () => {
    renderInventory();
    // The dish has 0 but holds no stock; the raw material and the water have some.
    expect(screen.getByText('أصناف منتهية المخزون').parentElement!.textContent).toContain('0');
  });
});

describe('purchases and back-office sales', () => {
  it('buys raw materials and stocked items, never a dish', () => {
    render(
      withQueries()(
        <PurchasesView lang="ar" currentUser={admin()} products={PRODUCTS} suppliers={[{ id: 4, name_ar: 'مورد', name_en: 'Supplier', vat_number: '', cr_number: '', phone: '', email: '', address_ar: '', created_at: '2026-11-01T08:00:00.000Z' }]} {...fakePurchases([])} onCreatePurchase={resolves(true)} onPayPurchase={resolves(true)} onVoidPurchase={resolves(true)} onCreateSupplier={resolves(0)} onNotify={callback()} />
      )
    );
    fireEvent.click(screen.getByRole('button', { name: '+ فاتورة شراء جديدة' }));
    const options = [...within(screen.getByRole('dialog')).getByRole('combobox', { name: 'الصنف المستلم' }).querySelectorAll('option')].map((o) => o.textContent ?? '');
    expect(options.some((o) => o.includes('لحم غنم'))).toBe(true);
    expect(options.some((o) => o.includes('ماء'))).toBe(true);
    expect(options.some((o) => o.includes('شاورما'))).toBe(false);
  });

  it('sells dishes and stocked items by hand, never a raw material', () => {
    render(withQueries()(<SalesView lang="ar" currentUser={admin()} settings={SETTINGS} products={PRODUCTS} customers={[CUSTOMER]} invoices={[]} canViewCost onLoadInvoices={fakeLedger([])} onExportInvoices={fakeExport([])} {...fakeSalesFigures([], PRODUCTS)} onCreateSale={resolves(true)} onCreditNote={resolves(true)} onCreateCustomer={resolves(0)} onUpdateCustomer={resolves(true)} onOpenReceipt={callback()} onNotify={callback()} />));
    fireEvent.click(screen.getByRole('button', { name: '+ فاتورة مبيعات' }));
    const options = [...within(screen.getByRole('dialog')).getByRole('combobox', { name: 'الصنف' }).querySelectorAll('option')];
    const dish = options.find((o) => o.textContent?.includes('شاورما'))!;
    expect(dish.disabled).toBe(false);
    expect(dish.textContent).not.toContain('متوفر');
    expect(options.some((o) => o.textContent?.includes('ماء') && o.textContent.includes('متوفر: 48'))).toBe(true);
    expect(options.some((o) => o.textContent?.includes('لحم غنم'))).toBe(false);
  });
});
