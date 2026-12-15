// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { InventoryView } from '../../src/features/inventory/InventoryView.tsx';
import { PurchasesView } from '../../src/features/purchases/PurchasesView.tsx';
import type { Product, Supplier, Unit } from '../../shared/types.ts';
import { CATEGORIES, PRODUCT, admin, callback, fakePurchases, resolves, typeProductNumbers, withQueries } from './fixtures.ts';

// Units of measure on the screens (owner, 2026-12-13, stage A): the product's
// base unit and purchase units, the units tab, and a purchase line bought in
// a unit, with what it adds to stock worked out as the server does.

const at = '2026-12-13T00:00:00.000Z';
const unit = (id: number, code: string | null, name_ar: string, name_en: string, dimension: Unit['dimension'], base_size: number | null): Unit => ({
  id,
  code,
  name_ar,
  name_en,
  dimension,
  base_size,
  created_at: at,
});
const PIECE = unit(1, 'piece', 'حبة', 'Piece', 'count', 1);
const CARTON = unit(3, 'carton', 'كرتونة', 'Carton', 'package', null);
const KG = unit(6, 'kg', 'كجم', 'kg', 'mass', 1000);
const G = unit(7, 'g', 'جم', 'g', 'mass', 1);
const UNITS = [PIECE, CARTON, KG, G];

const WATER: Product = {
  ...PRODUCT,
  id: 41,
  sku: 'WATER-36',
  name_ar: 'ماء',
  name_en: 'Water',
  cost_price: 0.5,
  tax_rate: 15,
  base_unit_id: PIECE.id,
  unit_ar: 'حبة',
  unit_en: 'Piece',
  purchase_units: [{ unit_id: CARTON.id, factor: 36, weighed: 0, is_default: 1 }],
};
const MEAT: Product = {
  ...PRODUCT,
  id: 42,
  sku: 'MEAT-1',
  name_ar: 'لحم',
  name_en: 'Meat',
  kind: 'raw',
  sell_price: 0,
  cost_price: 0.02,
  tax_rate: 15,
  base_unit_id: G.id,
  unit_ar: 'جم',
  unit_en: 'g',
  purchase_units: [{ unit_id: CARTON.id, factor: null, weighed: 1, is_default: 0 }],
};

const dialog = () => screen.getByRole('dialog');

describe('the product form with units', () => {
  const renderForm = (products: Product[] = [WATER]) => {
    const handlers = { onCreateProduct: resolves(true), onUpdateProduct: resolves(true), onStockMovement: resolves(true) };
    render(<InventoryView lang="ar" currentUser={admin()} products={products} categories={CATEGORIES} units={UNITS} movements={[]} canViewCost {...handlers} />);
    return handlers;
  };
  const save = () => fireEvent.click(within(dialog()).getByRole('button', { name: 'حفظ الصنف' }));

  it('starts a new product in pieces and sends the base unit and its purchase units, not the unit text', async () => {
    const { onCreateProduct } = renderForm();
    fireEvent.click(screen.getByRole('button', { name: '+ إضافة صنف جديد' }));
    expect((screen.getByLabelText('وحدة المخزون الأساسية') as HTMLSelectElement).value).toBe(String(PIECE.id));
    fireEvent.change(screen.getByLabelText('الاسم بالعربية'), { target: { value: 'بيبسي' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: '+ وحدة شراء' }));
    fireEvent.change(screen.getByLabelText('وحدة الشراء 1'), { target: { value: String(CARTON.id) } });
    fireEvent.change(screen.getByLabelText('كم حبة في وحدة الشراء 1'), { target: { value: '36' } });
    typeProductNumbers();
    save();
    await waitFor(() => expect(onCreateProduct).toHaveBeenCalled());
    const payload = onCreateProduct.mock.calls[0][0] as Record<string, unknown>;
    expect(payload).toMatchObject({ name_ar: 'بيبسي', base_unit_id: PIECE.id, purchase_units: [{ unit_id: CARTON.id, factor: 36, weighed: false, is_default: true }] });
    expect(payload).not.toHaveProperty('unit_ar');
  });

  it('works out a unit of the same kind by itself, and takes a carton weighed on receipt', async () => {
    const { onCreateProduct } = renderForm();
    fireEvent.click(screen.getByRole('button', { name: '+ إضافة صنف جديد' }));
    fireEvent.change(screen.getByLabelText('الاسم بالعربية'), { target: { value: 'لحم' } });
    fireEvent.change(screen.getByLabelText('وحدة المخزون الأساسية'), { target: { value: String(G.id) } });
    // Grams take decimals in the opening stock.
    expect((screen.getByLabelText('الرصيد الافتتاحي') as HTMLInputElement).step).toBe('0.001');
    fireEvent.click(within(dialog()).getByRole('button', { name: '+ وحدة شراء' }));
    fireEvent.change(screen.getByLabelText('وحدة الشراء 1'), { target: { value: String(KG.id) } });
    expect(dialog().textContent).toContain('= 1000 جم');
    fireEvent.click(within(dialog()).getByRole('button', { name: '+ وحدة شراء' }));
    fireEvent.change(screen.getByLabelText('وحدة الشراء 2'), { target: { value: String(CARTON.id) } });
    fireEvent.click(within(dialog()).getAllByRole('checkbox', { name: 'يُكتب الوزن الفعلي عند الاستلام' })[0]);
    typeProductNumbers();
    save();
    await waitFor(() => expect(onCreateProduct).toHaveBeenCalled());
    expect((onCreateProduct.mock.calls[0][0] as Record<string, unknown>).purchase_units).toEqual([
      { unit_id: KG.id, factor: null, weighed: false, is_default: true },
      { unit_id: CARTON.id, factor: null, weighed: true, is_default: false },
    ]);
  });

  it('shows a product its purchase units, and a dish is sent none', async () => {
    const { onUpdateProduct } = renderForm();
    fireEvent.click(within(screen.getByText(WATER.sku).closest('tr')!).getByRole('button', { name: 'تعديل' }));
    expect((screen.getByLabelText('وحدة الشراء 1') as HTMLSelectElement).value).toBe(String(CARTON.id));
    expect((screen.getByLabelText('كم حبة في وحدة الشراء 1') as HTMLInputElement).value).toBe('36');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'طبق' }));
    expect(screen.queryByLabelText('وحدة الشراء 1')).toBeNull();
    save();
    await waitFor(() => expect(onUpdateProduct).toHaveBeenCalled());
    expect(onUpdateProduct.mock.calls[0][1]).toMatchObject({ kind: 'dish', base_unit_id: PIECE.id, purchase_units: [] });
  });

  it('saves a product whose average cost has 6 decimals, as a carton bought gives it', async () => {
    // 30 for a carton of 36 is 0.833333 a piece: a cost field held to 2 decimals
    // made the browser refuse the whole form (owner's local trial, 2026-12-13).
    const { onUpdateProduct } = renderForm([{ ...WATER, cost_price: 0.833333 }]);
    fireEvent.click(within(screen.getByText(WATER.sku).closest('tr')!).getByRole('button', { name: 'تعديل' }));
    const cost = screen.getByLabelText('سعر التكلفة') as HTMLInputElement;
    expect(cost.value).toBe('0.833333');
    expect(cost.checkValidity()).toBe(true);
    save();
    await waitFor(() => expect(onUpdateProduct).toHaveBeenCalled());
    expect(onUpdateProduct.mock.calls[0][1]).toMatchObject({ cost_price: 0.833333 });
  });
});

