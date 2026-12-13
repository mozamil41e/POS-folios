import { STANDARD_UNITS, standardUnitCode, type UnitDimension } from '../../../../shared/units.ts';
import type { Unit } from '../../../../shared/types.ts';
import { isDuplicateKey } from '../../db/errors.ts';
import * as repo from './repository.ts';

/**
 * A unit named by text (owner, 2026-12-13): older clients and the CSV file
 * send a product's unit as text, as before units existed. The same reading as
 * migration 011 gave the products of that day: a standard unit the text names
 * (its name or an old spelling: "حبه", "كيلو", "Pcs"), else the unit of that
 * name, else a new package unit of that name. The Arabic text decides; the
 * English one only when there is no Arabic text.
 */

const cleanName = (text: string) => text.trim().replace(/\s+/g, ' ');

/** The dimension a unit text will have without touching the database (the import's preview). */
export function dimensionForText(unitAr: string, unitEn: string, known: readonly Unit[]): UnitDimension {
  const name = cleanName(unitAr);
  const code = name ? standardUnitCode(name) : standardUnitCode(unitEn);
  if (code) return STANDARD_UNITS.find((u) => u.code === code)?.dimension ?? 'count';
  if (!name) return 'count';
  const key = name.toLowerCase();
  return known.find((u) => u.name_ar.toLowerCase() === key)?.dimension ?? 'package';
}

export async function unitForText(q: repo.Executor, unitAr: string, unitEn: string, at: string): Promise<{ unit: Unit; created: boolean }> {
  const name = cleanName(unitAr);
  const code = name ? standardUnitCode(name) : standardUnitCode(unitEn) ?? 'piece';
  const standard = code ? await repo.units.findByCode(q, code) : undefined;
  if (standard) return { unit: standard, created: false };
  const named = await repo.units.findByName(q, name);
  if (named) return { unit: named, created: false };
  // Its English name only when the English text is one: no Arabic letters, and not another unit's name.
  const english = unitEn.trim();
  const keepEnglish = english !== '' && !/[؀-ۿ]/.test(english) && !standardUnitCode(english);
  try {
    const id = await repo.units.insert(q, {
      code: null,
      name_ar: name,
      name_en: keepEnglish ? english : '',
      dimension: 'package',
      base_size: null,
      created_at: at,
    });
    return { unit: (await repo.units.findById(q, id)) as Unit, created: true };
  } catch (err) {
    // The same new unit made by another request at the same moment: use theirs.
    const again = isDuplicateKey(err, 'uq_units_name_ar') ? await repo.units.findByName(q, name) : undefined;
    if (again) return { unit: again, created: false };
    throw err;
  }
}
