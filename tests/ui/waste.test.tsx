// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InventoryView } from '../../src/features/inventory/InventoryView.tsx';
import type { AuthUser, Product, StockMovement, Unit } from '../../shared/types.ts';
import { CATEGORIES, PRODUCT, admin, makeUser, resolves } from './fixtures.ts';

// Waste on the inventory screen (owner, 2026-12-14, stage C; decisions 5a,
// C1a, C2a): a "waste" button per product with stock, a window that takes the
// quantity in the product's unit and one of the five reasons ("other" with a
// note), and says before sending what the server would refuse.

const at = '2026-12-14T00:00:00.000Z';
const unit = (id: number, code: string, name_ar: string, name_en: string, dimension: Unit['dimension'], base_size: number | null): Unit => ({
  id,
  code,
  name_ar,
  name_en,
  dimension,
  base_size,
  created_at: at,
});
const PIECE = unit(1, 'piece', 'حبة', 'Piece', 'count', 1);
const G = unit(7, 'g', 'جم', 'g', 'mass', 1);
const UNITS = [PIECE, G];

const SKEWER: Product = { ...PRODUCT, id: 31, sku: 'SKW', name_ar: 'سيخ أقاشي', name_en: 'Skewer', kind: 'prepared', base_unit_id: PIECE.id, unit_ar: 'حبة', cost_price: 3.395, stock_qty: 17 };
const MEAT: Product = { ...PRODUCT, id: 32, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', kind: 'raw', base_unit_id: G.id, unit_ar: 'جم', cost_price: 0.02, stock_qty: 2600 };
const EMPTY: Product = { ...PRODUCT, id: 33, sku: 'EMPTY', name_ar: 'نفد', name_en: 'Gone', base_unit_id: PIECE.id, stock_qty: 0 };

function renderInventory(options: { user?: AuthUser; canViewCost?: boolean; movements?: StockMovement[] } = {}) {
  const onRecordWaste = resolves(true);
  render(
    <InventoryView
      lang="ar"
      currentUser={options.user ?? admin()}
      products={[SKEWER, MEAT, EMPTY]}
      categories={CATEGORIES}
      units={UNITS}
      movements={options.movements ?? []}
      canViewCost={options.canViewCost ?? true}
      onCreateProduct={resolves(true)}
      onUpdateProduct={resolves(true)}
      onStockMovement={resolves(true)}
      onRecordWaste={onRecordWaste}
    />
  );
  return { onRecordWaste };
}

const openWaste = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: `تسجيل تالف: ${name}` }));
  return screen.getByRole('dialog');
};
const saveButton = (dialog: HTMLElement) => within(dialog).getByRole<HTMLButtonElement>('button', { name: 'تسجيل التالف' });

describe('the waste button', () => {
  it('shows for each product with stock, to who may adjust stock', () => {
    renderInventory();
    expect(screen.getByRole('button', { name: 'تسجيل تالف: سيخ أقاشي' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'تسجيل تالف: لحم' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'تسجيل تالف: نفد' })).toBeNull();
  });

  it('is not there without inventory.adjust', () => {
    renderInventory({ user: makeUser(['inventory.view']) });
    expect(screen.queryByRole('button', { name: /^تسجيل تالف/ })).toBeNull();
  });
});

