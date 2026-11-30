import { KeyRound, ShieldCheck } from 'lucide-react';
import type { RoleRecord } from '../../../shared/types';
import { ALL_PERMISSION_KEYS } from '../../../shared/permissions';
import { useLang } from '../../i18n-context';
import { RoleEditor, roleEditorKey } from './RoleEditor';
import type { RolePayload } from './types';
import { useUsersWords } from './messages';

interface RolesTabProps {
  roles: RoleRecord[];
  selectedRole: RoleRecord | null;
  onSelect: (id: number) => void;
  onSave: (id: number, payload: RolePayload) => Promise<boolean>;
  onDelete: (role: RoleRecord) => void;
}

/** The roles beside the chosen role's permissions. */
export function RolesTab({ roles, selectedRole, onSelect, onSave, onDelete }: RolesTabProps) {
  const t = useUsersWords();
  const isAr = useLang() === 'ar';
  const total = ALL_PERMISSION_KEYS.length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{t.availableRoles}</h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{roles.length}</span>
        </div>

        <div className="space-y-2">
          {roles.map((r) => {
            const active = selectedRole?.id === r.id;
            return (
              <button
                key={r.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(r.id)}
                className={`w-full text-start p-3 rounded-xl border transition-colors ${
                  active
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-700/60 dark:border-emerald-500/60'
                    : 'bg-slate-50/60 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:bg-slate-100/70 dark:hover:bg-slate-800/50 active:bg-slate-100 dark:active:bg-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    {r.slug === 'admin' ? (
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                    ) : (
                      <KeyRound className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                    )}
                    {isAr ? r.name_ar : r.name_en}
                  </span>
                  <span className="text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {r.permissions.length}/{total}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="truncate">{isAr ? r.description_ar || r.name_en : r.description_en || r.name_ar}</span>
                  <span className="shrink-0 tabular-nums">{t.roleUsers(r.users_count ?? 0)}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {selectedRole && <RoleEditor key={roleEditorKey(selectedRole)} role={selectedRole} onSave={onSave} onDelete={onDelete} />}
    </div>
  );
}
