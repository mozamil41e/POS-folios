// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InventoryView } from '../../src/features/inventory/InventoryView.tsx';
import { PosTerminalView } from '../../src/features/pos/PosTerminalView.tsx';
import type { AuthUser } from '../../shared/types.ts';
import { admin, callback, CATEGORIES, CUSTOMER, PRODUCT, resolves } from './fixtures.ts';

// Sell prices include VAT (D5, owner 2026-11-30): a product entered at 30.00
// sells for 30.00, VAT taken out of it, never 34.50. Figures worked out by hand.

function renderTill(user: AuthUser = admin()) {
  const onCheckout = resolves(true);
  render(
    <PosTerminalView
      lang="en"
      currentUser={user}
      products={[PRODUCT]} // 30.00 at 15%
      customers={[CUSTOMER]}
      heldCarts={[]}
      onCheckout={onCheckout}
      onHoldCart={resolves(true)}
      onDeleteHeldCart={resolves(true)}
      onCreateCustomer={resolves(0)}
      onNotify={callback()}
    />
  );
  return onCheckout;
}

const figure = (label: string) => screen.getByText(label).parentElement!.textContent ?? '';

describe('the till sells at the price as entered', () => {
  it('shows 30.00 on the card and as the total, with the VAT inside it', () => {
    renderTill();
    const card = screen.getByRole('button', { name: /Grilled Chicken/ });
    expect(card.textContent).toContain('30.00');
    expect(card.textContent).not.toContain('34.50');

    fireEvent.click(card);
    // 30.00 × 15 / 115 = 3.913 → 3.91 VAT; 30.00 − 3.91 = 26.09 net
    expect(figure('Total Payable')).toMatch(/30\.00/);
    expect(figure('VAT (15%)')).toMatch(/3\.91/);
    expect(figure('Taxable Subtotal')).toMatch(/26\.09/);
  });

  it('takes the discount off what the customer pays', () => {
    renderTill();
    fireEvent.click(screen.getByRole('button', { name: /Grilled Chicken/ }));
    fireEvent.change(screen.getByLabelText('Discount (SAR)'), { target: { value: '10' } });
    // 30.00 − 10.00 = 20.00; VAT 3.91 × 20/30 = 2.607 → 2.61; net 17.39
    expect(figure('Total Payable')).toMatch(/20\.00/);
    expect(figure('VAT (15%)')).toMatch(/2\.61/);
    expect(figure('Taxable Subtotal')).toMatch(/17\.39/);
  });
});

describe('the product form asks for the price the customer pays', () => {
  it('names the field "VAT included" and shows the VAT inside it', () => {
    render(
      <InventoryView
        lang="ar"
        currentUser={admin()}
        products={[PRODUCT]}
        categories={CATEGORIES}
        movements={[]}
        canViewCost
        onCreateProduct={resolves(true)}
        onUpdateProduct={resolves(true)}
        onStockMovement={resolves(true)}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: '+ إضافة صنف جديد' }));
    const price = screen.getByLabelText('سعر البيع (شامل الضريبة)') as HTMLInputElement;
    fireEvent.change(price, { target: { value: '20' } });
    // 20.00 = 17.39 before VAT + 2.61 VAT
    const split = document.getElementById(price.getAttribute('aria-describedby')!)!;
    expect(split.textContent).toMatch(/قبل الضريبة.*17\.39.*الضريبة.*2\.61/);

    expect(within(screen.getByRole('dialog')).queryByText('سعر البيع (قبل الضريبة)')).toBeNull();
  });
});