describe('the waste window', () => {
  it("throws 5 of the 17 skewers away as leftovers: 12 stay, a loss of 16.98 (the manager's test 7)", async () => {
    const { onRecordWaste } = renderInventory();
    const dialog = openWaste('سيخ أقاشي');
    fireEvent.change(within(dialog).getByLabelText('الكمية التالفة'), { target: { value: '5' } });
    // No reason yet: nothing is sent.
    expect(saveButton(dialog).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('السبب'), { target: { value: 'leftover' } });
    expect(dialog.textContent).toMatch(/الرصيد بعد التالف\s*12\s*حبة/);
    expect(dialog.textContent).toMatch(/قيمة الخسارة التقديرية.*16\.98/);
    fireEvent.change(within(dialog).getByLabelText('ملاحظة'), { target: { value: 'بقي من الأمس' } });
    fireEvent.click(saveButton(dialog));
    await waitFor(() => expect(onRecordWaste).toHaveBeenCalledWith({ product_id: SKEWER.id, qty: 5, reason: 'leftover', notes: 'بقي من الأمس' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says what the server would refuse: more than the stock, part of a piece, and "other" without a note', () => {
    const { onRecordWaste } = renderInventory();
    const dialog = openWaste('سيخ أقاشي');
    fireEvent.change(within(dialog).getByLabelText('السبب'), { target: { value: 'spoiled' } });
    fireEvent.change(within(dialog).getByLabelText('الكمية التالفة'), { target: { value: '18' } });
    expect(dialog.textContent).toContain('الكمية أكبر من الرصيد المتاح');
    expect(saveButton(dialog).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('الكمية التالفة'), { target: { value: '1.5' } });
    expect(dialog.textContent).toContain('هذه الوحدة لا تقبل الكسور');
    expect(saveButton(dialog).disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText('الكمية التالفة'), { target: { value: '1' } });
    fireEvent.change(within(dialog).getByLabelText('السبب'), { target: { value: 'other' } });
    expect(within(dialog).getByLabelText('ملاحظة (إلزامية مع «أخرى»)')).toBeTruthy();
    expect(saveButton(dialog).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('ملاحظة (إلزامية مع «أخرى»)'), { target: { value: 'سقط' } });
    expect(saveButton(dialog).disabled).toBe(false);
    expect(onRecordWaste).not.toHaveBeenCalled();
  });

  it('takes part of a gram-counted product, and hides the loss from who may not see costs', async () => {
    const { onRecordWaste } = renderInventory({ canViewCost: false });
    const dialog = openWaste('لحم');
    fireEvent.change(within(dialog).getByLabelText('الكمية التالفة'), { target: { value: '2.5' } });
    fireEvent.change(within(dialog).getByLabelText('السبب'), { target: { value: 'expired' } });
    expect(dialog.textContent).toMatch(/الرصيد بعد التالف\s*2597\.5\s*جم/);
    expect(dialog.textContent).not.toContain('قيمة الخسارة التقديرية');
    fireEvent.click(saveButton(dialog));
    await waitFor(() => expect(onRecordWaste).toHaveBeenCalledWith({ product_id: MEAT.id, qty: 2.5, reason: 'expired', notes: '' }));
  });

  it('lists the five reasons in order', () => {
    renderInventory();
    const dialog = openWaste('لحم');
    const options = [...within(dialog).getByLabelText<HTMLSelectElement>('السبب').options].map((o) => o.textContent);
    expect(options).toEqual(['— اختر السبب —', 'منتهي الصلاحية', 'فاسد / تالف', 'متبقٍّ غير صالح للبيع', 'كسر / انسكاب', 'أخرى']);
  });
});

describe('the stock ledger', () => {
  it('names waste with its reason', () => {
    const movement: StockMovement = {
      id: 1,
      product_id: SKEWER.id,
      product_name_ar: 'سيخ أقاشي',
      product_name_en: 'Skewer',
      sku: 'SKW',
      type: 'waste',
      waste_reason: 'leftover',
      qty_delta: -5,
      balance_after: 12,
      reference_no: 'WST-2026-00001',
      notes: '',
      created_at: at,
    };
    renderInventory({ movements: [movement] });
    fireEvent.click(screen.getByRole('tab', { name: 'سجل حركات المخزون' }));
    const row = screen.getByText(/WST-2026-00001/).closest('tr')?.textContent ?? '';
    expect(row).toMatch(/سيخ أقاشي.*تالف · متبقٍّ غير صالح للبيع.*-5.*12/);
  });
});
