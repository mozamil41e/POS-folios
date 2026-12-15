// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PosTerminalView } from '../../src/features/pos/PosTerminalView.tsx';
import type { AuthUser, Customer, HeldCart, Language, Product } from '../../shared/types.ts';
import { admin, callback, cashier, CUSTOMER, DRINK, PRODUCT, resolves } from './fixtures.ts';

// Characterization of the till (R4.6f, owner 2026-12-14): written against the
// screen before it is split into src/features/pos/, and unchanged after, so
// the split cannot change what the cashier sees or what a sale sends. The
// older till tests cover the cart after a failure, the idempotency key, the
// permissions, the layout, the kinds and the arrange mode.

afterEach(() => {
  vi.restoreAllMocks();
});

const LIMITED: Product = { ...PRODUCT, id: 13, sku: 'LIM-001', name_ar: 'كنافة', name_en: 'Kunafa', stock_qty: 2, min_stock_alert: 0 };
const SOLD_OUT: Product = { ...PRODUCT, id: 14, sku: 'OUT-001', name_ar: 'مندي', name_en: 'Mandi', stock_qty: 0 };
const NO_VAT: Customer = { ...CUSTOMER, id: 4, name_ar: 'محل بلا رقم', name_en: 'No VAT Shop', vat_number: '123' };

function renderPos(
  options: {
    user?: AuthUser;
    lang?: Language;
    products?: Product[];
    customers?: Customer[];
    heldCarts?: HeldCart[];
    fullscreen?: boolean;
  } = {}
) {
  const handlers = {
    onCheckout: resolves(true),
    onHoldCart: resolves(true),
    onDeleteHeldCart: resolves(true),
    onCreateCustomer: resolves(0),
    onNotify: callback(),
    onToggleFullscreen: callback(),
  };
  render(
    <PosTerminalView
      lang={options.lang ?? 'en'}
      currentUser={options.user ?? cashier()}
      products={options.products ?? [PRODUCT, DRINK, LIMITED, SOLD_OUT]}
      customers={options.customers ?? [CUSTOMER, NO_VAT]}
      heldCarts={options.heldCarts ?? []}
      isFullscreen={options.fullscreen ?? false}
      {...handlers}
    />
  );
  return handlers;
}

