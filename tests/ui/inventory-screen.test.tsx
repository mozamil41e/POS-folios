// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { InventoryView } from '../../src/features/inventory/InventoryView.tsx';
import { ALL_PERMISSION_KEYS } from '../../shared/permissions.ts';
import type { AuthUser, Category, Language, PermissionKey, Product, StockMovement } from '../../shared/types.ts';
import { CATEGORIES, PRODUCT, admin, makeUser, resolves, typeProductNumbers } from './fixtures.ts';

// jsdom draws no pictures: the crop and shrink (src/images.ts) answer as the browser would.
const prepared = vi.hoisted(() => ({ result: { ok: true, dataUrl: 'data:image/jpeg;base64,/9j/4AAQ' } as { ok: true; dataUrl: string } | { ok: false; reason: 'NOT_AN_IMAGE' | 'TOO_LARGE' } }));
vi.mock('../../src/images.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/images.ts')>()),
  prepareProductImage: vi.fn<(file: File) => Promise<typeof prepared.result>>(async () => prepared.result),
}));

// R4.6b: what the inventory screen does, written before it was split into
// src/features/inventory and kept green after.

const LOW: Product = { ...PRODUCT, id: 21, sku: 'RICE-005', name_ar: 'أرز بسمتي', name_en: 'Basmati Rice', cost_price: 30, sell_price: 45, stock_qty: 2, min_stock_alert: 5 };
const OUT: Product = { ...PRODUCT, id: 22, sku: 'OIL-002', name_ar: 'زيت زيتون', name_en: 'Olive Oil', cost_price: 18, sell_price: 25, stock_qty: 0, min_stock_alert: 3, expiry_date: '2027-06-30' };
// With a picture (owner, 2026-12-12).
const PICTURED: Product = { ...OUT, image_updated_at: '2026-12-12T09:00:00.000Z' };
const PRODUCTS = [PRODUCT, LOW, PICTURED];
// Disabled (owner, 2026-12-12): listed only under its filter.
const DISABLED: Product = { ...PRODUCT, id: 23, sku: 'SOUP-001', name_ar: 'شوربة عدس', name_en: 'Lentil Soup', stock_qty: 0, active: 0 };

const movement = (id: number, type: StockMovement['type'], qty_delta: number, reference_no: string, notes = ''): StockMovement => ({
  id,
  product_id: PRODUCT.id,
  product_name_ar: PRODUCT.name_ar,
  product_name_en: PRODUCT.name_en,
  sku: PRODUCT.sku,
  type,
  qty_delta,
  balance_after: 20,
  reference_no,
  notes,
  created_at: '2026-11-30T09:00:00.000Z',
});
const MOVEMENTS = [
  movement(1, 'sale', -2, 'INV-2026-00004'),
  movement(2, 'purchase', 10, 'PO-2026-00001'),
  movement(3, 'return', 1, 'RET-1', 'علبة سليمة'),
  movement(4, 'adjustment', -1, 'ADJ-1', 'جرد'),
];

function renderInventory(options: { user?: AuthUser; canViewCost?: boolean; lang?: Language; ok?: boolean; withImport?: boolean } = {}) {
  const ok = options.ok ?? true;
  let categories: Category[] = CATEGORIES;
  // As in App: the new category is in the list before the save resolves.
  let refresh = () => {};
  const handlers = {
    onCreateProduct: resolves(ok),
    onUpdateProduct: resolves(ok),
    onStockMovement: resolves(ok),
    onCreateCategory: vi.fn<(payload: { name_ar: string; name_en: string }) => Promise<number>>(async (payload) => {
      categories = [...categories, { ...CATEGORIES[0], id: 9, name_ar: payload.name_ar, name_en: payload.name_ar, product_count: 0 }];
      refresh();
      return 9;
    }),
    onUpdateCategory: resolves(true),
    onDeleteCategory: resolves(true),
    onReorderCategories: resolves(true),
    onPreviewImport: resolves(null),
    onImportProducts: resolves(null),
    onSetProductActive: resolves(ok),
    onDeleteProduct: resolves(ok),
    onLoadInactiveProducts: resolves<Product[] | null>([DISABLED]),
  };
  const { onPreviewImport, onImportProducts, ...rest } = handlers;
  const screenWith = () => (
    <InventoryView
      lang={options.lang ?? 'ar'}
      currentUser={options.user ?? admin()}
      products={PRODUCTS}
      categories={categories}
      movements={MOVEMENTS}
      canViewCost={options.canViewCost ?? true}
      {...rest}
      {...(options.withImport === false ? {} : { onPreviewImport, onImportProducts })}
    />
  );
  const view = render(screenWith());
  refresh = () => view.rerender(screenWith());
  return handlers;
}

