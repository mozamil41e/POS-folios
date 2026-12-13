// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProductionView } from '../../src/features/production/ProductionView.tsx';
import type { BatchPage, BatchPayload, RecipePayload } from '../../src/features/production/types.ts';
import { describeApiError } from '../../src/api-errors.ts';
import type { Product, ProductionBatch, Recipe, Unit } from '../../shared/types.ts';
import { PRODUCT, withQueries } from './fixtures.ts';

// The production screen (owner, 2026-12-13, stage B): a batch shows what it
// will take beside what is in stock and what it will cost before it is
// confirmed; a short ingredient stops it; recipes are written in any unit of
// the ingredient's kind; a batch is voided with its reason.

const at = '2026-12-13T00:00:00.000Z';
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
const KG = unit(6, 'kg', 'كجم', 'kg', 'mass', 1000);
const G = unit(7, 'g', 'جم', 'g', 'mass', 1);
const UNITS = [PIECE, KG, G];

const item = (id: number, fields: Partial<Product>): Product => ({ ...PRODUCT, id, sku: `P-${id}`, category_id: 1, ...fields });
const MEAT = item(21, { name_ar: 'لحم', name_en: 'Meat', kind: 'raw', base_unit_id: G.id, unit_ar: 'جم', unit_en: 'g', cost_price: 0.02, stock_qty: 2600 });
const BREAD = item(22, { name_ar: 'خبز', name_en: 'Bread', kind: 'raw', base_unit_id: PIECE.id, unit_ar: 'حبة', unit_en: 'Piece', cost_price: 0.25, stock_qty: 60 });
const SKEWER = item(30, { name_ar: 'سيخ أقاشي', name_en: 'Skewer', kind: 'prepared', base_unit_id: PIECE.id, unit_ar: 'حبة', unit_en: 'Piece', cost_price: 0, stock_qty: 0 });
const PRODUCTS = [MEAT, BREAD, SKEWER];

const RECIPE: Recipe = {
  id: 1,
  product_id: SKEWER.id,
  yield_qty: 1,
  notes: '',
  lines: [
    { component_id: MEAT.id, qty: 120, unit_id: KG.id, unit_qty: 0.12 },
    { component_id: BREAD.id, qty: 2, unit_id: PIECE.id, unit_qty: 2 },
  ],
  updated_at: at,
};

const BATCH: ProductionBatch = {
  id: 1,
  batch_number: 'PRD-2026-00001',
  product_id: SKEWER.id,
  sku: SKEWER.sku,
  name_ar: SKEWER.name_ar,
  name_en: SKEWER.name_en,
  unit_ar: 'حبة',
  unit_en: 'Piece',
  qty: 20,
  yield_qty: 1,
  unit_cost: 2.9,
  total_cost: 58,
  notes: '',
  business_date: '2026-12-13',
  created_at: at,
  created_by: 1,
  created_by_name: 'المدير',
  status: 'active',
  void_reason: '',
  voided_at: null,
  voided_by: null,
  voided_by_name: null,
  lines: [
    { component_id: MEAT.id, sku: MEAT.sku, name_ar: 'لحم', name_en: 'Meat', unit_ar: 'جم', unit_en: 'g', qty: 2400, unit_cost: 0.02, line_cost: 48 },
    { component_id: BREAD.id, sku: BREAD.sku, name_ar: 'خبز', name_en: 'Bread', unit_ar: 'حبة', unit_en: 'Piece', qty: 40, unit_cost: 0.25, line_cost: 10 },
  ],
};

function setup(options: { recipes?: Recipe[]; batches?: ProductionBatch[]; canViewCost?: boolean } = {}) {
  const saves = {
    loadRecipes: vi.fn<() => Promise<Recipe[] | null>>(async () => options.recipes ?? [RECIPE]),
    saveRecipe: vi.fn<(id: number, payload: RecipePayload, name: string) => Promise<Recipe | null>>(async () => RECIPE),
    loadBatches: vi.fn<(page: number, size: number) => Promise<BatchPage | null>>(async () => ({ rows: options.batches ?? [], total: (options.batches ?? []).length })),
    createBatch: vi.fn<(payload: BatchPayload) => Promise<ProductionBatch | null>>(async () => BATCH),
    voidBatch: vi.fn<(id: number, reason: string) => Promise<ProductionBatch | null>>(async () => ({ ...BATCH, status: 'void' })),
  };
  const wrap = withQueries();
  render(wrap(<ProductionView lang="ar" products={PRODUCTS} units={UNITS} canViewCost={options.canViewCost ?? true} {...saves} />));
  return saves;
}

