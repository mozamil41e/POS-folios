import { describe, expect, it } from 'vitest';
import {
  actualUnitsFor,
  baseUnitCost,
  fixedFactor,
  quantityFits,
  receivedQuantity,
  resolvePurchaseUnit,
  standardUnitCode,
  STANDARD_UNITS,
  type ProductUnit,
  type Unit,
} from '../../shared/units.ts';

// Units of measure (owner, 2026-12-13, stage A): the rules the server and
// the purchase form share.

const at = '2026-12-13T00:00:00.000Z';
const STANDARD: Unit[] = STANDARD_UNITS.map((u, i) => ({ id: i + 1, code: u.code, name_ar: u.name_ar, name_en: u.name_en, dimension: u.dimension, base_size: u.base_size, created_at: at }));
const unit = (code: string) => STANDARD.find((u) => u.code === code)!;
const byId = new Map(STANDARD.map((u) => [u.id, u]));
const bought = (code: string, factor: number | null, weighed = 0): ProductUnit => ({ unit_id: unit(code).id, factor, weighed, is_default: 0 });

describe('standardUnitCode', () => {
  it('finds a standard unit by its names and the old spellings', () => {
    expect(standardUnitCode('حبة')).toBe('piece');
    expect(standardUnitCode(' Pcs ')).toBe('piece');
    expect(standardUnitCode('كيلو')).toBe('kg');
    expect(standardUnitCode('كرتونه')).toBe('carton');
    expect(standardUnitCode('سيخ')).toBeUndefined();
    expect(standardUnitCode('')).toBeUndefined();
  });
});

describe('quantityFits', () => {
  it('takes 3 decimals for a weight or a volume, whole numbers otherwise', () => {
    expect(quantityFits(7.25, unit('kg'))).toBe(true);
    expect(quantityFits(0.125, unit('l'))).toBe(true);
    expect(quantityFits(1.2345, unit('kg'))).toBe(false);
    expect(quantityFits(2.5, unit('piece'))).toBe(false);
    expect(quantityFits(2.5, unit('carton'))).toBe(false);
    expect(quantityFits(3, unit('carton'))).toBe(true);
  });
});

describe('fixedFactor and resolvePurchaseUnit', () => {
  it('convert units of one fixed dimension by themselves, never a package or another dimension', () => {
    expect(fixedFactor(unit('kg'), unit('g'))).toBe(1000);
    expect(fixedFactor(unit('g'), unit('kg'))).toBe(0.001);
    expect(fixedFactor(unit('l'), unit('ml'))).toBe(1000);
    expect(fixedFactor(unit('kg'), unit('piece'))).toBeNull();
    expect(fixedFactor(unit('carton'), unit('piece'))).toBeNull();
    expect(fixedFactor(unit('piece'), unit('piece'))).toBe(1);
  });

  it('needs a factor or the weight on receipt for the rest, and refuses the base unit itself', () => {
    expect(resolvePurchaseUnit(unit('kg'), unit('g'), { factor: 5, weighed: false })).toEqual({ ok: true, factor: 1000, weighed: false });
    expect(resolvePurchaseUnit(unit('carton'), unit('piece'), { factor: 36, weighed: false })).toEqual({ ok: true, factor: 36, weighed: false });
    expect(resolvePurchaseUnit(unit('carton'), unit('g'), { factor: null, weighed: true })).toEqual({ ok: true, factor: null, weighed: true });
    expect(resolvePurchaseUnit(unit('carton'), unit('piece'), { factor: null, weighed: false })).toEqual({ ok: false, reason: 'FACTOR_REQUIRED' });
    expect(resolvePurchaseUnit(unit('kg'), unit('piece'), { factor: null, weighed: false })).toEqual({ ok: false, reason: 'FACTOR_REQUIRED' });
    expect(resolvePurchaseUnit(unit('piece'), unit('piece'), { factor: 1, weighed: false })).toEqual({ ok: false, reason: 'IS_BASE_UNIT' });
  });

  it('offers the base unit and its own dimension for the actual weight', () => {
    expect(actualUnitsFor(unit('g'), STANDARD).map((u) => u.code)).toEqual(['g', 'kg']);
    expect(actualUnitsFor(unit('l'), STANDARD).map((u) => u.code)).toEqual(['l', 'ml']);
    expect(actualUnitsFor(unit('carton'), STANDARD).map((u) => u.code)).toEqual(['carton']);
  });
});