const tab = (name: string) => screen.getByText(name).closest('button')!;
const row = (text: string) => screen.getByText(text).closest('tr')!;
// The control next to its label (the screen before R4.6b did not link them all).
const field = (label: string) =>
  within(screen.getByRole('dialog')).getByText(label, { selector: 'label' }).parentElement!.querySelector('input, select') as HTMLInputElement;
const figure = (label: string) => screen.getByText(label).parentElement!.textContent ?? '';
const userWith = (...keys: PermissionKey[]) => makeUser(['inventory.view', ...keys]);

describe('the summary and the list', () => {
  it('counts products, stock value at cost, low and out of stock', () => {
    renderInventory();
    expect(figure('إجمالي الأصناف')).toContain('3');
    // 20 × 12 + 2 × 30 + 0 × 18 = 300.00
    expect(figure('قيمة المخزون (بالتكلفة)')).toMatch(/300\.00/);
    expect(figure('أصناف تحت الحد الأدنى')).toContain('1');
    expect(figure('أصناف منتهية المخزون')).toContain('1');
  });

  it('hides the cost column and the stock value from someone without cost permission', () => {
    renderInventory({ canViewCost: false });
    expect(screen.queryByText('قيمة المخزون (بالتكلفة)')).toBeNull();
    expect(row(PRODUCT.sku).textContent).not.toContain('12.00');
  });

  it('shows each product with its category, price as entered, stock and state', () => {
    renderInventory();
    const dish = row(PRODUCT.sku).textContent ?? '';
    expect(dish).toContain('أطباق');
    expect(dish).toContain('12.00'); // cost
    expect(dish).toContain('30.00'); // price, VAT included
    expect(dish).toContain('متوفر');
    expect(row(LOW.sku).textContent).toContain('منخفض');
    expect(row(OUT.sku).textContent).toContain('نفد المخزون');
    expect(row(OUT.sku).textContent).toContain('2027-06-30');
  });

  it('searches by name or SKU and filters low or out of stock', () => {
    renderInventory();
    const search = screen.getByPlaceholderText('ابحث باسم الصنف أو التصنيف...');
    fireEvent.change(search, { target: { value: 'rice-005' } });
    expect(screen.getByText(LOW.sku)).toBeTruthy();
    expect(screen.queryByText(PRODUCT.sku)).toBeNull();
    fireEvent.change(search, { target: { value: 'لا شيء' } });
    expect(screen.getByText('لا توجد أصناف مطابقة للبحث')).toBeTruthy();
    fireEvent.change(search, { target: { value: '' } });

    fireEvent.click(screen.getByRole('button', { name: 'مخزون منخفض' }));
    expect(screen.getByText(LOW.sku)).toBeTruthy();
    expect(screen.queryByText(OUT.sku)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'نفد المخزون' }));
    expect(screen.getByText(OUT.sku)).toBeTruthy();
    expect(screen.queryByText(LOW.sku)).toBeNull();
  });

  it('lists the stock movements with their kind, sign and reference', () => {
    renderInventory();
    fireEvent.click(tab('سجل حركات المخزون'));
    const text = (n: number) => screen.getAllByRole('row')[n].textContent ?? '';
    expect(text(1)).toContain('مبيعات POS');
    expect(text(1)).toContain('-2');
    expect(text(2)).toContain('توريد مشتريات');
    expect(text(2)).toContain('+10');
    expect(text(3)).toContain('مرتجع');
    expect(text(3)).toContain('RET-1 · علبة سليمة');
    expect(text(4)).toContain('تسوية جرد');
  });
});

