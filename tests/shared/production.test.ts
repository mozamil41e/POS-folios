import { describe, expect, it } from 'vitest';
import { batchCost, isPartOfPiece, needsFor, shortagesOf } from '../../shared/production.ts';
import { parseProduction, parseRecipe } from '../../shared/schemas/production.ts';

// Production's rules shared by the server and the screen (owner, 2026-12-13,
// stage B). The skewer of the manager's test 4: 120 g of meat, 45 g of
// marinade, 5 ml of oil and 2 breads.
const skewer = [
  { component_id: 1, qty: 120 },
  { component_id: 2, qty: 45 },
  { component_id: 3, qty: 5 },
  { component_id: 4, qty: 2 },
];

describe('what a batch takes (decision B1)', () => {
  it('takes the recipe times the quantity over the yield', () => {
    expect(needsFor(skewer, 1, 20)).toEqual([
      { component_id: 1, qty: 2400 },
      { component_id: 2, qty: 900 },
      { component_id: 3, qty: 100 },
      { component_id: 4, qty: 40 },
    ]);
    // A recipe that makes 3: one bread for 3, 0.667 of one for 2 (3 decimals).
    expect(needsFor([{ component_id: 4, qty: 1 }], 3, 2)).toEqual([{ component_id: 4, qty: 0.667 }]);
  });

  it('calls part of a piece or a package a part, never a weight or a volume (decision B2)', () => {
    expect(isPartOfPiece(0.667, { dimension: 'count' })).toBe(true);
    expect(isPartOfPiece(2, { dimension: 'count' })).toBe(false);
    expect(isPartOfPiece(0.5, { dimension: 'package' })).toBe(true);
    expect(isPartOfPiece(0.667, { dimension: 'mass' })).toBe(false);
    expect(isPartOfPiece(12.5, { dimension: 'volume' })).toBe(false);
  });

  it('lists every short ingredient, in recipe order (the manager\'s test 6)', () => {
    const held: Record<number, number> = { 1: 2600, 2: 1100, 3: 900, 4: 60 };
    expect(shortagesOf(needsFor(skewer, 1, 30), (id) => held[id])).toEqual([
      { component_id: 1, needed: 3600, available: 2600 },
      { component_id: 2, needed: 1350, available: 1100 },
    ]);
    // Exactly what is held is enough.
    expect(shortagesOf([{ component_id: 4, qty: 60 }], (id) => held[id])).toEqual([]);
  });
});

describe('what a batch costs', () => {
  it('adds each ingredient at its cost and divides by what was made: 67.9 for 20, 3.395 each', () => {
    expect(
      batchCost(
        [
          { qty: 2400, unit_cost: 0.02 },
          { qty: 900, unit_cost: 0.01 },
          { qty: 100, unit_cost: 0.009 },
          { qty: 40, unit_cost: 0.25 },
        ],
        20
      )
    ).toEqual({ lineCosts: [48, 9, 0.9, 10], total: 67.9, unitCost: 3.395 });
  });

  it('keeps 6 decimals per unit: one bread of 0.25 for 3 is 0.083333', () => {
    expect(batchCost([{ qty: 1, unit_cost: 0.25 }], 3)).toEqual({ lineCosts: [0.25], total: 0.25, unitCost: 0.083333 });
  });

  it('costs nothing for an ingredient of no cost, and 0 per unit when nothing is made', () => {
    expect(batchCost([{ qty: 10, unit_cost: 0 }], 5).unitCost).toBe(0);
    expect(batchCost([{ qty: 10, unit_cost: 1 }], 0).unitCost).toBe(0);
  });
});

describe('the recipe as sent', () => {
  it('takes a yield of 1 when none is sent, and each line once', () => {
    expect(parseRecipe({ lines: [{ component_id: 3, qty: '0.12', unit_id: 6 }, { component_id: '4', qty: 2 }] })).toEqual({
      ok: true,
      value: {
        yield_qty: 1,
        notes: '',
        lines: [
          { component_id: 3, qty: 0.12, unit_id: 6 },
          { component_id: 4, qty: 2, unit_id: null },
        ],
      },
    });
  });

  it('names the line of a problem', () => {
    const problem = (raw: Record<string, unknown>) => {
      const parsed = parseRecipe(raw);
      return parsed.ok ? null : [parsed.problems[0].field, parsed.problems[0].reason];
    };
    expect(problem({})).toEqual(['lines', 'REQUIRED']);
    expect(problem({ lines: Array.from({ length: 51 }, (_, i) => ({ component_id: i + 1, qty: 1 })) })).toEqual(['lines', 'TOO_LARGE']);
    expect(problem({ lines: [{ qty: 1 }] })).toEqual(['lines.0.component_id', 'REQUIRED']);
    expect(problem({ lines: [{ component_id: 1, qty: 1 }, { component_id: 1, qty: 2 }] })).toEqual(['lines.1.component_id', 'DUPLICATE']);
    expect(problem({ lines: [{ component_id: 1, qty: -1 }] })).toEqual(['lines.0.qty', 'MUST_BE_POSITIVE']);
    expect(problem({ lines: [{ component_id: 1, qty: 1.2345 }] })).toEqual(['lines.0.qty', 'TOO_MANY_DECIMALS']);
    expect(problem({ lines: [{ component_id: 1, qty: 1, unit_id: 'kg' }] })).toEqual(['lines.0.unit_id', 'NOT_FOUND']);
    expect(problem({ yield_qty: 0, lines: [{ component_id: 1, qty: 1 }] })).toEqual(['yield_qty', 'MUST_BE_POSITIVE']);
  });
});

describe('a batch as sent', () => {
  it('needs the product and a quantity above 0', () => {
    expect(parseProduction({ product_id: 7, qty: '20', notes: 'الصباح' })).toEqual({ ok: true, value: { product_id: 7, qty: 20, notes: 'الصباح' } });
    const parsed = parseProduction({ qty: 0 });
    expect(parsed.ok ? [] : parsed.problems.map((p) => [p.field, p.reason])).toEqual([
      ['product_id', 'REQUIRED'],
      ['qty', 'MUST_BE_POSITIVE'],
    ]);
  });
});
