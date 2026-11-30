import { useRef, useState } from 'react';
import { Plus, Shield, UserPlus, Users } from 'lucide-react';
import type { AuthUser, Language, ManagedUser, RoleRecord } from '../../../shared/types';
import { LanguageContext, useLang, useT } from '../../i18n-context';
import { KpiCard, KpiStrip, Tabs, useConfirm } from '../../ui';
import { NewRoleModal } from './NewRoleModal';
import { RolesTab } from './RolesTab';
import { PRIMARY_BUTTON } from './styles';
import type { RolePayload, UserPayload, UserUpdate } from './types';
import { useUsersWords } from './messages';
import { UserFormModal } from './UserFormModal';
import { UsersTab } from './UsersTab';

export interface UsersPermissionsViewProps {
  lang: Language;
  currentUser: AuthUser;
  users: ManagedUser[];
  roles: RoleRecord[];
  pageSize: number;
  onCreateUser: (payload: UserPayload) => Promise<boolean>;
  onUpdateUser: (id: number, payload: UserUpdate) => Promise<boolean>;
  onDeleteUser: (id: number) => Promise<boolean>;
  onCreateRole: (payload: RolePayload) => Promise<RoleRecord | null>;
  onUpdateRole: (id: number, payload: RolePayload) => Promise<boolean>;
  onDeleteRole: (id: number) => Promise<boolean>;
}

/**
 * Settings > Users & permissions (R4.6a, split from src/components): the
 * accounts and the roles. The words come from `useT().users`; the screen
 * gives its parts the language it is shown in.
 */
export function UsersPermissionsView(props: UsersPermissionsViewProps) {
  return (
    <LanguageContext.Provider value={props.lang}>
      <UsersScreen {...props} />
    </LanguageContext.Provider>
  );
}

type Section = 'users' | 'roles';

function UsersScreen({
  currentUser,
  users,
  roles,
  pageSize,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
  onCreateRole,
  onUpdateRole,
  onDeleteRole,
}: UsersPermissionsViewProps) {
  const words = useT();
  const t = useUsersWords();
  const isAr = useLang() === 'ar';
  const confirm = useConfirm();
  const [section, setSection] = useState<Section>('users');
  /** The user form: null closed, { user: null } a new account. */
  const [userForm, setUserForm] = useState<{ user: ManagedUser | null } | null>(null);
  const [newRoleOpen, setNewRoleOpen] = useState(false);
  const [selectedRoleId, setSelectedRoleId] = useState(roles[0]?.id ?? 0);
  // A role that disappeared (deleted) falls back to the first one.
  const selectedRole = roles.find((r) => r.id === selectedRoleId) ?? roles[0] ?? null;
  const deleting = useRef(false);

  const activeCount = users.filter((u) => u.is_active === 1).length;

  /** Asks, then deletes; one deletion at a time. A refusal is shown by App's message. */
  const askAndDelete = async (title: string, label: string, remove: () => Promise<boolean>) => {
    if (deleting.current) return;
    if (!(await confirm({ title, message: t.deleteMessage(label), confirmLabel: words.confirmDelete, tone: 'danger' }))) return;
    deleting.current = true;
    try {
      await remove();
    } finally {
      deleting.current = false;
    }
  };

  const toggleStatus = (u: ManagedUser) =>
    void onUpdateUser(u.id, { full_name: u.full_name, email: u.email, phone: u.phone, role_id: u.role_id, is_active: u.is_active !== 1 });

  return (
    <div className="space-y-5">
      <KpiStrip>
        <KpiCard label={t.totalUsers} value={String(users.length)} />
        <KpiCard label={t.activeAccounts} value={String(activeCount)} tone="good" />
        <KpiCard label={t.inactiveAccounts} value={String(users.length - activeCount)} tone="muted" />
        <KpiCard label={t.configuredRoles} value={String(roles.length)} />
      </KpiStrip>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Tabs<Section>
          label={t.sections}
          value={section}
          onChange={setSection}
          items={[
            { value: 'users', label: t.usersDirectory, icon: <Users className="w-3.5 h-3.5" aria-hidden="true" /> },
            { value: 'roles', label: t.rolesAndPermissions, icon: <Shield className="w-3.5 h-3.5" aria-hidden="true" /> },
          ]}
        />
        {section === 'users' ? (
          <button type="button" onClick={() => setUserForm({ user: null })} className={PRIMARY_BUTTON}>
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            {t.addUser}
          </button>
        ) : (
          <button type="button" onClick={() => setNewRoleOpen(true)} className={PRIMARY_BUTTON}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {t.newRole}
          </button>
        )}
      </div>

      {section === 'users' ? (
        <UsersTab
          currentUser={currentUser}
          users={users}
          roles={roles}
          pageSize={pageSize}
          onEdit={(user) => setUserForm({ user })}
          onToggleStatus={toggleStatus}
          onDelete={(u) => void askAndDelete(t.deleteUserTitle, u.full_name, () => onDeleteUser(u.id))}
        />
      ) : (
        <RolesTab
          roles={roles}
          selectedRole={selectedRole}
          onSelect={setSelectedRoleId}
          onSave={onUpdateRole}
          onDelete={(role) => void askAndDelete(t.deleteRoleTitle, isAr ? role.name_ar : role.name_en, () => onDeleteRole(role.id))}
        />
      )}

      {userForm && (
        <UserFormModal
          key={userForm.user?.id ?? 'new'}
          user={userForm.user}
          roles={roles}
          currentUser={currentUser}
          onCreate={onCreateUser}
          onUpdate={onUpdateUser}
          onClose={() => setUserForm(null)}
        />
      )}

      {newRoleOpen && (
        <NewRoleModal
          onCreate={onCreateRole}
          onCreated={(role) => {
            setNewRoleOpen(false);
            setSelectedRoleId(role.id);
          }}
          onClose={() => setNewRoleOpen(false)}
        />
      )}
    </div>
  );
}