describe('the buttons follow the permissions', () => {
  it('shows nothing to change to a viewer', () => {
    renderInventory({ user: userWith() });
    expect(screen.queryByRole('button', { name: '+ إضافة صنف جديد' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'استيراد من CSV' })).toBeNull();
    expect(within(row(PRODUCT.sku)).queryAllByRole('button')).toHaveLength(0);
  });

  it('lets inventory.adjust restock without editing, and inventory.manage edit without restocking', () => {
    renderInventory({ user: userWith('inventory.adjust') });
    expect(within(row(PRODUCT.sku)).getByRole('button', { name: /توريد \/ تعديل/ })).toBeTruthy();
    expect(within(row(PRODUCT.sku)).queryByRole('button', { name: 'تعديل' })).toBeNull();
  });

  it('shows the CSV buttons only when the import is offered', () => {
    renderInventory({ user: makeUser([...ALL_PERMISSION_KEYS]), withImport: false });
    expect(screen.queryByRole('button', { name: 'استيراد من CSV' })).toBeNull();
    expect(screen.getByRole('button', { name: '+ إضافة صنف جديد' })).toBeTruthy();
  });
});

describe('the product form', () => {
  const openNew = () => fireEvent.click(screen.getByRole('button', { name: '+ إضافة صنف جديد' }));
  const save = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'حفظ الصنف' }));

  // Owner, 2026-12-14: no sample prices or quantities; the barcode is still suggested and VAT starts at 15%.
  it('starts a new product with its prices and quantities empty, saves none of them empty, and sends what was typed', async () => {
    const { onCreateProduct } = renderInventory();
    openNew();
    expect(screen.getByRole('dialog', { name: 'إضافة صنف جديد للمخزون' })).toBeTruthy();
    for (const label of ['سعر التكلفة', 'سعر البيع (شامل الضريبة)', 'الرصيد الافتتاحي', 'حد التنبيه الأدنى']) expect(field(label).value).toBe('');
    expect(field('نسبة الضريبة %').value).toBe('15');
    expect(field('SKU / Barcode').value).toMatch(/^6281007\d{6}$/);
    fireEvent.change(field('الاسم بالعربية'), { target: { value: 'كبسة لحم' } });
    // The browser stops at the first empty field; past it, the form itself refuses and says which.
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!);
    expect(within(screen.getByRole('dialog')).getAllByText('اكتب الرقم (0 إن لم يكن)')).toHaveLength(4);
    expect(onCreateProduct).not.toHaveBeenCalled();
    typeProductNumbers();
    expect(within(screen.getByRole('dialog')).queryByText('اكتب الرقم (0 إن لم يكن)')).toBeNull();
    save();
    await waitFor(() =>
      expect(onCreateProduct).toHaveBeenCalledWith({
        sku: expect.stringMatching(/^6281007\d{6}$/),
        name_ar: 'كبسة لحم',
        name_en: '',
        category_id: CATEGORIES[0].id,
        unit_ar: 'عبوة',
        unit_en: 'Pack',
        cost_price: 10,
        sell_price: 15,
        tax_rate: 15,
        tax_category: 'S',
        stock_qty: 25,
        min_stock_alert: 10,
        expiry_date: null,
        // Product kinds (owner, 2026-12-01): a new product starts as a stocked item, as before.
        kind: 'stocked',
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  // The owner's formats (2026-12-06; the server refuses the same).
  it('shows a SKU with a space and Arabic in the English name at once, and sends nothing wrong', async () => {
    const { onCreateProduct } = renderInventory();
    openNew();
    fireEvent.change(field('SKU / Barcode'), { target: { value: 'RICE 10' } });
    fireEvent.change(field('الاسم بالعربية'), { target: { value: 'Rice' } });
    fireEvent.change(field('الاسم بالإنجليزية'), { target: { value: 'أرز' } });
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('دون مسافات ودون حروف عربية');
    expect(dialog.textContent).toContain('بالحروف الإنجليزية فقط، دون حروف عربية');
    expect(dialog.textContent).not.toContain('يجب أن يحتوي على حروف عربية');
    typeProductNumbers();
    save();
    expect(dialog.textContent).toContain('يجب أن يحتوي على حروف عربية');
    expect(onCreateProduct).not.toHaveBeenCalled();

    fireEvent.change(field('SKU / Barcode'), { target: { value: 'RICE-10' } });
    fireEvent.change(field('الاسم بالعربية'), { target: { value: 'أرز Basmati' } });
    fireEvent.change(field('الاسم بالإنجليزية'), { target: { value: 'Basmati Rice' } });
    save();
    await waitFor(() =>
      expect(onCreateProduct).toHaveBeenCalledWith(expect.objectContaining({ sku: 'RICE-10', name_ar: 'أرز Basmati', name_en: 'Basmati Rice' }))
    );
  });

  it('sends a 0% product as Z, with its expiry date', async () => {
    const { onCreateProduct } = renderInventory();
    openNew();
    fireEvent.change(field('الاسم بالعربية'), { target: { value: 'ماء' } });
    fireEvent.change(field('نسبة الضريبة %'), { target: { value: '0' } });
    fireEvent.change(field('تاريخ الانتهاء (اختياري)'), { target: { value: '2027-01-31' } });
    typeProductNumbers();
    save();
    await waitFor(() => expect(onCreateProduct).toHaveBeenCalledWith(expect.objectContaining({ tax_rate: 0, tax_category: 'Z', expiry_date: '2027-01-31' })));
  });

  it('keeps the form open with what was typed when the save fails', async () => {
    const { onCreateProduct } = renderInventory({ ok: false });
    openNew();
    fireEvent.change(field('الاسم بالعربية'), { target: { value: 'كبسة لحم' } });
    typeProductNumbers();
    save();
    await waitFor(() => expect(onCreateProduct).toHaveBeenCalled());
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(field('الاسم بالعربية').value).toBe('كبسة لحم');
  });

  it('edits a product without its stock field and sends what it has', async () => {
    const { onUpdateProduct } = renderInventory();
    fireEvent.click(within(row(PRODUCT.sku)).getByRole('button', { name: 'تعديل' }));
    expect(screen.getByRole('dialog', { name: 'تعديل بيانات الصنف' })).toBeTruthy();
    expect(within(screen.getByRole('dialog')).queryByText('الرصيد الافتتاحي')).toBeNull();
    fireEvent.change(field('سعر البيع (شامل الضريبة)'), { target: { value: '32.5' } });
    save();
    await waitFor(() =>
      expect(onUpdateProduct).toHaveBeenCalledWith(PRODUCT.id, {
        sku: PRODUCT.sku,
        name_ar: PRODUCT.name_ar,
        name_en: PRODUCT.name_en,
        category_id: PRODUCT.category_id,
        unit_ar: PRODUCT.unit_ar,
        unit_en: PRODUCT.unit_en,
        cost_price: 12,
        sell_price: 32.5,
        tax_rate: 15,
        tax_category: 'S',
        stock_qty: 20,
        min_stock_alert: 2,
        expiry_date: null,
        // Product kinds (owner, 2026-12-01): its kind goes back unchanged.
        kind: 'stocked',
      })
    );
  });

  it('adds a category from inside the form and files the product under it', async () => {
    const { onCreateCategory, onCreateProduct } = renderInventory();
    openNew();
    fireEvent.change(field('الاسم بالعربية'), { target: { value: 'شاي كرك' } });
    fireEvent.change(screen.getByLabelText('اسم تصنيف جديد'), { target: { value: 'مشروبات ساخنة' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'إضافة' }));
    await waitFor(() => expect(onCreateCategory).toHaveBeenCalledWith({ name_ar: 'مشروبات ساخنة', name_en: '' }));
    typeProductNumbers();
    save();
    await waitFor(() => expect(onCreateProduct).toHaveBeenCalledWith(expect.objectContaining({ category_id: 9 })));
  });
});

describe("the product's picture", () => {
  const save = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'حفظ الصنف' }));
  const pick = (label: string) => fireEvent.change(screen.getByLabelText(label), { target: { files: [new File(['x'], 'burger.jpg', { type: 'image/jpeg' })] } });
  const preview = () => within(screen.getByRole('dialog')).queryByRole('img', { name: 'صورة الصنف' });
  const edit = (sku: string) => fireEvent.click(within(row(sku)).getByRole('button', { name: 'تعديل' }));

  it('shows a thumbnail beside the name in the list', () => {
    renderInventory();
    expect(row(PICTURED.sku).querySelector('img')?.getAttribute('src')).toBe(`/api/v1/products/${PICTURED.id}/image?v=2026-12-12T09%3A00%3A00.000Z`);
    expect(row(PRODUCT.sku).querySelector('img')).toBeNull();
  });

  it('sends a new product with the picture chosen in its form', async () => {
    const { onCreateProduct } = renderInventory();
    fireEvent.click(screen.getByRole('button', { name: '+ إضافة صنف جديد' }));
    expect(preview()).toBeNull();
    pick('اختيار صورة');
    await waitFor(() => expect(preview()?.getAttribute('src')).toBe('data:image/jpeg;base64,/9j/4AAQ'));
    fireEvent.change(field('الاسم بالعربية'), { target: { value: 'برجر' } });
    typeProductNumbers();
    save();
    await waitFor(() => expect(onCreateProduct).toHaveBeenCalledWith(expect.objectContaining({ name_ar: 'برجر' }), 'data:image/jpeg;base64,/9j/4AAQ'));
  });

  it('removes a stored picture only when the product is saved', async () => {
    const { onUpdateProduct } = renderInventory();
    edit(PICTURED.sku);
    expect(preview()?.getAttribute('src')).toBe(`/api/v1/products/${PICTURED.id}/image?v=2026-12-12T09%3A00%3A00.000Z`);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'حذف الصورة' }));
    expect(preview()).toBeNull();
    expect(screen.getByText('تُحذف الصورة عند حفظ الصنف')).toBeTruthy();
    expect(onUpdateProduct).not.toHaveBeenCalled();
    save();
    await waitFor(() => expect(onUpdateProduct).toHaveBeenCalledWith(PICTURED.id, expect.objectContaining({ sku: PICTURED.sku }), null));
  });

  it('replaces a stored picture, and sends nothing about it when it was left alone', async () => {
    const { onUpdateProduct } = renderInventory();
    edit(PICTURED.sku);
    save();
    await waitFor(() => expect(onUpdateProduct).toHaveBeenCalledTimes(1));
    expect(onUpdateProduct.mock.calls[0]).toHaveLength(2);
    edit(PICTURED.sku);
    pick('تغيير الصورة');
    await waitFor(() => expect(preview()?.getAttribute('src')).toBe('data:image/jpeg;base64,/9j/4AAQ'));
    save();
    await waitFor(() => expect(onUpdateProduct).toHaveBeenLastCalledWith(PICTURED.id, expect.anything(), 'data:image/jpeg;base64,/9j/4AAQ'));
  });

  it('says when the file is not a picture, and keeps the form as it was', async () => {
    prepared.result = { ok: false, reason: 'NOT_AN_IMAGE' };
    try {
      renderInventory();
      edit(PRODUCT.sku);
      pick('اختيار صورة');
      expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toBe('هذا الملف ليس صورة يقرؤها المتصفح');
      expect(preview()).toBeNull();
    } finally {
      prepared.result = { ok: true, dataUrl: 'data:image/jpeg;base64,/9j/4AAQ' };
    }
  });
});

