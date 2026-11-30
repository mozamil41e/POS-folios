import type { AuthUser, BootstrapPayload, RoleRecord } from '../../../shared/types';
import { jsonRequest } from '../../api/client';
import type { WorkspaceApi } from '../../app/workspace';
import { translations } from '../../i18n';
import type { RolePayload, UserPayload, UserUpdate } from './types';

type AccountsAnswer = { users?: BootstrapPayload['users']; roles?: BootstrapPayload['roles']; currentUser?: AuthUser };

/**
 * The users & permissions saves (R4.6e, moved from App.tsx unchanged). A
 * change to the signed-in user's own account or role comes back as
 * `currentUser`, and the app takes it at once (`onSelfChanged`).
 */
export function usersActions(api: WorkspaceApi, onSelfChanged: (user: AuthUser) => void) {
  const t = translations[api.lang];
  const afterChange = (body: AccountsAnswer) => {
    api.merge({ users: body.users, roles: body.roles });
    if (body.currentUser) onSelfChanged(body.currentUser);
  };

  return {
    createUser: async (payload: UserPayload): Promise<boolean> => {
      const body = await api.call<AccountsAnswer>('/api/users', jsonRequest('POST', payload), 'Failed to create user');
      if (!body) return false;
      api.merge({ users: body.users, roles: body.roles });
      api.notify(t.userCreated);
      return true;
    },

    updateUser: async (id: number, payload: UserUpdate): Promise<boolean> => {
      const body = await api.call<AccountsAnswer>(`/api/users/${id}`, jsonRequest('PUT', payload), 'Failed to update user');
      if (!body) return false;
      afterChange(body);
      api.notify(t.userUpdated);
      return true;
    },

    deleteUser: async (id: number): Promise<boolean> => {
      const body = await api.call<AccountsAnswer>(`/api/users/${id}`, { method: 'DELETE' }, 'Failed to delete user');
      if (!body) return false;
      api.merge({ users: body.users, roles: body.roles });
      api.notify(t.userDeleted);
      return true;
    },

    createRole: async (payload: RolePayload): Promise<RoleRecord | null> => {
      const body = await api.call<AccountsAnswer & { role?: RoleRecord }>('/api/roles', jsonRequest('POST', payload), 'Failed to create role');
      if (!body) return null;
      api.merge({ roles: body.roles });
      api.notify(t.roleCreated);
      return body.role ?? null;
    },

    updateRole: async (id: number, payload: RolePayload): Promise<boolean> => {
      const body = await api.call<AccountsAnswer>(`/api/roles/${id}`, jsonRequest('PUT', payload), 'Failed to update role');
      if (!body) return false;
      afterChange(body);
      api.notify(t.rolePermissionsSaved);
      return true;
    },

    deleteRole: async (id: number): Promise<boolean> => {
      const body = await api.call<AccountsAnswer>(`/api/roles/${id}`, { method: 'DELETE' }, 'Failed to delete role');
      if (!body) return false;
      api.merge({ roles: body.roles });
      api.notify(t.roleDeleted);
      return true;
    },
  };
}
