// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AuthUser, Category, Product } from '../../shared/types.ts';
import { PosTerminalView } from '../../src/features/pos/PosTerminalView.tsx';
import { byTillOrder, mergeOrder, moveItem, orderChanged } from '../../src/till-order.ts';
import { admin, callback, cashier, CATEGORIES, CUSTOMER, DRINK, PRODUCT, resolves } from './fixtures.ts';

// The till's arrange mode (owner, 2026-12-12, options 1a 2a 3a 4a): products
// and category tabs dragged into place, saved for every device by whoever
// manages the stock. jsdom has no layout, so a drag is played by calling the
// drag's end as dnd-kit would; the rest is the real screen.

type DragEnd = (event: { active: { id: number }; over: { id: number } | null }) => void;
const dnd = vi.hoisted(() => ({ ends: {} as Record<string, DragEnd | undefined> }));
vi.mock('@dnd-kit/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dnd-kit/core')>();
  const { createElement } = await import('react');
  const Real = actual.DndContext;
  return {
    ...actual,
    DndContext: (props: Parameters<typeof Real>[0]) => {
      dnd.ends[String(props.id)] = props.onDragEnd as DragEnd | undefined;
      return createElement(Real, props);
    },
  };
});

const drag = (context: 'products' | 'categories', id: number, overId: number) =>
  act(() => dnd.ends[`till-arrange-${context}`]?.({ active: { id }, over: { id: overId } }));

// Places: soup, juice, rice (raw, never on the till), chicken.
const SOUP: Product = { ...PRODUCT, id: 13, sku: 'DISH-002', name_ar: 'شوربة', name_en: 'Lentil Soup', sort_order: 1 };
const JUICE: Product = { ...DRINK, sort_order: 2 };
const RICE: Product = { ...PRODUCT, id: 14, sku: 'RAW-001', name_ar: 'أرز', name_en: 'Rice', kind: 'raw', category_id: 3, category_ar: 'مواد خام', category_en: 'Raw', sort_order: 3 };
const CHICKEN: Product = { ...PRODUCT, sort_order: 4 };
// Drinks, Dishes, then Raw, which holds only a raw material: no tab on the till.
const RAW_CATEGORY: Category = { ...CATEGORIES[0], id: 3, name_ar: 'مواد خام', name_en: 'Raw', sort_order: 3 };

function renderTill({ user = admin(), handlers = true, reorderProducts = resolves(true), reorderCategories = resolves(true) }: { user?: AuthUser; handlers?: boolean; reorderProducts?: ReturnType<typeof resolves<boolean>>; reorderCategories?: ReturnType<typeof resolves<boolean>> } = {}) {
  const onNotify = callback();
  const onCheckout = resolves(true);
  render(
    <PosTerminalView
      lang="en"
      currentUser={user}
      products={[CHICKEN, JUICE, SOUP, RICE]}
      categories={[...CATEGORIES, RAW_CATEGORY]}
      customers={[CUSTOMER]}
      heldCarts={[]}
      onCheckout={onCheckout}
      onHoldCart={resolves(true)}
      onDeleteHeldCart={resolves(true)}
      onCreateCustomer={resolves(0)}
      {...(handlers ? { onReorderProducts: reorderProducts, onReorderCategories: reorderCategories } : {})}
      onNotify={onNotify}
    />
  );
  return { onNotify, onCheckout, reorderProducts, reorderCategories };
}

const productNames = (root: HTMLElement) =>
  within(root)
    .getAllByRole('button')
    .map((b) => b.textContent ?? '')
    .flatMap((text) => ['Lentil Soup', 'Fresh Juice', 'Grilled Chicken', 'Rice'].filter((name) => text.includes(name)));
const openArrange = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Arrange products' }));
  return screen.findByRole('region', { name: 'Arranging the products' });
};