const openBatchForm = async () => {
  fireEvent.click(screen.getByRole('button', { name: /دفعة إنتاج جديدة/ }));
  const dialog = await screen.findByRole('dialog');
  // The recipes come with the screen: the product with one is chosen.
  await waitFor(() => expect((within(dialog).getByLabelText('الصنف المحضّر') as HTMLSelectElement).value).toBe(String(SKEWER.id)));
  return dialog;
};

describe('a new batch', () => {
  it('shows what 20 skewers take beside the stock, and their estimated cost, then sends them', async () => {
    const saves = setup();
    await waitFor(() => expect(saves.loadRecipes).toHaveBeenCalled());
    const dialog = await openBatchForm();
    fireEvent.change(within(dialog).getByLabelText(/الكمية المنتجة/), { target: { value: '20' } });
    const rows = within(dialog)
      .getAllByRole('row')
      .slice(1)
      .map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent?.replace(/\s+/g, ' ').trim()).join(' | '));
    // 2400 g × 0.02 = 48.00; 40 breads × 0.25 = 10.00: 58.00 for 20, 2.90 each.
    expect(rows).toEqual(['لحم | 2,400 جم | 2,600 جم | 48.00 ر.س', 'خبز | 40 حبة | 60 حبة | 10.00 ر.س']);
    expect(dialog.textContent).toContain('58.00 ر.س');
    expect(dialog.textContent).toContain('2.90 ر.س');
    fireEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الإنتاج' }));
    await waitFor(() => expect(saves.createBatch).toHaveBeenCalledWith({ product_id: SKEWER.id, qty: 20, notes: '' }));
  });

  it('says what is short and does not send the batch', async () => {
    const saves = setup();
    await waitFor(() => expect(saves.loadRecipes).toHaveBeenCalled());
    const dialog = await openBatchForm();
    // 30 skewers take 3600 g of meat: 2600 g are held.
    fireEvent.change(within(dialog).getByLabelText(/الكمية المنتجة/), { target: { value: '30' } });
    expect(within(dialog).getByRole('alert').textContent).toContain('لا تكفي المواد');
    expect((within(dialog).getByRole('button', { name: 'تأكيد الإنتاج' }) as HTMLButtonElement).disabled).toBe(true);
    expect(saves.createBatch).not.toHaveBeenCalled();
  });

  it('shows a kitchen user the quantities without costs', async () => {
    const saves = setup({ canViewCost: false });
    await waitFor(() => expect(saves.loadRecipes).toHaveBeenCalled());
    const dialog = await openBatchForm();
    fireEvent.change(within(dialog).getByLabelText(/الكمية المنتجة/), { target: { value: '20' } });
    expect(within(dialog).queryByText('التكلفة التقديرية')).toBeNull();
    expect(dialog.textContent).not.toContain('ر.س');
  });

  it('sends a product without a recipe to the recipes tab', async () => {
    const saves = setup({ recipes: [] });
    await waitFor(() => expect(saves.loadRecipes).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /دفعة إنتاج جديدة/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('الصنف المحضّر'), { target: { value: String(SKEWER.id) } });
    expect(dialog.textContent).toContain('ليست له وصفة بعد');
  });
});

