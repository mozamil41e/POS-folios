import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Edit3, Plus, Trash2, X } from 'lucide-react';
import type { Category, Language } from '../../../shared/types';
import { translations } from '../../i18n';
import { FIELD_CLASS, fieldsOf, formatErrors, FormField, ICON_BUTTON, MODAL_PANEL, Modal, PRIMARY_BUTTON, SECONDARY_BUTTON, useConfirm } from '../../ui';
import { inventoryMessages } from './messages';

/**
 * Inventory > Categories (R1.11c, option a): add, rename, reorder (POS tab
 * order) and delete categories. A category that still has products cannot be
 * deleted; the server refuses it too (409 CATEGORY_IN_USE).
 */
export interface CategoryHandlers {
  onCreateCategory?: (payload: { name_ar: string; name_en: string }) => Promise<number>;
  onUpdateCategory?: (id: number, payload: { name_ar: string; name_en: string }) => Promise<boolean>;
  onDeleteCategory?: (id: number) => Promise<boolean>;
  onReorderCategories?: (ids: number[]) => Promise<boolean>;
}

interface CategoriesPanelProps extends CategoryHandlers {
  lang: Language;
  categories: Category[];
  /** inventory.manage */
  canManage: boolean;
}

const ROW_BUTTON = `${ICON_BUTTON} border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800`;

export function CategoriesPanel({ lang, categories, canManage, onCreateCategory, onUpdateCategory, onDeleteCategory, onReorderCategories }: CategoriesPanelProps) {
  const t = inventoryMessages[lang];
  const isAr = lang === 'ar';
  const confirm = useConfirm();
  /** The form: null closed, { category: null } a new one. */
  const [form, setForm] = useState<{ category: Category | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const nameOf = (c: Category) => (isAr ? c.name_ar : c.name_en);

  const handleDelete = async (c: Category) => {
    if (busy) return;
    const confirmed = await confirm({ title: t.deleteCategoryTitle(nameOf(c)), confirmLabel: translations[lang].confirmDelete, tone: 'danger' });
    if (!confirmed) return;
    setBusy(true);
    try {
      await onDeleteCategory?.(c.id);
    } finally {
      setBusy(false);
    }
  };

  const move = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (busy || target < 0 || target >= categories.length) return;
    const ids = categories.map((c) => c.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    setBusy(true);
    try {
      await onReorderCategories?.(ids);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-slate-500 dark:text-slate-400">{t.categoriesHint}</p>
        {canManage && onCreateCategory && (
          <button type="button" onClick={() => setForm({ category: null })} className={`${PRIMARY_BUTTON} self-start whitespace-nowrap`}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            {t.addCategory}
          </button>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-3 px-4 text-start font-medium w-16">#</th>
              <th className="py-3 px-4 text-start font-medium">{t.catNameAr}</th>
              <th className="py-3 px-4 text-start font-medium">{t.catNameEn}</th>
              <th className="py-3 px-4 text-center font-medium">{t.catProducts}</th>
              {canManage && <th className="py-3 px-4 text-end font-medium">{t.catActions}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {categories.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 5 : 4} className="py-10 text-center text-slate-400">
                  {t.noCategories}
                </td>
              </tr>
            ) : (
              categories.map((c, index) => (
                <tr key={c.id}>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500">{index + 1}</td>
                  <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{c.name_ar}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{c.name_en}</td>
                  <td className="py-3 px-4 text-center font-mono tabular-nums">{c.product_count}</td>
                  {canManage && (
                    <td className="py-3 px-4 text-end">
                      <div className="inline-flex items-center gap-1.5">
                        <button type="button" disabled={busy || index === 0} onClick={() => void move(index, -1)} aria-label={t.moveUp(nameOf(c))} className={ROW_BUTTON}>
                          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={busy || index === categories.length - 1}
                          onClick={() => void move(index, 1)}
                          aria-label={t.moveDown(nameOf(c))}
                          className={ROW_BUTTON}
                        >
                          <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button type="button" onClick={() => setForm({ category: c })} aria-label={t.editCategoryOf(nameOf(c))} className={ROW_BUTTON}>
                          <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={busy || c.product_count > 0}
                          onClick={() => void handleDelete(c)}
                          title={c.product_count > 0 ? t.moveProductsFirst : undefined}
                          aria-label={t.deleteCategoryOf(nameOf(c))}
                          className={`${ICON_BUTTON} border-red-200 dark:border-red-900/60 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30`}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {form && (
        <CategoryFormModal
          key={form.category?.id ?? 'new'}
          lang={lang}
          category={form.category}
          onSave={(payload) => (form.category ? onUpdateCategory?.(form.category.id, payload) : onCreateCategory?.(payload).then(Boolean))}
          onClose={() => setForm(null)}
        />
      )}
    </div>
  );
}

/** Names a new category, or renames one (its products follow). */
function CategoryFormModal({
  lang,
  category,
  onSave,
  onClose,
}: {
  lang: Language;
  category: Category | null;
  onSave: (payload: { name_ar: string; name_en: string }) => Promise<boolean> | undefined;
  onClose: () => void;
}) {
  const t = inventoryMessages[lang];
  const [form, setForm] = useState(() => ({
    name_ar: category?.name_ar ?? '',
    // An English name that only repeats the Arabic one is shown empty.
    name_en: category && category.name_en !== category.name_ar ? category.name_en : '',
  }));
  const [saving, setSaving] = useState(false);
  // The owner's input rules (2026-12-06): Arabic letters in the Arabic name,
  // none in the English one; the stored names are not judged again.
  const [tried, setTried] = useState(false);
  const { errors, ok } = formatErrors(fieldsOf(form, { name_ar: 'arabic', name_en: 'english' }, category), lang, tried);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!ok || !form.name_ar.trim() || saving) return;
    setSaving(true);
    try {
      if (await onSave(form)) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <form onSubmit={handleSubmit} className={`${MODAL_PANEL} max-w-md`}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{category ? t.editCategoryTitle : t.newCategoryTitle}</h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>
        {category && category.product_count > 0 && (
          <p className="p-2.5 rounded-lg text-xs bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">{t.renameApplies(category.product_count)}</p>
        )}
        <FormField label={t.catNameAr} error={errors.name_ar}>
          {(field) => <input {...field} required maxLength={60} value={form.name_ar} onChange={(e) => setForm({ ...form, name_ar: e.target.value })} className={FIELD_CLASS} />}
        </FormField>
        <FormField label={t.catNameEnOptional} error={errors.name_en}>
          {(field) => <input {...field} dir="ltr" maxLength={60} value={form.name_en} onChange={(e) => setForm({ ...form, name_en: e.target.value })} className={FIELD_CLASS} />}
        </FormField>
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
            {t.saveCategory}
          </button>
        </div>
      </form>
    </Modal>
  );
}