const card = (name: RegExp) => screen.getByRole('button', { name });
// Since 2026-12-15 (owner) every sale is dine-in or takeaway, chosen first,
// and the payment button pressed completes it: there is no method chosen in
// advance.
const chooseType = (name: 'Dine-in' | 'Takeaway' = 'Takeaway') => fireEvent.click(screen.getByRole('button', { name }));
const pay = (name: 'Pay Cash' | 'Pay Card' | 'Split') => fireEvent.click(screen.getByRole('button', { name }));
const typeButton = (name: 'Dine-in' | 'Takeaway') => screen.getByRole('button', { name }).getAttribute('aria-pressed');
/** A cash sale of what is in the cart, as takeaway. */
const checkout = () => {
  chooseType();
  pay('Pay Cash');
};
const barcodeField = () => screen.getByPlaceholderText('Scan barcode or enter SKU then press Enter...') as HTMLInputElement;
const scan = (code: string) => {
  fireEvent.change(barcodeField(), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Add SKU' }));
};
/** A cart line, found by its "price × qty" text: its − and + buttons, then the line total. */
const line = (priceTimesQty: string) => {
  const row = screen.getByText(priceTimesQty).parentElement?.parentElement as HTMLElement;
  const [minus, plus] = within(row).getAllByRole('button');
  return { row, minus, plus };
};
const cardNames = () =>
  screen
    .getAllByRole('heading', { level: 3 })
    .map((h) => h.textContent);
const sent = (onCheckout: ReturnType<typeof resolves>) => (onCheckout.mock.calls.at(-1) as unknown[])[0] as Record<string, unknown>;
const held = (overrides: Partial<HeldCart> = {}): HeldCart => ({
  id: 9,
  label: 'Table 4',
  items_json: JSON.stringify([{ product_id: PRODUCT.id, qty: 2 }]),
  discount: 0,
  customer_id: null,
  invoice_subtype: '0200000',
  order_type: null,
  created_at: '2026-12-14T08:00:00.000Z',
  ...overrides,
});

describe('the till: adding products', () => {
  it('adds the product whose SKU is scanned and empties the field; an unknown code is said and kept', () => {
    const { onNotify } = renderPos();
    scan('DRINK-001');
    expect(screen.getByText('8.00 × 1')).toBeTruthy();
    expect(barcodeField().value).toBe('');
    scan('NOPE-404');
    expect(onNotify).toHaveBeenLastCalledWith('Barcode not found: NOPE-404', 'error');
    expect(barcodeField().value).toBe('NOPE-404');
  });

  it('adds no more than the stock, by card, by barcode and by +, and drops a line taken down to nothing', () => {
    const { onNotify } = renderPos();
    fireEvent.click(card(/Kunafa/));
    fireEvent.click(card(/Kunafa/));
    fireEvent.click(card(/Kunafa/));
    expect(onNotify).toHaveBeenLastCalledWith('Maximum available stock is 2', 'error');
    expect(screen.getByText('30.00 × 2')).toBeTruthy();
    fireEvent.click(line('30.00 × 2').plus);
    expect(onNotify).toHaveBeenLastCalledWith('Only 2 available in stock', 'error');
    fireEvent.click(line('30.00 × 2').minus);
    fireEvent.click(line('30.00 × 1').minus);
    expect(screen.getByText('Cart is empty')).toBeTruthy();
  });

  it('shows a sold-out product as such and does not add it, even by barcode', () => {
    const { onNotify } = renderPos();
    expect((card(/Mandi/) as HTMLButtonElement).disabled).toBe(true);
    expect(within(card(/Mandi/)).getByText('Out of stock')).toBeTruthy();
    expect(within(card(/Kunafa/)).getByText('Stock 2 Plate')).toBeTruthy();
    expect(within(card(/Grilled Chicken/)).getByText('Stock 20 Plate')).toBeTruthy();
    scan('OUT-001');
    expect(onNotify).toHaveBeenLastCalledWith('"Mandi" is out of stock', 'error');
    expect(screen.getByText('Cart is empty')).toBeTruthy();
  });

  it('finds products by name or SKU, and says when nothing matches', () => {
    renderPos();
    const search = screen.getByPlaceholderText('Search products by name or category...');
    fireEvent.change(search, { target: { value: 'juice' } });
    expect(cardNames()).toEqual(['Fresh Juice']);
    fireEvent.change(search, { target: { value: 'dish-001' } });
    expect(cardNames()).toEqual(['Grilled Chicken']);
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('No matching products found')).toBeTruthy();
  });

  it('shows one category at a time from its tab, and all of them again', () => {
    renderPos();
    fireEvent.click(screen.getByRole('button', { name: 'Drinks' }));
    expect(cardNames()).toEqual(['Fresh Juice']);
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(cardNames()).toHaveLength(4);
  });

  it('empties the cart with its button', () => {
    renderPos();
    fireEvent.click(card(/Grilled Chicken/));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('Cart is empty')).toBeTruthy();
  });
});

