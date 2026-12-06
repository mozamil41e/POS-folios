import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { PermissionKey, RoleRecord } from '../../../shared/types';
import { ALL_PERMISSION_KEYS, PERMISSION_GROUPS } from '../../../shared/permissions';
import { useLang } from '../../i18n-context';
import { hasArabic } from '../../../shared/validation';
import { FIELD_CLASS, fieldsOf, formatErrors, FormField, Modal } from '../../ui';
import { OVERLAY, PRIMARY_BUTTON, SECONDARY_BUTTON } from './styles';
import type { RolePayload } from './types';
import { useUsersWords } from './messages';

/** A new role starts with what a cashier needs to sell and look. */
const STARTING_PERMISSIONS: PermissionKey[] = ['pos.access', 'sales.view', 'inventory.view'];

interface NewRoleModalProps {
  onCreate: (payload: RolePayload) => Promise<RoleRecord | null>;
  /** After the role is saved: the screen opens it. */
  onCreated: (role: RoleRecord) => void;
  onClose: () => void;
}

/** Creates a custom role with its permissions. */
export function NewRoleModal({ onCreate, onCreated, onClose }: NewRoleModalProps) {
  const t = useUsersWords();
  const lang = useLang();
  const isAr = lang === 'ar';
  const [form, setForm] = useState<RolePayload>({ name_ar: '', name_en: '', description_ar: '', description_en: '', permissions: STARTING_PERMISSIONS });
  const [creating, setCreating] = useState(false);
  // The owner's input rules (2026-12-06): Arabic letters in the Arabic name, none in the English one.
  const [tried, setTried] = useState(false);
  const { errors, ok } = formatErrors(fieldsOf(form, { name_ar: 'arabic', name_en: 'english' }), lang, tried);

  const toggle = (key: PermissionKey) =>
    setForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(key) ? prev.permissions.filter((p) => p !== key) : [...prev.permissions, key],
    }));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!ok) return;
    setCreating(true);
    try {
      // The English name and description fall back to the Arabic ones on the
      // server; an Arabic description goes in the Arabic one only (2026-12-06).
      const created = await onCreate({
        ...form,
        description_en: hasArabic(form.description_ar) ? '' : form.description_ar,
      });
      if (created) onCreated(created);
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal onClose={onClose} className={OVERLAY}>
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t.newRoleTitle}</h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label={t.roleNameAr} error={errors.name_ar}>
            {(field) => (
              <input
                {...field}
                required
                type="text"
                placeholder={t.roleNameArExample}
                value={form.name_ar}
                onChange={(e) => setForm((prev) => ({ ...prev, name_ar: e.target.value }))}
                className={FIELD_CLASS}
              />
            )}
          </FormField>
          <FormField label={t.roleNameEn} error={errors.name_en}>
            {(field) => (
              <input
                {...field}
                type="text"
                placeholder={t.roleNameEnExample}
                value={form.name_en}
                onChange={(e) => setForm((prev) => ({ ...prev, name_en: e.target.value }))}
                className={FIELD_CLASS}
              />
            )}
          </FormField>
          <div className="sm:col-span-2">
            <FormField label={t.description}>
              {(field) => (
                <input
                  {...field}
                  type="text"
                  placeholder={t.descriptionExample}
                  value={form.description_ar}
                  // One description for both languages, as before.
                  onChange={(e) => setForm((prev) => ({ ...prev, description_ar: e.target.value, description_en: e.target.value }))}
                  className={FIELD_CLASS}
                />
              )}
            </FormField>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-900 dark:text-white">
              {t.grantedPermissions} ({form.permissions.length}/{ALL_PERMISSION_KEYS.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setForm((prev) => ({ ...prev, permissions: [...ALL_PERMISSION_KEYS] }))}
                className="min-h-9 px-2 text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                {t.selectAll}
              </button>
              <button type="button" onClick={() => setForm((prev) => ({ ...prev, permissions: [] }))} className="min-h-9 px-2 text-slate-500 hover:underline">
                {t.clearAll}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {PERMISSION_GROUPS.map((group) => (
              <fieldset key={group.id} className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 bg-slate-50/50 dark:bg-slate-950/40 space-y-1.5">
                <legend className="sr-only">{isAr ? group.title_ar : group.title_en}</legend>
                <div aria-hidden="true" className="text-xs font-bold text-slate-800 dark:text-slate-200 pb-1 border-b border-slate-200/70 dark:border-slate-800">
                  {isAr ? group.title_ar : group.title_en}
                </div>
                {group.permissions.map((perm) => (
                  <label key={perm.key} className="flex items-center gap-2 text-xs cursor-pointer min-h-8">
                    <input
                      type="checkbox"
                      checked={form.permissions.includes(perm.key)}
                      onChange={() => toggle(perm.key)}
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                    />
                    <span className="text-slate-700 dark:text-slate-300">{isAr ? perm.label_ar : perm.label_en}</span>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="submit" disabled={creating} className={PRIMARY_BUTTON}>
            {creating ? t.creating : t.createRole}
          </button>
        </div>
      </form>
    </Modal>
  );
}
