import { useMemo, useState } from 'react';
import { Edit3, Trash2, UserCheck, UserX } from 'lucide-react';
import type { AuthUser, ManagedUser, RoleRecord } from '../../../shared/types';
import { ALL_PERMISSION_KEYS } from '../../../shared/permissions';
import { formatDateTime } from '../../i18n';
import { useLang } from '../../i18n-context';
import { DataTable, FIELD_CLASS, SearchInput, type Column } from '../../ui';
import { useUsersWords } from './messages';

type StatusFilter = 'all' | 'active' | 'inactive';

const ICON_BUTTON = 'inline-flex items-center justify-center min-w-9 min-h-9 rounded-lg border transition-colors';

interface UsersTabProps {
  currentUser: AuthUser;
  users: ManagedUser[];
  roles: RoleRecord[];
  pageSize: number;
  onEdit: (user: ManagedUser) => void;
  onToggleStatus: (user: ManagedUser) => void;
  onDelete: (user: ManagedUser) => void;
}

/** The accounts: search, role and status filters, and one row per user. */
export function UsersTab({ currentUser, users, roles, pageSize, onEdit, onToggleStatus, onDelete }: UsersTabProps) {
  const t = useUsersWords();
  const lang = useLang();
  const isAr = lang === 'ar';
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && String(u.role_id) !== roleFilter) return false;
      if (statusFilter === 'active' && u.is_active !== 1) return false;
      if (statusFilter === 'inactive' && u.is_active !== 0) return false;
      if (!q) return true;
      return [u.full_name, u.email, u.phone, u.role_name_ar, u.role_name_en].some((text) => text.toLowerCase().includes(q));
    });
  }, [users, search, roleFilter, statusFilter]);

  const total = ALL_PERMISSION_KEYS.length;
  const columns: Column<ManagedUser>[] = [
    {
      key: 'user',
      header: t.colUser,
      cell: (u) => (
        <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <span>{u.full_name}</span>
          {u.id === currentUser.id && <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">({t.you})</span>}
        </div>
      ),
    },
    {
      key: 'contact',
      header: t.colContact,
      cell: (u) => (
        <>
          <div dir="ltr" className="font-mono text-slate-800 dark:text-slate-200 text-start">
            {u.email}
          </div>
          {u.phone && (
            <div dir="ltr" className="font-mono text-[11px] text-slate-500 dark:text-slate-400 text-start">
              {u.phone}
            </div>
          )}
        </>
      ),
    },
    {
      key: 'role',
      header: t.colRole,
      cell: (u) => (
        <>
          <div className="font-semibold text-slate-900 dark:text-slate-100">{isAr ? u.role_name_ar : u.role_name_en}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{t.permissionsOf(u.permissions_count, total)}</div>
        </>
      ),
    },
    {
      key: 'status',
      header: t.colStatus,
      cell: (u) => (
        <span className={`text-xs font-semibold ${u.is_active === 1 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
          {u.is_active === 1 ? t.active : t.inactive}
        </span>
      ),
    },
    {
      key: 'lastLogin',
      header: t.colLastLogin,
      className: 'text-slate-600 dark:text-slate-400 tabular-nums',
      cell: (u) => (u.last_login_at ? formatDateTime(u.last_login_at, lang) : t.neverSignedIn),
    },
    {
      key: 'actions',
      header: t.colActions,
      align: 'end',
      cell: (u) => (
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => onEdit(u)}
            title={t.editUser}
            className={`${ICON_BUTTON} gap-1 px-2.5 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800`}
          >
            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t.edit}</span>
          </button>
          {u.id !== currentUser.id && (
            <>
              <button
                type="button"
                onClick={() => onToggleStatus(u)}
                title={u.is_active === 1 ? t.deactivate : t.activate}
                aria-label={u.is_active === 1 ? t.deactivate : t.activate}
                className={`${ICON_BUTTON} border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800`}
              >
                {u.is_active === 1 ? (
                  <UserX className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                ) : (
                  <UserCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onDelete(u)}
                title={t.deleteUser}
                aria-label={t.deleteUser}
                className={`${ICON_BUTTON} border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30`}
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  const toolbar = (
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
      <SearchInput value={search} onChange={setSearch} placeholder={t.search} className="flex-1 max-w-sm" />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={t.roleFilter} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className={`${FIELD_CLASS} sm:w-44`}>
          <option value="all">{t.allRoles}</option>
          {roles.map((r) => (
            <option key={r.id} value={String(r.id)}>
              {isAr ? r.name_ar : r.name_en} ({r.permissions.length})
            </option>
          ))}
        </select>
        <select
          aria-label={t.statusFilter}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value === 'active' || e.target.value === 'inactive' ? e.target.value : 'all')}
          className={`${FIELD_CLASS} sm:w-44`}
        >
          <option value="all">{t.allStatuses}</option>
          <option value="active">{t.activeOnly}</option>
          <option value="inactive">{t.inactiveOnly}</option>
        </select>
      </div>
    </div>
  );

  return (
    <DataTable
      lang={lang}
      columns={columns}
      rows={rows}
      rowKey={(u) => u.id}
      emptyText={t.noMatches}
      pageSize={pageSize}
      resetKey={`${search}|${roleFilter}|${statusFilter}`}
      caption={t.usersDirectory}
      toolbar={toolbar}
    />
  );
}
