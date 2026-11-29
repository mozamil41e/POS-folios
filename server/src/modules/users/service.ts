import crypto from 'node:crypto';
import { AUDIT_ACTIONS } from '../../../../shared/constants.ts';
import { ALL_PERMISSION_KEYS } from '../../../../shared/permissions.ts';
import type { Raw } from '../../../../shared/schemas/common.ts';
import {
  parseNewRole,
  parseNewUser,
  parseRoleUpdate,
  parseUserUpdate,
  type UserInput,
} from '../../../../shared/schemas/users.ts';
import type { AuthUser, RoleRecord } from '../../../../shared/types.ts';
import { kysely, type Executor } from '../../db/kysely.ts';
import { isRowReferenced } from '../../db/errors.ts';
import { withTransaction } from '../../db/transaction.ts';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../shared/errors.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import { changesBetween, recordAudit, userHasRecords, type Actor } from '../audit/service.ts';
import {
  accountInputOrThrow,
  clearLoginFailures,
  hashPassword,
  resolveAuthUserById,
  revokeAllSessionsForUser,
} from '../auth/service.ts';
import * as repo from './repository.ts';

/**
 * User accounts and roles (R2.4b). Same rules, messages and status codes as
 * the legacy routes; errors gain stable codes. Passwords are hashed before
 * withTransaction(); the checks that another request could invalidate during
 * the hashing (duplicate email, last administrator) run again inside it.
 */

const userNotFound = () => new NotFoundError('USER_NOT_FOUND', 'User not found.');
const roleNotFound = () => new NotFoundError('ROLE_NOT_FOUND', 'Role not found.');
const timestamp = () => new Date().toISOString();

async function roleOrThrow(q: Executor, roleId: number): Promise<RoleRecord> {
  const role = await repo.roles.findById(q, roleId);
  if (!role) throw new ValidationError('role_id', 'NOT_FOUND', 'Selected role does not exist.');
  return role;
}

// ---------------------------------------------------------------- lists

export const lists = {
  users: () => repo.users.list(kysely),
  roles: () => repo.roles.list(kysely),
  role: (id: number) => repo.roles.findById(kysely, id),
  roleBySlug: (slug: string) => repo.roles.findBySlug(kysely, slug),
  /** One account as the users screen shows it (v1, R2.5c); the list is small. */
  user: async (id: number) => (await repo.users.list(kysely)).find((u) => u.id === id),
};

// ---------------------------------------------------------------- users

export async function createUser(raw: Raw, actor: Actor): Promise<number> {
  const input = accountInputOrThrow(parseNewUser(raw));
  const role = await roleOrThrow(kysely, input.role_id);
  const emailExists = () =>
    new ConflictError('EMAIL_EXISTS', 'An account with this email already exists.', { field: 'email' });
  if (await repo.users.emailTaken(kysely, input.email)) throw emailExists();

  const passwordHash = await hashPassword(input.password);
  return withTransaction(async (trx) => {
    await repo.users.lockAll(trx);
    // Re-checked after the hashing: another request may have used the email meanwhile.
    if (await repo.users.emailTaken(trx, input.email)) throw emailExists();
    const userId = await repo.users.insert(trx, {
      full_name: input.full_name,
      email: input.email,
      phone: input.phone,
      password_hash: passwordHash,
      role: role.slug,
      role_id: role.id,
      is_active: input.is_active,
      created_at: timestamp(),
    });
    // Failures recorded before the account existed must not carry over.
    await clearLoginFailures([input.email], trx);
    await recordAudit(trx, actor, {
      action: AUDIT_ACTIONS.USER_CREATE,
      entityId: userId,
      entityRef: input.full_name,
      details: { full_name: input.full_name, email: input.email, phone: input.phone, role: role.slug, is_active: input.is_active },
    });
    return userId;
  });
}

type ExistingUser = NonNullable<Awaited<ReturnType<typeof repo.users.findById>>>;

/**
 * The checks of an account change, in the legacy order. Run once before the
 * password is hashed and again inside the transaction.
 */
