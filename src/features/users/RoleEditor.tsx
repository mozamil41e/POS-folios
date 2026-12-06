import { useState, type FormEvent } from 'react';
import { CheckSquare, Lock, Trash2 } from 'lucide-react';
import type { PermissionKey, RoleRecord } from '../../../shared/types';
import { ALL_PERMISSION_KEYS, PERMISSION_GROUPS } from '../../../shared/permissions';
import { useLang } from '../../i18n-context';
import { FIELD_CLASS, fieldsOf, formatErrors, FormField } from '../../ui';
import { DANGER_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from './styles';
import type { RolePayload } from './types';
import { useUsersWords } from './messages';

/**
 * Remounts the editor (fresh draft) when the role or its saved values change,
 * not when only its user count does. Replaces the effect that copied the role
 * into the draft on every new list (R4.6a).
 */
export const roleEditorKey = (role: RoleRecord) =>
  [role.id, role.name_ar, role.name_en, role.description_ar, role.description_en, role.permissions.join(',')].join('|');

interface RoleEditorProps {
  role: RoleRecord;
  onSave: (id: number, payload: RolePayload) => Promise<boolean>;
  onDelete: (role: RoleRecord) => void;
}

/** One role's names, description and permission matrix. The administrator role is locked. */
export function RoleEditor({ role, onSave, onDelete }: RoleEditorProps) {
  const t = useUsersWords();
  const lang = useLang();
  const isAr = lang === 'ar';
  const locked = role.slug === 'admin';
  const total = ALL_PERMISSION_KEYS.length;
  const [draft, setDraft] = useState<RolePayload>(() => ({
    name_ar: role.name_ar,
    name_en: role.name_en,
    description_ar: role.description_ar,
    description_en: role.description_en,
    permissions: [...role.permissions],
  }));
  const [saving, setSaving] = useState(false);
  // The owner's input rules (2026-12-06): Arabic letters in the Arabic name,
  // none in the English name and description; the stored ones are not judged again.
  const [tried, setTried] = useState(false);
  const { errors, ok } = formatErrors(fieldsOf(draft, { name_ar: 'arabic', name_en: 'english', description_en: 'english' }, role), lang, tried);

  const togglePermission = (key: PermissionKey) => {
    if (locked) return;
    setDraft((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(key) ? prev.permissions.filter((p) => p !== key) : [...prev.permissions, key],
    }));
  };

  const toggleGroup = (keys: PermissionKey[]) => {
    if (locked) return;
    setDraft((prev) => {
      const all = keys.every((k) => prev.permissions.includes(k));
      return {
        ...prev,
        permissions: all ? prev.permissions.filter((p) => !keys.includes(p)) : Array.from(new Set([...prev.permissions, ...keys])),
      };
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!ok) return;
    setSaving(true);
    try {
      await onSave(role.id, draft);
    } finally {
      setSaving(false);
    }
  };

  const hasUsers = (role.users_count ?? 0) > 0;

  return (
    <form
      onSubmit={handleSubmit}
      className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <span>{isAr ? role.name_ar : role.name_en}</span>
            <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
              ({draft.permissions.length} / {total} {t.permissionsWord})
            </span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.roleEditorHint}</p>
        </div>

        {!locked && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setDraft((prev) => ({ ...prev, permissions: [...ALL_PERMISSION_KEYS] }))} className={SECONDARY_BUTTON}>
              {t.selectAll}
            </button>
            <button type="button" onClick={() => setDraft((prev) => ({ ...prev, permissions: [] }))} className={SECONDARY_BUTTON}>
              {t.clearAll}
            </button>
          </div>
        )}
      </div>

      {locked && (
        <div className="flex items-center gap-2.5 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
          <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t.adminLocked}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <FormField label={t.roleNameAr} error={errors.name_ar}>
          {(field) => (
            <input {...field} required type="text" disabled={locked} value={draft.name_ar} onChange={(e) => setDraft((prev) => ({ ...prev, name_ar: e.target.value }))} className={FIELD_CLASS} />
          )}
        </FormField>
        <FormField label={t.roleNameEn} error={errors.name_en}>
          {(field) => (
            <input {...field} type="text" disabled={locked} value={draft.name_en} onChange={(e) => setDraft((prev) => ({ ...prev, name_en: e.target.value }))} className={FIELD_CLASS} />
          )}
        </FormField>
        <div className="sm:col-span-2">
          <FormField label={t.roleDescription} error={isAr ? undefined : errors.description_en}>
            {(field) => (
              <input
                {...field}
                type="text"
                // The description of the screen's language; the other one is kept.
                value={isAr ? draft.description_ar : draft.description_en}
                onChange={(e) => setDraft((prev) => (isAr ? { ...prev, description_ar: e.target.value } : { ...prev, description_en: e.target.value }))}
                className={FIELD_CLASS}
              />
            )}
          </FormField>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {PERMISSION_GROUPS.map((group) => {
          const keys = group.permissions.map((p) => p.key);
          const checkedCount = keys.filter((k) => draft.permissions.includes(k)).length;
          const all = checkedCount === keys.length;
          return (
            <div key={group.id} className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 bg-slate-50/60 dark:bg-slate-950/40 space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-slate-800">
                <div className="text-xs font-bold text-slate-900 dark:text-white">{isAr ? group.title_ar : group.title_en}</div>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => toggleGroup(keys)}
                  className="inline-flex items-center gap-1 min-h-9 px-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline disabled:opacity-50 tabular-nums"
                >
                  <CheckSquare className="w-3 h-3" aria-hidden="true" />
                  <span>
                    {checkedCount}/{keys.length} {all ? t.groupClear : t.groupSelect}
                  </span>
                </button>
              </div>

              <div className="space-y-2">
                {group.permissions.map((perm) => {
                  const checked = draft.permissions.includes(perm.key);
                  return (
                    <label
                      key={perm.key}
                      className={`flex items-start gap-2.5 p-2 rounded-lg border transition-colors ${
                        locked ? 'cursor-default opacity-80' : 'cursor-pointer hover:bg-white dark:hover:bg-slate-900'
                      } ${checked ? 'bg-white dark:bg-slate-900 border-emerald-700/40 dark:border-emerald-500/40' : 'border-transparent'}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={locked}
                        onChange={() => togglePermission(perm.key)}
                        className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">{isAr ? perm.label_ar : perm.label_en}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{isAr ? perm.desc_ar : perm.desc_en}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
        <div>
          {role.is_system !== 1 && (
            <button
              type="button"
              disabled={hasUsers}
              onClick={() => onDelete(role)}
              title={hasUsers ? t.reassignBeforeDelete : ''}
              className={DANGER_BUTTON}
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              {t.deleteRole}
            </button>
          )}
        </div>
        <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
          {saving ? t.saving : t.saveRole}
        </button>
      </div>
    </form>
  );
}
