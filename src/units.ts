import type { Language, Product, Unit } from '../shared/types';
import { allowsFraction } from '../shared/units';

/**
 * Units of measure in the screens (owner, 2026-12-13): a unit's name in the
 * user's language, a product's base unit, and the number fields' rules
 * (decimals for a weight or a volume only, as the server checks).
 */

/** A unit's name; an English name left empty shows the Arabic one. */
export const unitName = (unit: Pick<Unit, 'name_ar' | 'name_en'>, lang: Language): string => (lang === 'en' && unit.name_en ? unit.name_en : unit.name_ar);

/** The product's base unit from the list, if it is there. */
export const baseUnitOf = (product: Pick<Product, 'base_unit_id'>, units: readonly Unit[]): Unit | undefined =>
  units.find((u) => u.id === product.base_unit_id);

/** A product's unit as the screens show it: its unit's name, else the text it was saved with. */
export const productUnitName = (product: Pick<Product, 'base_unit_id' | 'unit_ar' | 'unit_en'>, units: readonly Unit[], lang: Language): string => {
  const unit = baseUnitOf(product, units);
  if (unit) return unitName(unit, lang);
  return lang === 'en' && product.unit_en ? product.unit_en : product.unit_ar;
};

/** The step of a quantity field in this unit: 0.001 for a weight or a volume, 1 otherwise (and when unknown). */
export const qtyStep = (unit: Pick<Unit, 'dimension'> | undefined): string => (unit && allowsFraction(unit) ? '0.001' : '1');

/** Whether a quantity field in this unit takes a decimal point. */
export const takesDecimals = (unit: Pick<Unit, 'dimension'> | undefined): boolean => Boolean(unit && allowsFraction(unit));