describe('the units tab', () => {
  it('lists the units, adds one with its size, and renames one', async () => {
    const onCreateUnit = vi.fn<(payload: unknown) => Promise<number>>(async () => 10);
    const onUpdateUnit = resolves(true);
    render(
      <InventoryView
        lang="ar"
        currentUser={admin()}
        products={[WATER]}
        categories={CATEGORIES}
        units={UNITS}
        movements={[]}
        canViewCost
        onCreateProduct={resolves(true)}
        onUpdateProduct={resolves(true)}
        onStockMovement={resolves(true)}
        onCreateUnit={onCreateUnit}
        onUpdateUnit={onUpdateUnit}
      />
    );
    fireEvent.click(screen.getByRole('tab', { name: /الوحدات/ }));
    const kgRow = screen.getByText('كجم').closest('tr')!;
    expect(kgRow.textContent).toContain('وزن');
    expect(kgRow.textContent).toContain('1000 جم');
    expect(screen.getByText('كرتونة').closest('tr')!.textContent).toContain('لكل صنف');

    fireEvent.click(screen.getByRole('button', { name: 'إضافة وحدة' }));
    fireEvent.change(screen.getByLabelText('اسم الوحدة بالعربية'), { target: { value: 'دزينة' } });
    fireEvent.change(screen.getByLabelText('نوع الوحدة'), { target: { value: 'count' } });
    fireEvent.change(screen.getByLabelText('كم حبة فيها'), { target: { value: '12' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'حفظ' }));
    await waitFor(() => expect(onCreateUnit).toHaveBeenCalledWith({ name_ar: 'دزينة', name_en: '', dimension: 'count', base_size: 12 }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'تعديل اسم حبة' }));
    fireEvent.change(screen.getByLabelText('اسم الوحدة بالعربية'), { target: { value: 'قطعة' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'حفظ' }));
    await waitFor(() => expect(onUpdateUnit).toHaveBeenCalledWith(PIECE.id, { name_ar: 'قطعة', name_en: 'Piece' }));
  });
});

