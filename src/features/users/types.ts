import type { PermissionKey } from '../../../shared/types';

/** What the user form sends (App's onCreateUser / onUpdateUser, unchanged by R4.6a). */
export interface UserPayload {
  full_name: string;
  email: string;
  phone: string;
  password: string;
  role_id: number;
  is_active: boolean;
}

/** An update leaves the password out to keep the current one. */
export type UserUpdate = Omit<UserPayload, 'password'> & { password?: string };

/** A role's editable part (App's onCreateRole / onUpdateRole). */
export interface RolePayload {
  name_ar: string;
  name_en: string;
  description_ar: string;
  description_en: string;
  permissions: PermissionKey[];
}