describe('the recipes', () => {
  it("writes a recipe in the ingredient's units: 0.12 kg of meat and 2 breads", async () => {
    const saves = setup({ recipes: [] });
    fireEvent.click(screen.getByRole('tab', { name: /الوصفات/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'كتابة الوصفة' }));
    const dialog = await screen.findByRole('dialog');
    // The product itself is never offered as its own ingredient.
    const choices = within(dialog).getByLabelText('المادة 1').querySelectorAll('option');
    expect([...choices].map((o) => o.textContent)).toEqual(['اختر المادة', 'لحم (P-21)', 'خبز (P-22)']);
    fireEvent.change(within(dialog).getByLabelText('المادة 1'), { target: { value: String(MEAT.id) } });
    fireEvent.change(within(dialog).getByLabelText('الوحدة 1'), { target: { value: String(KG.id) } });
    fireEvent.change(within(dialog).getByLabelText('الكمية 1'), { target: { value: '0.12' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /إضافة مكوّن/ }));
    fireEvent.change(within(dialog).getByLabelText('المادة 2'), { target: { value: String(BREAD.id) } });
    fireEvent.change(within(dialog).getByLabelText('الكمية 2'), { target: { value: '2' } });
    // 120 g × 0.02 + 2 × 0.25 = 2.90 a skewer.
    expect(dialog.textContent).toContain('2.90 ر.س');
    fireEvent.click(within(dialog).getByRole('button', { name: 'حفظ الوصفة' }));
    await waitFor(() =>
      expect(saves.saveRecipe).toHaveBeenCalledWith(
        SKEWER.id,
        { yield_qty: 1, notes: '', lines: [{ component_id: MEAT.id, qty: 0.12, unit_id: KG.id }, { component_id: BREAD.id, qty: 2, unit_id: PIECE.id }] },
        'سيخ أقاشي'
      )
    );
  });

  it('refuses half a skewer as what a recipe makes', async () => {
    const saves = setup();
    fireEvent.click(screen.getByRole('tab', { name: /الوصفات/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'تعديل الوصفة' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/عدد الوحدات الناتجة/), { target: { value: '1.5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'حفظ الوصفة' }));
    expect(within(dialog).getByRole('alert').textContent).toContain('عدداً صحيحاً');
    expect(saves.saveRecipe).not.toHaveBeenCalled();
  });
});

describe('a batch made', () => {
  it('shows what it used and is voided with a reason', async () => {
    const saves = setup({ batches: [BATCH] });
    fireEvent.click(await screen.findByRole('button', { name: 'PRD-2026-00001' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('2,400');
    expect(dialog.textContent).toContain('58.00 ر.س');
    fireEvent.click(within(dialog).getByRole('button', { name: /إلغاء الدفعة/ }));
    fireEvent.change(within(dialog).getByLabelText(/سبب الإلغاء/), { target: { value: 'سُجّلت بالخطأ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الإلغاء' }));
    await waitFor(() => expect(saves.voidBatch).toHaveBeenCalledWith(BATCH.id, 'سُجّلت بالخطأ'));
  });
});

describe('the reasons a batch is refused', () => {
  it('lists every short ingredient in the message', () => {
    const text = describeApiError(
      {
        code: 'PRODUCTION_SHORTAGE',
        shortages: [
          { product_id: 21, sku: 'MEAT-1', name_ar: 'لحم', name_en: 'Meat', unit_ar: 'جم', unit_en: 'g', needed: 3600, available: 2600 },
          { product_id: 22, sku: 'MAR-1', name_ar: 'تتبيلة', name_en: 'Marinade', unit_ar: 'جم', unit_en: 'g', needed: 1350, available: 1100 },
        ],
      },
      'ar'
    );
    expect(text?.split('\n')).toEqual([
      'لا تكفي المواد لهذه الدفعة، ولم يُخصم شيء:',
      '⁨MEAT-1⁩ لحم: المطلوب 3,600 جم، المتوفر 2,600 جم',
      '⁨MAR-1⁩ تتبيلة: المطلوب 1,350 جم، المتوفر 1,100 جم',
    ]);
    expect(describeApiError({ code: 'PRODUCT_NOT_PURCHASABLE', line: 2 }, 'ar')).toBe('البند 2: هذا صنف محضّر: يزيد رصيده بالإنتاج ولا يُشترى');
    expect(describeApiError({ code: 'VALIDATION_FAILED', field: 'lines.0.component_id', reason: 'SELF_REFERENCE' }, 'ar')).toBe(
      'سطر المكوّن 1 - المكوّن: لا يكون الصنف مكوّناً في وصفته هو'
    );
  });
});