describe('receivedQuantity', () => {
  const line = (fields: Partial<{ unit_id: number | null; qty: number; actual_qty: number | null; actual_unit_id: number | null }>) => ({
    unit_id: null,
    qty: 1,
    actual_qty: null,
    actual_unit_id: null,
    ...fields,
  });

  it('converts by the factor: 2 cartons of 36 are 72 pieces', () => {
    const got = receivedQuantity(line({ unit_id: unit('carton').id, qty: 2 }), unit('piece'), [bought('carton', 36)], byId);
    expect(got).toEqual({ ok: true, value: { unit: unit('carton'), factor: 36, baseQty: 72 } });
  });

  it('converts by the actual weight: 1 carton weighing 7 kg is 7000 g', () => {
    const got = receivedQuantity(line({ unit_id: unit('carton').id, qty: 1, actual_qty: 7, actual_unit_id: unit('kg').id }), unit('g'), [bought('carton', null, 1)], byId);
    expect(got).toEqual({ ok: true, value: { unit: unit('carton'), factor: 7000, baseQty: 7000 } });
  });

  it('takes the base unit without a purchase unit, as before units', () => {
    expect(receivedQuantity(line({ qty: 12.5 }), unit('kg'), [], byId)).toEqual({ ok: true, value: { unit: unit('kg'), factor: 1, baseQty: 12.5 } });
    expect(receivedQuantity(line({ qty: 2.5 }), unit('piece'), [], byId)).toEqual({ ok: false, problem: { field: 'qty', reason: 'NOT_INTEGER' } });
  });

  it('names what is wrong', () => {
    const fails = (fields: Parameters<typeof line>[0], base: Unit, units: ProductUnit[]) => {
      const got = receivedQuantity(line(fields), base, units, byId);
      return got.ok ? null : got.problem;
    };
    expect(fails({ unit_id: unit('pack').id }, unit('piece'), [bought('carton', 36)])).toEqual({ field: 'unit_id', reason: 'UNIT_NOT_ALLOWED' });
    expect(fails({ unit_id: unit('carton').id, qty: 1.5 }, unit('piece'), [bought('carton', 36)])).toEqual({ field: 'qty', reason: 'NOT_INTEGER' });
    expect(fails({ unit_id: unit('carton').id }, unit('g'), [bought('carton', null, 1)])).toEqual({ field: 'actual_qty', reason: 'ACTUAL_QTY_REQUIRED' });
    expect(fails({ unit_id: unit('carton').id, actual_qty: 2, actual_unit_id: unit('l').id }, unit('g'), [bought('carton', null, 1)])).toEqual({
      field: 'actual_unit_id',
      reason: 'UNIT_INCOMPATIBLE',
    });
    // A factor that splits a piece: 1 box of 2.5.
    expect(fails({ unit_id: unit('box').id }, unit('piece'), [bought('box', 2.5)])).toEqual({ field: 'qty', reason: 'NOT_INTEGER' });
  });
});

describe('baseUnitCost', () => {
  it("is the line's cost before VAT over what entered stock", () => {
    // 2 cartons at 30 before VAT, 72 pieces: 0.833333
    expect(baseUnitCost(30, 2, 72, 60, false)).toBe(0.833333);
    // 1 carton at 30 with VAT (net 26.09), 36 pieces: 0.724722
    expect(baseUnitCost(30, 1, 36, 26.09, true)).toBe(0.724722);
    // A carton of meat at 140 weighing 7000 g: 0.02 a gram
    expect(baseUnitCost(140, 1, 7000, 140, false)).toBe(0.02);
    expect(baseUnitCost(10, 1, 0, 10, false)).toBe(0);
  });
});
