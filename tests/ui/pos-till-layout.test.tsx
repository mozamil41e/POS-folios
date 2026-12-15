// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PosTerminalView, tileColourAt } from '../../src/features/pos/PosTerminalView.tsx';
import { readStoredDarkMode, storeDarkMode, THEME_STORAGE_KEY } from '../../src/theme.ts';
import { callback, cashier, CUSTOMER, DRINK, PRODUCT, resolves } from './fixtures.ts';

// The SUNMI till screen (2026-11-28): presentation only. What the cashier can
// do, and what a sale sends, is covered by pos-terminal.test.tsx and the API tests.
function renderPos(products = [PRODUCT, DRINK]) {
  render(
    <PosTerminalView
      lang="en"
      currentUser={cashier()}
      products={products}
      customers={[CUSTOMER]}
      heldCarts={[]}
      onCheckout={resolves(true)}
      onHoldCart={resolves(true)}
      onDeleteHeldCart={resolves(true)}
      onCreateCustomer={resolves(0)}
      onNotify={callback()}
    />
  );
}

describe('POS till screen', () => {
  it("shows a product's picture beside its name instead of the tile (owner, 2026-12-12, option b)", () => {
    renderPos([PRODUCT, { ...DRINK, image_updated_at: '2026-12-12T09:00:00.000Z' }]);
    const card = screen.getByRole('button', { name: new RegExp(DRINK.name_en) });
    const picture = card.querySelector('img');
    expect(picture?.getAttribute('src')).toBe(`/api/v1/products/${DRINK.id}/image?v=2026-12-12T09%3A00%3A00.000Z`);
    // Decorative (the name is beside it), loaded only when the card is shown.
    expect(picture?.getAttribute('alt')).toBe('');
    expect(picture?.getAttribute('loading')).toBe('lazy');
    expect(card.querySelector('[aria-hidden="true"]')).toBeNull();
    // Without a picture, the coloured tile as before.
    expect(screen.getByRole('button', { name: /Grilled Chicken/ }).querySelector('img')).toBeNull();
  });

  it('starts each product card with a decorative tile in its category colour', () => {
    renderPos();
    const card = screen.getByRole('button', { name: /Grilled Chicken/ });
    const tile = card.querySelector('[aria-hidden="true"]');
    expect(tile?.textContent).toBe('G');
    // The tile is not read out: the card's name still starts with the product.
    expect(screen.getByRole('button', { name: /^Grilled Chicken/ })).toBe(card);
    // Same colour as the dot on the product's category tab.
    const tabDot = screen.getByRole('button', { name: PRODUCT.category_en }).querySelector('[aria-hidden="true"]');
    const colour = (el: Element | null | undefined) => el?.className.match(/bg-[a-z]+-[0-9]{3}/)?.[0];
    expect(colour(tile)).toBeDefined();
    expect(colour(tile)).toBe(colour(tabDot));
  });

  it('gives neighbouring category tabs different colours, in tab order', () => {
    const palette = Array.from({ length: 8 }, (_, i) => tileColourAt(i));
    expect(new Set(palette).size).toBe(8);
    expect(tileColourAt(8)).toBe(tileColourAt(0));
    renderPos();
    const dot = (name: string) => screen.getByRole('button', { name }).querySelector('[aria-hidden="true"]')?.className;
    expect(dot(DRINK.category_en)).not.toBe(dot(PRODUCT.category_en));
  });

  it('counts the items in the cart next to its title', () => {
    renderPos();
    const header = screen.getByRole('heading', { name: 'Current Sale Invoice' }).parentElement;
    if (!header) throw new Error('no cart header');
    expect(within(header).getByText('0')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Grilled Chicken/ }));
    fireEvent.click(screen.getByRole('button', { name: /Grilled Chicken/ }));
    fireEvent.click(screen.getByRole('button', { name: /Fresh Juice/ }));
    expect(within(header).getByText('3')).toBeTruthy();
  });

  // jsdom does no layout, so these check the structure the CSS relies on:
  // which element owns the scrolling (owner, 2026-11-29).
  const scrollAreaAround = (el: Element) => el.parentElement?.closest('[class*="overflow-y-auto"]') ?? null;

  it('scrolls the product grid on its own, under a search bar that stays put', () => {
    renderPos();
    const grid = scrollAreaAround(screen.getByRole('button', { name: /Grilled Chicken/ }));
    expect(grid).not.toBeNull();
    expect(grid?.className).toContain('overscroll-contain');
    // The search box and the category tabs are not inside it.
    expect(grid?.contains(screen.getByPlaceholderText(/Search products/))).toBe(false);
    expect(grid?.contains(screen.getByRole('button', { name: 'All' }))).toBe(false);
  });

  it('keeps the order type, the total and the payment buttons outside every scrolling part of the cart', () => {
    renderPos();
    fireEvent.click(screen.getByRole('button', { name: /Grilled Chicken/ }));
    for (const name of ['Pay Cash', 'Pay Card', 'Split', 'Dine-in', 'Takeaway']) {
      expect(scrollAreaAround(screen.getByRole('button', { name }))).toBeNull();
    }
    expect(scrollAreaAround(screen.getByText('Total Payable'))).toBeNull();
    // The cart lines and the cash given do scroll.
    expect(scrollAreaAround(screen.getByLabelText('Cash Tendered'))).not.toBeNull();
  });
});

describe('the light/dark choice is kept per device', () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('starts light, then remembers what was chosen', () => {
    expect(readStoredDarkMode()).toBe(false);
    storeDarkMode(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(readStoredDarkMode()).toBe(true);
    storeDarkMode(false);
    expect(readStoredDarkMode()).toBe(false);
  });

  it('falls back to light, without an error, when the browser blocks storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readStoredDarkMode()).toBe(false);
    expect(() => storeDarkMode(true)).not.toThrow();
  });
});