describe('a purchase line in units', () => {
  const SUPPLIER: Supplier = { id: 1, name_ar: 'مورد', name_en: 'Supplier', vat_number: '', cr_number: '', phone: '', email: '', address_ar: '', created_at: at };
  const renderPurchase = () => {
    const handlers = { onCreatePurchase: resolves(true), onPayPurchase: resolves(true), onVoidPurchase: resolves(true), onCreateSupplier: resolves(7), onNotify: callback() };
    render(withQueries()(<PurchasesView lang="ar" currentUser={admin()} products={[WATER, MEAT]} units={UNITS} suppliers={[SUPPLIER]} {...fakePurchases([])} {...handlers} />));
    fireEvent.click(screen.getByRole('button', { name: '+ فاتورة شراء جديدة' }));
    return handlers;
  };
  const addItem = () => fireEvent.click(within(dialog()).getByRole('button', { name: /إضافة صنف/ }));
  const lineRow = (name: string) => within(dialog()).getByText(name).closest('tr')!;
  const save = () => fireEvent.click(within(dialog()).getByRole('button', { name: 'اعتماد فاتورة الشراء وتوريد المخزون' }));

  it('starts in the default carton, says what enters stock, and sends the unit', async () => {
    const { onCreatePurchase } = renderPurchase();
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: /الأسعار شاملة الضريبة/ })); // before VAT
    addItem(); // water
    const row = lineRow('ماء');
    expect((within(row).getByLabelText('وحدة شراء ماء') as HTMLSelectElement).value).toBe(String(CARTON.id));
    // Priced 0, to be typed from the supplier's invoice (owner, 2026-12-15).
    expect((within(row).getByLabelText('سعر ماء') as HTMLInputElement).value).toBe('0');
    fireEvent.change(within(row).getByLabelText('كمية ماء'), { target: { value: '2' } });
    fireEvent.change(within(row).getByLabelText('سعر ماء'), { target: { value: '30' } });
    // 2 cartons of 36 at 30.00 before VAT: 72 pieces at 60 / 72 = 0.833333.
    expect(row.textContent).toContain('يضاف للمخزون: 72 حبة');
    expect(row.textContent).toContain('التكلفة لكل حبة قبل الضريبة: 0.833333');
    save();
    await waitFor(() => expect(onCreatePurchase).toHaveBeenCalled());
    expect((onCreatePurchase.mock.calls[0][0] as { items: unknown[] }).items).toEqual([{ product_id: WATER.id, qty: 2, unit_cost: 30, tax_rate: 15, unit_id: CARTON.id }]);
  });

  // Owner, 2026-12-15 (option 2a): the price typed was for the other unit, so it goes back to 0.
  it('switches back to pieces with the price back to 0, and sends no unit then', async () => {
    const { onCreatePurchase } = renderPurchase();
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: /الأسعار شاملة الضريبة/ }));
    addItem();
    const row = lineRow('ماء');
    fireEvent.change(within(row).getByLabelText('سعر ماء'), { target: { value: '18' } });
    fireEvent.change(within(row).getByLabelText('وحدة شراء ماء'), { target: { value: String(PIECE.id) } });
    expect((within(row).getByLabelText('سعر ماء') as HTMLInputElement).value).toBe('0');
    fireEvent.change(within(row).getByLabelText('سعر ماء'), { target: { value: '0.5' } });
    save();
    await waitFor(() => expect(onCreatePurchase).toHaveBeenCalled());
    expect((onCreatePurchase.mock.calls[0][0] as { items: unknown[] }).items).toEqual([{ product_id: WATER.id, qty: 1, unit_cost: 0.5, tax_rate: 15 }]);
  });

  it('asks a carton of meat for its actual weight, in kilograms or grams', async () => {
    const { onCreatePurchase } = renderPurchase();
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: /الأسعار شاملة الضريبة/ }));
    fireEvent.change(within(dialog()).getByLabelText('الصنف المستلم'), { target: { value: String(MEAT.id) } });
    addItem();
    const row = lineRow('لحم');
    fireEvent.change(within(row).getByLabelText('وحدة شراء لحم'), { target: { value: String(CARTON.id) } });
    fireEvent.change(within(row).getByLabelText('كمية لحم'), { target: { value: '1' } });
    fireEvent.change(within(row).getByLabelText('سعر لحم'), { target: { value: '140' } });
    // No weight yet: said, never assumed.
    expect(row.textContent).toContain('مطلوب: هذه الوحدة تُستلم بالوزن الفعلي');
    fireEvent.change(within(row).getByLabelText('الوزن الفعلي لـ لحم'), { target: { value: '7' } });
    fireEvent.change(within(row).getByLabelText('وحدة الوزن الفعلي لـ لحم'), { target: { value: String(KG.id) } });
    // 7 kg = 7000 g at 140 / 7000 = 0.02 a gram.
    expect(row.textContent).toContain('يضاف للمخزون: 7000 جم');
    expect(row.textContent).toContain('التكلفة لكل جم قبل الضريبة: 0.02');
    save();
    await waitFor(() => expect(onCreatePurchase).toHaveBeenCalled());
    expect((onCreatePurchase.mock.calls[0][0] as { items: unknown[] }).items).toEqual([
      { product_id: MEAT.id, qty: 1, unit_cost: 140, tax_rate: 15, unit_id: CARTON.id, actual_qty: 7, actual_unit_id: KG.id },
    ]);
  });
});
