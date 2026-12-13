import { useState, type FormEvent } from 'react';
import { Edit3, Plus, X } from 'lucide-react';
import type { Language, Unit, UnitDimension } from '../../../shared/types';
import { FIELD_CLASS, fieldsOf, formatErrors, FormField, ICON_BUTTON, MODAL_PANEL, Modal, numberKeys, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../ui';
import { inventoryMessages } from './messages';
import type { UnitPayload } from './types';

/**
 * Inventory > Units (owner, 2026-12-13, stage A): the units stock is kept and
 * bought in. A unit is added with its type (count, weight, volume or a
 * package) and, unless a package, its size; afterwards only its names change
 * (the products kept in it take the new name). Units are never deleted.
 */
export interface UnitHandlers {
  onCreateUnit?: (payload: UnitPayload) => Promise<number>;
  onUpdateUnit?: (id: number, payload: { name_ar: string; name_en: string }) => Promise<boolean>;
}

interface UnitsPanelProps extends UnitHandlers {
  lang: Language;
  units: Unit[];
  /** inventory.manage */
  canManage: boolean;
}

const DIMENSIONS: readonly UnitDimension[] = ['count', 'mass', 'volume', 'package'];

const ROW_BUTTON = `${ICON_BUTTON} border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800`;

export function UnitsPanel({ lang, units, canManage, onCreateUnit, onUpdateUnit }: UnitsPanelProps) {
  const t = inventoryMessages[lang];
  /** The form: null closed, { unit: null } a new one. */
  const [form, setForm] = useState<{ unit: Unit | null } | null>(null);
  const dimensionName: Record<UnitDimension, string> = { count: t.dimCount, mass: t.dimMass, volume: t.dimVolume, package: t.dimPackage };
  const nameOf = (u: Unit) => (lang === 'en' && u.name_en ? u.name_en : u.name_ar);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-slate-500 dark:text-slate-400">{t.unitsIntro}</p>
        {canManage && onCreateUnit && (
          <button type="button" onClick={() => setForm({ unit: null })} className={`${PRIMARY_BUTTON} self-start whitespace-nowrap`}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            {t.addUnit}
          </button>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-3 px-4 text-start font-medium">{t.unitNameAr}</th>
              <th className="py-3 px-4 text-start font-medium">{t.unitNameEn}</th>
              <th className="py-3 px-4 text-start font-medium">{t.colDimension}</th>
              <th className="py-3 px-4 text-start font-medium">{t.colSize}</th>
              {canManage && onUpdateUnit && <th className="py-3 px-4" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {units.map((u) => (
              <tr key={u.id}>
                <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                  {u.name_ar}
                  {u.code && <span className="ms-2 text-[10px] font-normal text-slate-400">{t.standardUnit}</span>}
                </td>
                <td className="py-3 px-4 text-slate-600 dark:text-slate-300" dir="ltr">
                  {u.name_en}
                </td>
                <td className="py-3 px-4">{dimensionName[u.dimension]}</td>
                <td className="py-3 px-4 font-mono tabular-nums">
                  {u.dimension === 'package' || u.base_size === null ? t.perProduct : t.sizeOf(String(u.base_size), u.dimension)}
                </td>
                {canManage && onUpdateUnit && (
                  <td className="py-3 px-4 text-end">
                    <button type="button" onClick={() => setForm({ unit: u })} aria-label={t.renameUnit(nameOf(u))} className={ROW_BUTTON}>
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {form && (
        <UnitFormModal
          key={form.unit?.id ?? 'new'}
          lang={lang}
          unit={form.unit}
          onSave={(payload) =>
            form.unit ? onUpdateUnit?.(form.unit.id, { name_ar: payload.name_ar, name_en: payload.name_en }) : onCreateUnit?.(payload).then(Boolean)
          }
          onClose={() => setForm(null)}
        />
      )}
    </div>
  );
}

/** Adds a unit, or renames one (its products follow); a unit's type and size never change. */
function UnitFormModal({
  lang,
  unit,
  onSave,
  onClose,
}: {
  lang: Language;
  unit: Unit | null;
  onSave: (payload: UnitPayload) => Promise<boolean> | undefined;
  onClose: () => void;
}) {
  const t = inventoryMessages[lang];
  const [names, setNames] = useState(() => ({
    name_ar: unit?.name_ar ?? '',
    // An English name that only repeats the Arabic one is shown empty.
    name_en: unit && unit.name_en !== unit.name_ar ? unit.name_en : '',
  }));
  const [dimension, setDimension] = useState<UnitDimension>(unit?.dimension ?? 'package');
  const [size, setSize] = useState('');
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const { errors, ok } = formatErrors(fieldsOf(names, { name_ar: 'arabic', name_en: 'english' }, unit), lang, tried);
  const dimensionName: Record<UnitDimension, string> = { count: t.dimCount, mass: t.dimMass, volume: t.dimVolume, package: t.dimPackage };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!ok || !names.name_ar.trim() || saving) return;
    if (!unit && dimension !== 'package' && !(Number(size) > 0)) return;
    setSaving(true);
    try {
      const payload: UnitPayload = { ...names, dimension, base_size: dimension === 'package' ? null : Number(size) };
      if (await onSave(payload)) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <form onSubmit={handleSubmit} className={`${MODAL_PANEL} max-w-md`}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{unit ? t.renameUnit(unit.name_ar) : t.newUnitTitle}</h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>
        <FormField label={t.unitNameAr} error={errors.name_ar}>
          {(field) => <input {...field} required maxLength={30} value={names.name_ar} onChange={(e) => setNames({ ...names, name_ar: e.target.value })} className={FIELD_CLASS} />}
        </FormField>
        <FormField label={t.unitNameEn} error={errors.name_en}>
          {(field) => <input {...field} dir="ltr" maxLength={30} value={names.name_en} onChange={(e) => setNames({ ...names, name_en: e.target.value })} className={FIELD_CLASS} />}
        </FormField>
        {!unit && (
          <>
            <FormField label={t.dimension} hint={dimension === 'package' ? t.dimPackageHint : undefined}>
              {(field) => (
                <select {...field} value={dimension} onChange={(e) => setDimension(DIMENSIONS.find((d) => d === e.target.value) ?? 'package')} className={FIELD_CLASS}>
                  {DIMENSIONS.map((d) => (
                    <option key={d} value={d}>
                      {dimensionName[d]}
                    </option>
                  ))}
                </select>
              )}
            </FormField>
            {dimension !== 'package' && (
              <FormField label={t.sizeLabel(dimension)}>
                {(field) => (
                  <input {...field} required type="number" inputMode="decimal" min="0" step="any" onKeyDown={numberKeys()} value={size} onChange={(e) => setSize(e.target.value)} className={`${FIELD_CLASS} font-mono`} />
                )}
              </FormField>
            )}
          </>
        )}
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
            {t.saveUnit}
          </button>
        </div>
      </form>
    </Modal>
  );
}