describe('the till: what a sale sends', () => {
  it('sends a cash sale at its total, with no customer on a simplified invoice', async () => {
    const { onCheckout } = renderPos();
    fireEvent.click(card(/Grilled Chicken/));
    fireEvent.click(card(/Fresh Juice/));
    fireEvent.click(card(/Fresh Juice/));
    expect(screen.getByText(/46\.00/, { selector: 'span.text-3xl' })).toBeTruthy();
    checkout();
    await waitFor(() => expect(onCheckout).toHaveBeenCalledTimes(1));
    const { idempotency_key: key, ...sale } = sent(onCheckout);
    expect(typeof key).toBe('string');
    expect(sale).toEqual({
      items: [
        { product_id: PRODUCT.id, qty: 1 },
        { product_id: DRINK.id, qty: 2 },
      ],
      invoice_subtype: '0200000',
      payment_method: 'cash',
      cash_amount: 46,
      order_type: 'takeaway',
      discount_total: 0,
      customer_id: null,
    });
  });

  it('refuses to pay before dine-in or takeaway is chosen, says so in red and keeps the cart', async () => {
    const { onCheckout, onNotify } = renderPos();
    fireEvent.click(card(/Grilled Chicken/));
    expect(typeButton('Dine-in')).toBe('false');
    expect(typeButton('Takeaway')).toBe('false');
    for (const method of ['Pay Cash', 'Pay Card', 'Split'] as const) {
      pay(method);
      expect(screen.getByRole('alert').textContent).toBe('Choose the order type: dine-in or takeaway');
    }
    expect(onCheckout).not.toHaveBeenCalled();
    // Said once, above the buttons: the app's message in the corner would cover them.
    expect(onNotify).not.toHaveBeenCalled();
    expect(screen.getByText('30.00 × 1')).toBeTruthy();

    chooseType('Dine-in');
    expect(typeButton('Dine-in')).toBe('true');
    expect(screen.queryByRole('alert')).toBeNull();
    pay('Pay Cash');
    await waitFor(() => expect(onCheckout).toHaveBeenCalledTimes(1));
    expect(sent(onCheckout)).toMatchObject({ order_type: 'dine_in', payment_method: 'cash', cash_amount: 30 });
  });

  it('has no payment method chosen in advance: each button sells with its own, and the next sale starts with no order type', async () => {
    const { onCheckout } = renderPos();
    expect((screen.getByRole('button', { name: 'Pay Cash' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Pay Card' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Split' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(card(/Grilled Chicken/));
    chooseType('Takeaway');
    pay('Pay Card');
    await waitFor(() => expect(onCheckout).toHaveBeenCalledTimes(1));
    expect(sent(onCheckout)).toMatchObject({ payment_method: 'card', cash_amount: 0, order_type: 'takeaway' });
    await waitFor(() => expect(typeButton('Takeaway')).toBe('false'));
    expect(typeButton('Dine-in')).toBe('false');
  });

  it('shows the change due on the cash given, and sends nothing paid in cash by card', async () => {
    const { onCheckout } = renderPos();
    fireEvent.click(card(/Grilled Chicken/));
    fireEvent.change(screen.getByPlaceholderText('30.00'), { target: { value: '50' } });
    expect(screen.getByText('Change Due').parentElement?.textContent).toMatch(/20\.00/);
    chooseType();
    pay('Pay Card');
    await waitFor(() => expect(onCheckout).toHaveBeenCalledTimes(1));
    expect(sent(onCheckout)).toMatchObject({ payment_method: 'card', cash_amount: 0 });
  });

  it('sends the cash typed for a split payment, the rest by card', async () => {
    const { onCheckout } = renderPos();
    fireEvent.click(card(/Grilled Chicken/));
    expect(screen.getByText('Split payment: type the cash part here; the rest goes on card')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Cash Tendered'), { target: { value: '12.5' } });
    expect(screen.queryByText('Change Due')).toBeNull();
    chooseType();
    pay('Split');
    await waitFor(() => expect(onCheckout).toHaveBeenCalledTimes(1));
    expect(sent(onCheckout)).toMatchObject({ payment_method: 'split', cash_amount: 12.5 });
  });

  it('refuses a split without a cash part above 0 and below the total, keeping the cart', () => {
    const { onCheckout, onNotify } = renderPos();
    fireEvent.click(card(/Grilled Chicken/));
    chooseType();
    for (const cash of ['', '0', '30', '80']) {
      fireEvent.change(screen.getByLabelText('Cash Tendered'), { target: { value: cash } });
      pay('Split');
      expect(onNotify).toHaveBeenLastCalledWith(
        'For a split payment, type the cash part in "Cash Tendered", above 0 and below the total; the rest is paid by card',
        'error'
      );
    }
    expect(onCheckout).not.toHaveBeenCalled();
    expect(screen.getByText('30.00 × 1')).toBeTruthy();
    expect(typeButton('Takeaway')).toBe('true');
  });

  it('takes the discount off the total for a user allowed to give one', async () => {
    const { onCheckout } = renderPos({ user: admin() });
    fireEvent.click(card(/Grilled Chicken/));
    fireEvent.change(screen.getByLabelText('Discount (SAR)'), { target: { value: '5' } });
    expect(screen.getByText(/25\.00/, { selector: 'span.text-3xl' })).toBeTruthy();
    checkout();
    await waitFor(() => expect(onCheckout).toHaveBeenCalledTimes(1));
    expect(sent(onCheckout)).toMatchObject({ discount_total: 5, cash_amount: 25 });
  });

  it('sends the chosen customer with a tax invoice (B2B), and none once back on simplified', async () => {
    const { onCheckout } = renderPos();
    fireEvent.click(card(/Grilled Chicken/));
    fireEvent.click(screen.getByRole('button', { name: 'Standard Tax (B2B)' }));
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe(String(CUSTOMER.id));
    checkout();
    await waitFor(() => expect(onCheckout).toHaveBeenCalledTimes(1));
    expect(sent(onCheckout)).toMatchObject({ invoice_subtype: '0100000', customer_id: CUSTOMER.id });

    fireEvent.click(card(/Grilled Chicken/));
    fireEvent.click(screen.getByRole('button', { name: 'Simplified (B2C)' }));
    checkout();
    await waitFor(() => expect(onCheckout).toHaveBeenCalledTimes(2));
    expect(sent(onCheckout)).toMatchObject({ invoice_subtype: '0200000', customer_id: null });
  });

  it('refuses a tax invoice without a customer, or for a customer without a valid VAT number, keeping the cart', () => {
    const { onCheckout, onNotify } = renderPos();
    fireEvent.click(card(/Grilled Chicken/));
    fireEvent.click(screen.getByRole('button', { name: 'Standard Tax (B2B)' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '' } });
    checkout();
    expect(onNotify).toHaveBeenLastCalledWith('Select a B2B customer for a Standard Tax Invoice', 'error');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: String(NO_VAT.id) } });
    checkout();
    expect(onNotify).toHaveBeenLastCalledWith(
      'A tax invoice requires the customer to have a valid 15-digit VAT number (starting and ending with 3)',
      'error'
    );
    expect(onCheckout).not.toHaveBeenCalled();
    expect(screen.getByText('30.00 × 1')).toBeTruthy();
  });

  it('lists the customers with their VAT numbers, and chooses a customer just added', async () => {
    const onCreateCustomer = resolves(77);
    render(
      <PosTerminalView
        lang="en"
        currentUser={cashier()}
        products={[PRODUCT]}
        customers={[CUSTOMER]}
        heldCarts={[]}
        onCheckout={resolves(true)}
        onHoldCart={resolves(true)}
        onDeleteHeldCart={resolves(true)}
        onCreateCustomer={onCreateCustomer}
        onNotify={callback()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Standard Tax (B2B)' }));
    expect(screen.getByRole('option', { name: `Test Co (${CUSTOMER.vat_number})` })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '+ New Customer' }));
    fireEvent.change(screen.getByPlaceholderText('Company Name (AR)'), { target: { value: 'شركة جديدة' } });
    fireEvent.change(screen.getByPlaceholderText('VAT Number (15 digits)'), { target: { value: '300000000000003' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByPlaceholderText('Company Name (AR)')).toBeNull());
    expect(onCreateCustomer).toHaveBeenCalledWith({
      name_ar: 'شركة جديدة',
      name_en: '',
      vat_number: '300000000000003',
      cr_number: '',
      address_ar: '',
      phone: '',
    });
    // The new id is chosen (no option for it yet: the list comes back with the workspace).
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('');
  });
});

describe('the till: held carts', () => {
  it('holds the cart with its label, discount, customer and invoice type', async () => {
    const { onHoldCart } = renderPos({ user: admin() });
    fireEvent.click(card(/Grilled Chicken/));
    fireEvent.click(card(/Fresh Juice/));
    fireEvent.change(screen.getByLabelText('Discount (SAR)'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Standard Tax (B2B)' }));
    fireEvent.click(screen.getByRole('button', { name: /Hold/ }));
    await waitFor(() => expect(onHoldCart).toHaveBeenCalledTimes(1));
    expect(onHoldCart).toHaveBeenCalledWith({
      label: 'Held Order (2 items)',
      items: [
        { product_id: PRODUCT.id, qty: 1 },
        { product_id: DRINK.id, qty: 1 },
      ],
      discount: 3,
      customer_id: CUSTOMER.id,
      invoice_subtype: '0100000',
      order_type: null,
    });
  });

  it('holds the order type with the cart, gives it back on resume, and starts the next customer with none', async () => {
    const { onHoldCart } = renderPos();
    fireEvent.click(card(/Grilled Chicken/));
    chooseType('Dine-in');
    fireEvent.click(screen.getByRole('button', { name: /Hold/ }));
    await waitFor(() => expect(onHoldCart).toHaveBeenCalledTimes(1));
    expect(onHoldCart).toHaveBeenCalledWith(expect.objectContaining({ order_type: 'dine_in' }));
    await waitFor(() => expect(typeButton('Dine-in')).toBe('false'));
    cleanup();

    const { onCheckout, onDeleteHeldCart } = renderPos({ heldCarts: [held({ order_type: 'dine_in' })] });
    fireEvent.click(screen.getByRole('button', { name: 'Held Carts (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    await waitFor(() => expect(onDeleteHeldCart).toHaveBeenCalledWith(9));
    await screen.findByText('30.00 × 2');
    expect(typeButton('Dine-in')).toBe('true');
    pay('Pay Cash');
    await waitFor(() => expect(onCheckout).toHaveBeenCalledTimes(1));
    expect(sent(onCheckout)).toMatchObject({ order_type: 'dine_in', cash_amount: 60 });
  });

  it('shows how many carts are held, and lists them on a tap', () => {
    renderPos({ heldCarts: [held(), held({ id: 10, label: 'Table 7' })] });
    expect(screen.queryByText('Table 4')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Held Carts (2)' }));
    expect(screen.getByText('Table 4')).toBeTruthy();
    expect(screen.getByText('Table 7')).toBeTruthy();
  });

  it('resumes a held cart with its discount, invoice type and customer, within the stock', async () => {
    const order = held({
      items_json: JSON.stringify([
        { product_id: LIMITED.id, qty: 5 },
        { product_id: SOLD_OUT.id, qty: 1 },
        { product_id: DRINK.id, qty: 1 },
      ]),
      discount: 2,
      customer_id: CUSTOMER.id,
      invoice_subtype: '0100000',
    });
    const { onDeleteHeldCart, onCheckout } = renderPos({ user: admin(), heldCarts: [order], customers: [NO_VAT, CUSTOMER] });
    fireEvent.click(screen.getByRole('button', { name: 'Held Carts (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    await waitFor(() => expect(onDeleteHeldCart).toHaveBeenCalledWith(9));
    // The kunafa down to its 2 in stock, the sold-out mandi left out.
    await screen.findByText('30.00 × 2');
    expect(screen.getByText('8.00 × 1')).toBeTruthy();
    expect((screen.getByLabelText('Discount (SAR)') as HTMLInputElement).value).toBe('2');
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe(String(CUSTOMER.id));
    // The list closed.
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    checkout();
    await waitFor(() => expect(onCheckout).toHaveBeenCalledTimes(1));
    expect(sent(onCheckout)).toMatchObject({
      items: [
        { product_id: LIMITED.id, qty: 2 },
        { product_id: DRINK.id, qty: 1 },
      ],
      invoice_subtype: '0100000',
      customer_id: CUSTOMER.id,
      discount_total: 2,
      cash_amount: 66,
    });
  });

  it('applies no discount of a held cart for a cashier who may not give one', async () => {
    const { onCheckout } = renderPos({ heldCarts: [held({ discount: 5 })] });
    fireEvent.click(screen.getByRole('button', { name: 'Held Carts (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    await screen.findByText('30.00 × 2');
    checkout();
    await waitFor(() => expect(onCheckout).toHaveBeenCalledTimes(1));
    expect(sent(onCheckout)).toMatchObject({ discount_total: 0, cash_amount: 60 });
  });

  it('asks before a held cart replaces the cart, and leaves both as they are on No', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onDeleteHeldCart } = renderPos({ heldCarts: [held()] });
    fireEvent.click(card(/Fresh Juice/));
    fireEvent.click(screen.getByRole('button', { name: 'Held Carts (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    await waitFor(() => expect(ask).toHaveBeenCalledWith('Replace the current cart?\n\nThe current cart will be replaced by the held order.'));
    expect(onDeleteHeldCart).not.toHaveBeenCalled();
    expect(screen.getByText('8.00 × 1')).toBeTruthy();

    ask.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    await screen.findByText('30.00 × 2');
    expect(screen.queryByText('8.00 × 1')).toBeNull();
  });

  it('deletes a held cart only after it is confirmed', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onDeleteHeldCart } = renderPos({ heldCarts: [held()] });
    fireEvent.click(screen.getByRole('button', { name: 'Held Carts (1)' }));
    fireEvent.click(screen.getByTitle('Delete held order'));
    await waitFor(() => expect(ask).toHaveBeenCalledWith('Delete "Table 4" permanently?'));
    expect(onDeleteHeldCart).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    fireEvent.click(screen.getByTitle('Delete held order'));
    await waitFor(() => expect(onDeleteHeldCart).toHaveBeenCalledWith(9));
  });
});

describe('the till: keys and the sell-only screen', () => {
  it('puts the cursor in the barcode field on F2', () => {
    renderPos();
    fireEvent.keyDown(window, { key: 'F2' });
    expect(document.activeElement).toBe(barcodeField());
  });

  it('leaves the sell-only screen on Escape, after closing the new customer form and the held carts first', () => {
    const { onToggleFullscreen } = renderPos({ fullscreen: true, heldCarts: [held()] });
    fireEvent.click(screen.getByRole('button', { name: 'Standard Tax (B2B)' }));
    fireEvent.click(screen.getByRole('button', { name: '+ New Customer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Held Carts (1)' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByPlaceholderText('Company Name (AR)')).toBeNull();
    expect(screen.getByText('Table 4')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('Table 4')).toBeNull();
    expect(onToggleFullscreen).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onToggleFullscreen).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Exit Fullscreen' })).toBeTruthy();
  });

  it('does nothing on Escape outside the sell-only screen', () => {
    const { onToggleFullscreen } = renderPos();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onToggleFullscreen).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Sell Fullscreen' })).toBeTruthy();
  });
});

describe('the till in Arabic', () => {
  it('says everything in Arabic, the messages too', () => {
    const { onNotify } = renderPos({ lang: 'ar', user: admin() });
    for (const words of ['فاتورة البيع الحالية', 'السلة فارغة', 'إضافة بالباركود', 'الكل', 'مبسطة (B2C)', 'ضريبية (B2B)', 'محلي', 'سفري', 'دفع نقدي', 'دفع شبكة', 'مقسّم']) {
      expect(screen.getAllByText(words, { exact: false }).length).toBeGreaterThan(0);
    }
    expect(screen.getByLabelText('الخصم (ر.س)')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('امسح الباركود أو اكتب رقم SKU ثم اضغط Enter...'), { target: { value: 'OUT-001' } });
    fireEvent.click(screen.getByRole('button', { name: 'إضافة بالباركود' }));
    expect(onNotify).toHaveBeenLastCalledWith('الصنف "مندي" غير متوفر في المخزون', 'error');
    fireEvent.change(screen.getByPlaceholderText('امسح الباركود أو اكتب رقم SKU ثم اضغط Enter...'), { target: { value: 'X1' } });
    fireEvent.click(screen.getByRole('button', { name: 'إضافة بالباركود' }));
    expect(onNotify).toHaveBeenLastCalledWith('لم يتم العثور على باركود: X1', 'error');
    fireEvent.change(screen.getByPlaceholderText('ابحث باسم الصنف أو التصنيف...'), { target: { value: 'zzz' } });
    expect(screen.getByText('لا توجد أصناف مطابقة للبحث')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('ابحث باسم الصنف أو التصنيف...'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /دجاج مشوي/ }));
    fireEvent.click(screen.getByRole('button', { name: 'دفع نقدي' }));
    expect(screen.getByRole('alert').textContent).toBe('اختر نوع الطلب: محلي أو سفري');
  });
});