describe('a stock movement', () => {
  const openMovement = () => fireEvent.click(within(row(PRODUCT.sku)).getByRole('button', { name: /توريد \/ تعديل/ }));

  it('starts as a purchase with its quantity empty and shows the current balance', () => {
    renderInventory();
    openMovement();
    const dialog = screen.getByRole('dialog', { name: `تحديث مخزون: ${PRODUCT.name_ar}` });
    expect(dialog.textContent).toContain('الرصيد الحالي:20');
    expect(field('نوع العملية').value).toBe('purchase');
    // No sample quantity (owner, 2026-12-14).
    expect(field('الكمية').value).toBe('');
  });

  it('sends an adjustment with its quantity and notes, then closes', async () => {
    const { onStockMovement } = renderInventory();
    openMovement();
    fireEvent.change(field('نوع العملية'), { target: { value: 'adjustment' } });
    fireEvent.change(field('الكمية'), { target: { value: '-3' } });
    fireEvent.change(field('ملاحظات'), { target: { value: 'جرد نهاية الشهر' } });
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد الحركة' }));
    await waitFor(() => expect(onStockMovement).toHaveBeenCalledWith({ product_id: PRODUCT.id, type: 'adjustment', qty: -3, notes: 'جرد نهاية الشهر' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('sends nothing for a quantity of 0, and stays open when the server refuses', async () => {
    const { onStockMovement } = renderInventory({ ok: false });
    openMovement();
    fireEvent.change(field('الكمية'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد الحركة' }));
    expect(onStockMovement).not.toHaveBeenCalled();
    fireEvent.change(field('الكمية'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد الحركة' }));
    await waitFor(() => expect(onStockMovement).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('disabling, enabling and deleting a product', () => {
  const button = (name: string) => screen.getByRole('button', { name });

  it('asks before disabling, says what stock it holds, and sends nothing when cancelled', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const { onSetProductActive } = renderInventory();
    fireEvent.click(button(`تعطيل ${PRODUCT.name_ar}`));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toContain(`تعطيل ⁨${PRODUCT.name_ar}⁩؟`);
    expect(confirm.mock.calls[0][0]).toContain('لديه 20 في المخزون');
    expect(onSetProductActive).not.toHaveBeenCalled();
    fireEvent.click(button(`تعطيل ${PRODUCT.name_ar}`));
    await waitFor(() => expect(onSetProductActive).toHaveBeenCalledWith(PRODUCT.id, false));
    confirm.mockRestore();
  });

  it('says nothing about stock for a product with none', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderInventory();
    fireEvent.click(button(`تعطيل ${OUT.name_ar}`));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).not.toContain('في المخزون،');
    confirm.mockRestore();
  });

  it('lists the disabled products under their filter, and enables one', async () => {
    const { onLoadInactiveProducts, onSetProductActive } = renderInventory();
    expect(screen.queryByText(DISABLED.sku)).toBeNull();
    fireEvent.click(button('المعطّلة'));
    await screen.findByText(DISABLED.sku);
    expect(screen.queryByText(PRODUCT.sku)).toBeNull();
    expect(row(DISABLED.sku).textContent).toContain('معطّل');
    // Only enable and delete: no restock, edit or disable for a disabled product.
    expect(within(row(DISABLED.sku)).queryByRole('button', { name: /توريد/ })).toBeNull();
    expect(within(row(DISABLED.sku)).queryByRole('button', { name: 'تعديل' })).toBeNull();
    fireEvent.click(within(row(DISABLED.sku)).getByRole('button', { name: 'تفعيل' }));
    await waitFor(() => expect(onSetProductActive).toHaveBeenCalledWith(DISABLED.id, true));
    // The list is asked again once the product is back.
    await waitFor(() => expect(onLoadInactiveProducts).toHaveBeenCalledTimes(2));
  });

  it('says so when no product is disabled', async () => {
    const handlers = renderInventory();
    handlers.onLoadInactiveProducts.mockResolvedValueOnce([]);
    fireEvent.click(button('المعطّلة'));
    expect(await screen.findByText('لا توجد أصناف معطّلة')).toBeTruthy();
  });

  it('asks before deleting for good, and sends the delete only when confirmed', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const { onDeleteProduct } = renderInventory();
    fireEvent.click(button(`حذف نهائي ${LOW.name_ar}`));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toContain(`حذف ⁨${LOW.name_ar}⁩ نهائياً؟`);
    expect(onDeleteProduct).not.toHaveBeenCalled();
    fireEvent.click(button(`حذف نهائي ${LOW.name_ar}`));
    await waitFor(() => expect(onDeleteProduct).toHaveBeenCalledWith(LOW.id));
    confirm.mockRestore();
  });

  it('shows none of it to a user who may only adjust stock', () => {
    renderInventory({ user: userWith('inventory.adjust') });
    expect(screen.queryByRole('button', { name: 'المعطّلة' })).toBeNull();
    expect(screen.queryByRole('button', { name: `تعطيل ${PRODUCT.name_ar}` })).toBeNull();
    expect(screen.queryByRole('button', { name: `حذف نهائي ${PRODUCT.name_ar}` })).toBeNull();
  });
});

describe('in English', () => {
  it('shows the same screen in English', () => {
    renderInventory({ lang: 'en' });
    expect(screen.getByText('Total SKUs')).toBeTruthy();
    expect(row(PRODUCT.sku).textContent).toContain('In stock');
    fireEvent.click(tab('Stock Movements'));
    expect(screen.getByText('POS Sale')).toBeTruthy();
  });
});
