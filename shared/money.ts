/**
 * Money helpers shared by the server and the UI (R2.2). Amounts are SAR with at
 * most 2 decimals (halalas). The server computes every stored amount with these
 * helpers; the UI uses the same ones, so its estimates match the invoice.
 *
 * One rounding rule everywhere: half away from zero, to 2 decimals.
 * `Number(x.toFixed(2))`, used before, is wrong at the boundary because of
 * binary floats: (1.005).toFixed(2) is "1.00" and 3.35 * 0.3 gives
 * 1.0049999999999999. These helpers first drop that float noise (15
 * significant digits), then round on the decimal value.
 */

/** Moves the decimal point using the decimal string form, so no float error is added. */
function shiftDecimal(value: number, places: number): number {
  const [mantissa, exponent = '0'] = String(value).split('e');
  return Number(`${mantissa}e${Number(exponent) + places}`);
}

/** Rounds half away from zero to 2 decimals: 1.005 → 1.01, -2.675 → -2.68. */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError(`roundMoney: ${value} is not a finite number`);
  const clean = Number(Math.abs(value).toPrecision(15));
  const rounded = shiftDecimal(Math.round(shiftDecimal(clean, 2)), -2);
  return value < 0 && rounded !== 0 ? -rounded : rounded;
}

/** Adds amounts and rounds once at the end. */
export function sumMoney(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) total += value;
  return roundMoney(total);
}

/** VAT on a net (VAT-exclusive) amount, rounded. */
export function vatOf(netAmount: number, ratePercent: number): number {
  return roundMoney((netAmount * ratePercent) / 100);
}

export interface LineAmounts {
  subtotal: number;
  vat: number;
  total: number;
}

/**
 * Amounts of one purchase line from a VAT-exclusive unit cost (suppliers'
 * prices exclude VAT): subtotal rounded, VAT on the rounded subtotal,
 * total = subtotal + VAT. Sales use saleLineAmounts (prices include VAT).
 */
export function lineAmounts(unitPrice: number, qty: number, ratePercent: number): LineAmounts {
  const subtotal = roundMoney(unitPrice * qty);
  const vat = vatOf(subtotal, ratePercent);
  return { subtotal, vat, total: roundMoney(subtotal + vat) };
}

/**
 * Splits a VAT-inclusive amount into net and VAT so that net + VAT equals the
 * gross exactly: VAT = gross × rate / (100 + rate), rounded; net = the rest.
 * For menu prices, which include VAT (D5).
 */
export function splitVatInclusive(grossAmount: number, ratePercent: number): { net: number; vat: number } {
  const gross = roundMoney(grossAmount);
  const vat = roundMoney((gross * ratePercent) / (100 + ratePercent));
  return { net: roundMoney(gross - vat), vat };
}

/**
 * One sale line. A product's sell price includes VAT (D5, owner 2026-11-30):
 * the line total is what the customer pays (price × qty) and the VAT is taken
 * out of it, so subtotal + VAT = total exactly. 20.00 sells for 20.00
 * (17.39 + 2.61), never 23.00.
 */
export function saleLineAmounts(unitPriceInclVat: number, qty: number, ratePercent: number): LineAmounts {
  const total = roundMoney(unitPriceInclVat * qty);
  const { net, vat } = splitVatInclusive(total, ratePercent);
  return { subtotal: net, vat, total };
}

/**
 * One purchase line as the supplier's invoice shows it (owner, 2026-12-06,
 * option 1b): prices before VAT (VAT added, lineAmounts, as before) or VAT
 * included (VAT taken out, as in a sale line).
 */
export function purchaseLineAmounts(unitPrice: number, qty: number, ratePercent: number, pricesIncludeVat: boolean): LineAmounts {
  return pricesIncludeVat ? saleLineAmounts(unitPrice, qty, ratePercent) : lineAmounts(unitPrice, qty, ratePercent);
}

/**
 * The cost of one unit before VAT, to 6 decimals (costs are DECIMAL(14,6)),
 * from a line's net amount: what stock and the product's cost keep when the
 * price was typed with VAT. Half away from zero, float noise dropped first.
 */
export function netUnitCost(lineNet: number, qty: number): number {
  if (!(qty > 0)) throw new RangeError(`netUnitCost: qty ${qty} must be above 0`);
  const clean = Number(Math.abs(lineNet / qty).toPrecision(15));
  return shiftDecimal(Math.round(shiftDecimal(clean, 6)), -6);
}

export interface SaleTotals {
  /** Net of VAT, after the discount. */
  subtotal: number;
  vat: number;
  /** What the customer pays. */
  total: number;
  /** The discount applied: what was asked, at most the lines' total (VAT included). */
  discount: number;
}

/**
 * Totals of a sale with one discount on the whole invoice (owner 2026-11-30):
 * the discount comes off what the customer pays (5.00 off makes the total
 * 5.00 lower), the VAT shrinks in the same proportion, and the net is the
 * rest. The lines keep their own amounts; the receipt shows the discount as
 * its own line.
 */
export function saleTotals(lines: ReadonlyArray<LineAmounts>, discount: number): SaleTotals {
  const gross = sumMoney(lines.map((line) => line.total));
  const applied = roundMoney(Math.min(Math.max(0, discount), gross));
  const ratio = gross > 0 ? (gross - applied) / gross : 1;
  const total = roundMoney(gross - applied);
  const vat = roundMoney(lines.reduce((sum, line) => sum + line.vat, 0) * ratio);
  return { subtotal: roundMoney(total - vat), vat, total, discount: applied };
}