describe('the till order helpers', () => {
  it('orders by place, ties and products without one by id', () => {
    const list = [{ id: 5, sort_order: 2 }, { id: 9, sort_order: 1 }, { id: 3, sort_order: 2 }, { id: 1 }];
    expect([...list].sort(byTillOrder).map((p) => p.id)).toEqual([1, 9, 3, 5]);
  });

  it('moves items of a subset among the places the subset holds, the rest staying', () => {
    expect(moveItem([1, 2, 3, 4], 3, 0)).toEqual([4, 1, 2, 3]);
    expect(moveItem([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4]);
    expect(moveItem([1, 2], 5, 0)).toEqual([1, 2]);
    expect(mergeOrder([10, 20, 30, 40, 50], [40, 20])).toEqual([10, 40, 30, 20, 50]);
    expect(orderChanged([1, 2], [1, 2])).toBe(false);
    expect(orderChanged([1, 2], [2, 1])).toBe(true);
  });
});

describe('the till in its order', () => {
  it('shows the products by their place, never a raw material', () => {
    renderTill({ user: cashier() });
    expect(productNames(document.body)).toEqual(['Lentil Soup', 'Fresh Juice', 'Grilled Chicken']);
  });

  it('offers the arrange mode to whoever manages the stock, never to a cashier', () => {
    renderTill({ user: cashier() });
    expect(screen.queryByRole('button', { name: 'Arrange products' })).toBeNull();
  });

  it('offers no arrange mode when the screen is given no way to save it', () => {
    renderTill({ handlers: false });
    expect(screen.queryByRole('button', { name: 'Arrange products' })).toBeNull();
  });
});

describe('the arrange mode', () => {
  it('adds nothing to the cart on a tap, and closes without saving when nothing moved', async () => {
    const { onNotify, onCheckout, reorderProducts, reorderCategories } = renderTill();
    const arrange = await openArrange();
    expect(productNames(arrange)).toEqual(['Lentil Soup', 'Fresh Juice', 'Grilled Chicken']);
    fireEvent.click(within(arrange).getByRole('button', { name: 'Lentil Soup' }));
    expect(screen.getByText('Cart is empty')).toBeTruthy();

    fireEvent.click(within(arrange).getByRole('button', { name: 'Save order' }));
    expect(screen.queryByRole('region', { name: 'Arranging the products' })).toBeNull();
    expect(reorderProducts).not.toHaveBeenCalled();
    expect(reorderCategories).not.toHaveBeenCalled();
    expect(onNotify).not.toHaveBeenCalled();
    expect(onCheckout).not.toHaveBeenCalled();
  });

  it('moves a product among all of them and saves every active product, the raw material in its place', async () => {
    const { onNotify, reorderProducts, reorderCategories } = renderTill();
    const arrange = await openArrange();
    drag('products', CHICKEN.id, SOUP.id);
    expect(productNames(arrange)).toEqual(['Grilled Chicken', 'Lentil Soup', 'Fresh Juice']);

    await act(async () => fireEvent.click(within(arrange).getByRole('button', { name: 'Save order' })));
    expect(reorderProducts).toHaveBeenCalledWith([CHICKEN.id, SOUP.id, RICE.id, JUICE.id]);
    expect(reorderCategories).not.toHaveBeenCalled();
    expect(onNotify).toHaveBeenCalledWith('Product order saved');
    expect(screen.queryByRole('region', { name: 'Arranging the products' })).toBeNull();
  });

  it("moves a category's products among themselves", async () => {
    const { reorderProducts } = renderTill();
    const arrange = await openArrange();
    fireEvent.click(within(arrange).getByRole('button', { name: 'Dishes' }));
    expect(productNames(arrange)).toEqual(['Lentil Soup', 'Grilled Chicken']);
    drag('products', CHICKEN.id, SOUP.id);
    expect(productNames(arrange)).toEqual(['Grilled Chicken', 'Lentil Soup']);

    await act(async () => fireEvent.click(within(arrange).getByRole('button', { name: 'Save order' })));
    // The juice keeps the second place, the rice the third.
    expect(reorderProducts).toHaveBeenCalledWith([CHICKEN.id, JUICE.id, RICE.id, SOUP.id]);
  });

  it('moves a category tab and keeps a category the till does not show in its place', async () => {
    const { onNotify, reorderProducts, reorderCategories } = renderTill();
    const arrange = await openArrange();
    const tabs = () => within(arrange).getAllByRole('button').map((b) => b.getAttribute('aria-label')).filter((name) => name === 'Dishes' || name === 'Drinks');
    expect(tabs()).toEqual(['Drinks', 'Dishes']);
    drag('categories', 1, 2);
    expect(tabs()).toEqual(['Dishes', 'Drinks']);

    await act(async () => fireEvent.click(within(arrange).getByRole('button', { name: 'Save order' })));
    expect(reorderCategories).toHaveBeenCalledWith([1, 2, 3]);
    expect(reorderProducts).not.toHaveBeenCalled();
    expect(onNotify).toHaveBeenCalledWith('Product order saved');
  });

  it('stays open when the save is refused, and Cancel leaves without saving', async () => {
    const { onNotify, reorderProducts } = renderTill({ reorderProducts: resolves(false) });
    const arrange = await openArrange();
    drag('products', CHICKEN.id, SOUP.id);
    await act(async () => fireEvent.click(within(arrange).getByRole('button', { name: 'Save order' })));
    expect(reorderProducts).toHaveBeenCalledTimes(1);
    expect(onNotify).not.toHaveBeenCalled();
    expect(screen.getByRole('region', { name: 'Arranging the products' })).toBe(arrange);

    fireEvent.click(within(arrange).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('region', { name: 'Arranging the products' })).toBeNull();
    expect(reorderProducts).toHaveBeenCalledTimes(1);
  });
});