async function assertUserChangeAllowed(
  q: Executor,
  existing: ExistingUser,
  input: UserInput,
  target: RoleRecord,
  actor: AuthUser
): Promise<void> {
  if (await repo.users.emailTaken(q, input.email, existing.id)) {
    throw new ConflictError('EMAIL_EXISTS', 'Another account already uses this email.', { field: 'email' });
  }
  if (existing.id === actor.id && input.is_active === 0) {
    throw new AppError(400, 'CANNOT_DEACTIVATE_SELF', 'You cannot deactivate your own active account.');
  }

  // Never leave the system without an active account that can manage users.
  const currentRole = existing.role_id ? await repo.roles.findById(q, existing.role_id) : undefined;
  const wasManager = Boolean(currentRole?.permissions.includes('users.manage')) || existing.role === 'admin';
  const staysManager = target.permissions.includes('users.manage') && input.is_active === 1;
  if (wasManager && !staysManager && !(await repo.users.otherActiveManagerExists(q, existing.id))) {
    throw new AppError(400, 'LAST_ADMIN', 'Cannot demote or deactivate the last active user administrator.');
  }
}

/** Returns the actor's refreshed profile when they edited their own account. */
export async function updateUser(id: number, raw: Raw, actor: Actor): Promise<AuthUser | null | undefined> {
  const existing = await repo.users.findById(kysely, id);
  if (!existing) throw userNotFound();
  const input = accountInputOrThrow(parseUserUpdate(raw, existing));
  const target = await roleOrThrow(kysely, input.role_id);
  await assertUserChangeAllowed(kysely, existing, input, target, actor.user);

  // Hashed before any write, so a failure cannot leave a half-updated user.
  const passwordHash = input.password ? await hashPassword(input.password) : null;

  await withTransaction(async (trx) => {
    // The hashing let other requests run: check again against the current data
    // (two administrators demoting each other at the same moment), with every
    // account locked so the answer holds until commit (R3.3).
    await repo.users.lockAll(trx);
    const current = await repo.users.findById(trx, id);
    if (!current) throw userNotFound();
    const role = await roleOrThrow(trx, input.role_id);
    await assertUserChangeAllowed(trx, current, input, role, actor.user);

    const values = {
      full_name: input.full_name,
      email: input.email,
      phone: input.phone,
      role: role.slug,
      role_id: role.id,
      is_active: input.is_active,
    };
    await repo.users.update(trx, id, values);
    const changes = changesBetween(current, values, ['full_name', 'email', 'phone', 'role', 'is_active']);
    if (Object.keys(changes).length > 0 || passwordHash) {
      await recordAudit(trx, actor, {
        action: AUDIT_ACTIONS.USER_UPDATE,
        entityId: id,
        entityRef: input.full_name,
        // That the password changed, never the password or its hash.
        details: { changes, ...(passwordHash ? { password_changed: true } : {}) },
      });
    }
    if (passwordHash) {
      await repo.users.setPassword(trx, id, passwordHash);
      // An administrator setting a new password also lifts a lockout (R1.9).
      await clearLoginFailures([current.email, input.email], trx);
    }
    if (input.is_active === 0 || passwordHash) {
      await revokeAllSessionsForUser(id, trx);
    }
  });

  return id === actor.user.id ? resolveAuthUserById(actor.user.id) : undefined;
}

const userHasRecordsError = () =>
  new ConflictError(
    'USER_HAS_RECORDS',
    'This user has documents or changes on record; deactivate the account instead of deleting it.'
  );

/**
 * Hard delete only for an account that never did anything on record (owner's
 * option 1a, R3.4; was always allowed, 2026-11-25). Anyone who created,
 * voided or changed something is deactivated instead, so the documents keep
 * saying who did it. Its sessions go with it.
 */
