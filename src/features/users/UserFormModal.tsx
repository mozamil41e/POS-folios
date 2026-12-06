import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { AuthUser, ManagedUser, RoleRecord } from '../../../shared/types';
import { ALL_PERMISSION_KEYS } from '../../../shared/permissions';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../../../shared/validation';
import { useLang } from '../../i18n-context';
import { FIELD_CLASS, fieldsOf, formatErrors, FormField, keypadFor, Modal, typedValue } from '../../ui';
import { OVERLAY, PRIMARY_BUTTON, SECONDARY_BUTTON } from './styles';
import type { UserPayload, UserUpdate } from './types';
import { useUsersWords } from './messages';

interface UserFormModalProps {
  /** null: a new account. */
  user: ManagedUser | null;
  roles: RoleRecord[];
  currentUser: AuthUser;
  onCreate: (payload: UserPayload) => Promise<boolean>;
  onUpdate: (id: number, payload: UserUpdate) => Promise<boolean>;
  onClose: () => void;
}

function initialForm(user: ManagedUser | null, roles: RoleRecord[]) {
  if (user) {
    return {
      full_name: user.full_name,
      email: user.email,
      phone: user.phone || '',
      password: '',
      role_id: user.role_id || roles[0]?.id || 0,
      is_active: user.is_active === 1,
    };
  }
  const cashier = roles.find((r) => r.slug === 'cashier') ?? roles[0];
  return { full_name: '', email: '', phone: '', password: '', role_id: cashier?.id ?? 0, is_active: true };
}

/** Adds an account or edits one; closes only when the save succeeded. */
export function UserFormModal({ user, roles, currentUser, onCreate, onUpdate, onClose }: UserFormModalProps) {
  const t = useUsersWords();
  const lang = useLang();
  const isAr = lang === 'ar';
  const [form, setForm] = useState(() => initialForm(user, roles));
  const [saving, setSaving] = useState(false);
  // The owner's input rules (2026-12-06): a full email address, a phone of 9 to
  // 10 digits; an account's own stored values are not judged again.
  const [tried, setTried] = useState(false);
  const { errors, ok } = formatErrors(fieldsOf(form, { email: 'email', phone: 'phone' }, user), lang, tried);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!ok) return;
    setSaving(true);
    try {
      const base = { full_name: form.full_name, email: form.email, phone: form.phone, role_id: Number(form.role_id), is_active: form.is_active };
      const ok = user
        ? await onUpdate(user.id, { ...base, password: form.password.trim() || undefined })
        : await onCreate({ ...base, password: form.password });
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  const role = roles.find((r) => r.id === Number(form.role_id));
  const total = ALL_PERMISSION_KEYS.length;

  return (
    <Modal onClose={onClose} className={OVERLAY}>
      {/* This form creates someone else's account: the browser must not offer the
          admin's own saved login (it used to put the email into the phone field). */}
      <form
        onSubmit={handleSubmit}
        autoComplete="off"
        className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{user ? t.editUserTitle : t.newUserTitle}</h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <FormField label={t.fullName}>
              {(field) => <input {...field} required type="text" value={form.full_name} onChange={(e) => set('full_name', e.target.value)} className={FIELD_CLASS} />}
            </FormField>
          </div>

          <FormField label={t.email} error={errors.email}>
            {(field) => (
              <input
                {...field}
                {...keypadFor('email')}
                name="user-form-email"
                required
                type="email"
                dir="ltr"
                autoComplete="off"
                value={form.email}
                onChange={(e) => set('email', e.target.value)}
                className={`${FIELD_CLASS} font-mono`}
              />
            )}
          </FormField>

          <FormField label={t.phone} error={errors.phone}>
            {(field) => (
              <input
                {...field}
                {...keypadFor('phone')}
                name="user-form-phone"
                type="tel"
                dir="ltr"
                autoComplete="off"
                placeholder="05xxxxxxxx"
                value={form.phone}
                onChange={(e) => set('phone', typedValue('phone', e.target.value, user?.phone))}
                className={`${FIELD_CLASS} font-mono`}
              />
            )}
          </FormField>

          <div className="sm:col-span-2 space-y-1.5">
            <FormField label={t.assignedRole}>
              {(field) => (
                <select {...field} required value={form.role_id} onChange={(e) => set('role_id', Number(e.target.value))} className={FIELD_CLASS}>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {isAr ? r.name_ar : r.name_en} ({t.rolePermissionCount(r.permissions.length)})
                    </option>
                  ))}
                </select>
              )}
            </FormField>
            {role && (
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="font-semibold text-slate-800 dark:text-slate-200">{t.permissionsSummary}</span>
                {(isAr ? role.description_ar : role.description_en) || t.permissionsEnabled(role.permissions.length, total)}
              </div>
            )}
          </div>

          <div className="sm:col-span-2">
            <FormField label={user ? t.newPassword : t.password} hint={t.passwordMin(PASSWORD_MIN_LENGTH)}>
              {(field) => (
                <input
                  {...field}
                  name="user-form-password"
                  required={!user}
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  minLength={PASSWORD_MIN_LENGTH}
                  maxLength={PASSWORD_MAX_LENGTH}
                  placeholder="••••••••"
                  value={form.password}
                  onChange={(e) => set('password', e.target.value)}
                  className={`${FIELD_CLASS} font-mono`}
                />
              )}
            </FormField>
          </div>

          <div className="sm:col-span-2">
            <label className="flex items-center gap-2.5 min-h-11 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={form.is_active}
                // Nobody can lock themselves out.
                disabled={user?.id === currentUser.id}
                onChange={(e) => set('is_active', e.target.checked)}
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
              />
              <span>{t.accountActive}</span>
            </label>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
            {saving ? t.saving : user ? t.saveChanges : t.createUser}
          </button>
        </div>
      </form>
    </Modal>
  );
}