export async function deleteUser(id: number, actor: Actor): Promise<void> {
  if (id === actor.user.id) throw new AppError(400, 'CANNOT_DELETE_SELF', 'You cannot delete your own account.');
  try {
    await withTransaction(async (trx) => {
      await repo.users.lockAll(trx);
      const user = await repo.users.findById(trx, id);
      if (!user) throw userNotFound();
      if (await userHasRecords(trx, id)) throw userHasRecordsError();
      await revokeAllSessionsForUser(id, trx);
      await repo.users.delete(trx, id);
      await recordAudit(trx, actor, {
        action: AUDIT_ACTIONS.USER_DELETE,
        entityId: id,
        entityRef: user.full_name,
        details: { full_name: user.full_name, email: user.email, role: user.role },
      });
    });
  } catch (err) {
    // A document saved by this user a moment ago: the foreign keys refuse the delete.
    if (isRowReferenced(err)) throw userHasRecordsError();
    throw err;
  }
}

// ---------------------------------------------------------------- roles

/** Slug from the English name plus 4 random hex characters, as before. */
function roleSlug(nameEn: string): string {
  const base =
    nameEn
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'custom_role';
  return `${base}_${crypto.randomBytes(2).toString('hex')}`;
}

export async function createRole(raw: Raw, actor: Actor): Promise<number> {
  const input = valueOrThrow(parseNewRole(raw));
  return withTransaction(async (trx) => {
    const permissions = input.permissions ?? [];
    const id = await repo.roles.insert(trx, {
      slug: roleSlug(input.name_en),
      name_ar: input.name_ar,
      name_en: input.name_en,
      description_ar: input.description_ar,
      description_en: input.description_en,
      permissions,
      created_at: timestamp(),
    });
    await recordAudit(trx, actor, {
      action: AUDIT_ACTIONS.ROLE_CREATE,
      entityId: id,
      entityRef: input.name_ar,
      details: { name_ar: input.name_ar, name_en: input.name_en, permissions },
    });
    return id;
  });
}

export async function updateRole(id: number, raw: Raw, actor: Actor): Promise<void> {
  const role = await repo.roles.findById(kysely, id);
  if (!role) throw roleNotFound();
  const input = valueOrThrow(parseRoleUpdate(raw, role));
  // The administrator role always keeps every permission.
  const permissions = role.slug === 'admin' ? [...ALL_PERMISSION_KEYS] : (input.permissions ?? role.permissions);
  const values = {
    name_ar: input.name_ar,
    name_en: input.name_en,
    description_ar: input.description_ar,
    description_en: input.description_en,
    permissions,
  };
  await withTransaction(async (trx) => {
    await repo.roles.update(trx, id, values);
    const changes = changesBetween(role, values, ['name_ar', 'name_en', 'description_ar', 'description_en']);
    const added = permissions.filter((p) => !role.permissions.includes(p));
    const removed = role.permissions.filter((p) => !permissions.includes(p));
    if (Object.keys(changes).length > 0 || added.length > 0 || removed.length > 0) {
      await recordAudit(trx, actor, {
        action: AUDIT_ACTIONS.ROLE_UPDATE,
        entityId: id,
        entityRef: input.name_ar,
        details: { changes, permissions_added: added, permissions_removed: removed },
      });
    }
  });
}

export async function deleteRole(id: number, actor: Actor): Promise<void> {
  await withTransaction(async (trx) => {
    // No account can move to this role while its users are counted (R3.3).
    await repo.users.lockAll(trx);
    const role = await repo.roles.findById(trx, id);
    if (!role) throw roleNotFound();
    if (role.is_system === 1 || role.slug === 'admin') {
      throw new AppError(400, 'SYSTEM_ROLE', 'System administrator role cannot be deleted.');
    }
    if ((role.users_count ?? 0) > 0) {
      throw new AppError(400, 'ROLE_IN_USE', 'Reassign users from this role before deleting it.', {
        count: role.users_count,
      });
    }
    await repo.roles.delete(trx, id);
    await recordAudit(trx, actor, {
      action: AUDIT_ACTIONS.ROLE_DELETE,
      entityId: id,
      entityRef: role.name_ar,
      details: { name_ar: role.name_ar, name_en: role.name_en, permissions: role.permissions },
    });
  });
}
