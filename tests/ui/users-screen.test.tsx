// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UsersPermissionsView } from '../../src/features/users/UsersPermissionsView.tsx';
import { ConfirmProvider } from '../../src/ui/ConfirmDialog.tsx';
import { ALL_PERMISSION_KEYS } from '../../shared/permissions.ts';
import type { Language, ManagedUser, RoleRecord } from '../../shared/types.ts';
import { CASHIER_PERMISSIONS, admin, resolves } from './fixtures.ts';

// R4.6a: what the users & permissions screen does, written before it was split
// into src/features/users and kept green after.

const ADMIN_ROLE: RoleRecord = {
  id: 1,
  slug: 'admin',
  name_ar: 'مدير النظام',
  name_en: 'Administrator',
  description_ar: 'كل الصلاحيات',
  description_en: 'Everything',
  permissions: [...ALL_PERMISSION_KEYS],
  is_system: 1,
  users_count: 1,
  created_at: '2026-11-01T08:00:00.000Z',
};
const CASHIER_ROLE: RoleRecord = {
  id: 2,
  slug: 'cashier',
  name_ar: 'كاشير',
  name_en: 'Cashier',
  description_ar: 'البيع فقط',
  description_en: 'Sales only',
  permissions: CASHIER_PERMISSIONS,
  is_system: 1,
  users_count: 2,
  created_at: '2026-11-01T08:00:00.000Z',
};
const EMPTY_ROLE: RoleRecord = {
  id: 5,
  slug: 'custom-5',
  name_ar: 'أمين مستودع',
  name_en: 'Storekeeper',
  description_ar: '',
  description_en: '',
  permissions: ['inventory.view'],
  is_system: 0,
  users_count: 0,
  created_at: '2026-11-02T08:00:00.000Z',
};
const ROLES = [ADMIN_ROLE, CASHIER_ROLE, EMPTY_ROLE];
const CREATED: RoleRecord = { ...EMPTY_ROLE, id: 9, slug: 'custom-9', name_ar: 'مشرف', name_en: 'Supervisor' };

const user = (id: number, full_name: string, extra: Partial<ManagedUser> = {}): ManagedUser => ({
  id,
  full_name,
  email: `u${id}@example.test`,
  phone: '',
  role: 'cashier',
  role_id: CASHIER_ROLE.id,
  role_name_ar: CASHIER_ROLE.name_ar,
  role_name_en: CASHIER_ROLE.name_en,
  permissions_count: CASHIER_PERMISSIONS.length,
  is_active: 1,
  last_login_at: null,
  created_at: '2026-11-01T08:00:00.000Z',
  ...extra,
});
const ME = user(1, admin().full_name, {
  role: 'admin',
  role_id: ADMIN_ROLE.id,
  role_name_ar: ADMIN_ROLE.name_ar,
  role_name_en: ADMIN_ROLE.name_en,
  permissions_count: ALL_PERMISSION_KEYS.length,
});
const SARA = user(2, 'سارة أحمد', { phone: '0500000001' });
const OMAR = user(3, 'عمر خالد', { is_active: 0 });
const USERS = [ME, SARA, OMAR];

function renderScreen(options: { lang?: Language; users?: ManagedUser[]; roles?: RoleRecord[]; pageSize?: number; ok?: boolean } = {}) {
  const ok = options.ok ?? true;
  const roles = options.roles ?? ROLES;
  // As in App: the lists are replaced before the save resolves.
  let rerenderRoles = (_next: RoleRecord[]) => {};
  const handlers = {
    onCreateUser: resolves(ok),
    onUpdateUser: resolves(ok),
    onDeleteUser: resolves(ok),
    onCreateRole: vi.fn<(...args: unknown[]) => Promise<RoleRecord | null>>(async () => {
      if (!ok) return null;
      rerenderRoles([...roles, CREATED]);
      return CREATED;
    }),
    onUpdateRole: resolves(ok),
    onDeleteRole: resolves(ok),
  };
  const props = (roles: RoleRecord[]) => ({
    lang: options.lang ?? ('ar' as const),
    currentUser: admin(),
    users: options.users ?? USERS,
    roles,
    pageSize: options.pageSize ?? 10,
    ...handlers,
  });
  const view = render(
    <ConfirmProvider lang={options.lang ?? 'ar'}>
      <UsersPermissionsView {...props(roles)} />
    </ConfirmProvider>
  );
  rerenderRoles = (next) =>
    view.rerender(
      <ConfirmProvider lang={options.lang ?? 'ar'}>
        <UsersPermissionsView {...props(next)} />
      </ConfirmProvider>
    );
  return handlers;
}

const tab = (name: string) => screen.getByText(name).closest('button')!;
const row = (name: string) => screen.getByText(name).closest('tr')!;
// The control next to its label (the screen before R4.6a did not link them all).
const field = (label: string) => screen.getByText(label, { selector: 'label' }).parentElement!.querySelector('input, select') as HTMLInputElement;

describe('the users list', () => {
  it('counts the accounts and the roles', () => {
    renderScreen();
    const figure = (label: string) => screen.getByText(label).parentElement!.textContent;
    expect(figure('إجمالي المستخدمين')).toContain('3');
    expect(figure('حسابات نشطة')).toContain('2');
    expect(figure('حسابات معطلة')).toContain('1');
    expect(figure('الأدوار الوظيفية')).toContain('3');
  });

  it('marks the signed-in user, who cannot deactivate or delete themselves', () => {
    renderScreen();
    const mine = row(ME.full_name);
    expect(mine.textContent).toContain('(أنت)');
    expect(within(mine).queryByTitle('تعطيل الحساب')).toBeNull();
    expect(within(mine).queryByTitle('حذف المستخدم')).toBeNull();
    expect(within(row(SARA.full_name)).getByTitle('تعطيل الحساب')).toBeTruthy();
    expect(within(row(OMAR.full_name)).getByTitle('تفعيل الحساب')).toBeTruthy();
    expect(row(OMAR.full_name).textContent).toContain('معطل');
    expect(row(SARA.full_name).textContent).toContain('لم يسجل بعد');
  });

  it('searches by name, email or phone, and filters by role and status', () => {
    renderScreen();
    const search = screen.getByPlaceholderText('بحث بالاسم، البريد، الجوال أو الدور...');
    fireEvent.change(search, { target: { value: '0500000001' } });
    expect(screen.queryByText(OMAR.full_name)).toBeNull();
    expect(screen.getByText(SARA.full_name)).toBeTruthy();

    fireEvent.change(search, { target: { value: 'لا أحد' } });
    expect(screen.getByText('لا يوجد مستخدمون مطابقون للبحث.')).toBeTruthy();
    fireEvent.change(search, { target: { value: '' } });

    const [roleSelect, statusSelect] = screen.getAllByRole('combobox');
    fireEvent.change(roleSelect, { target: { value: String(ADMIN_ROLE.id) } });
    expect(screen.queryByText(SARA.full_name)).toBeNull();
    expect(screen.getByText(ME.full_name)).toBeTruthy();
    fireEvent.change(roleSelect, { target: { value: 'all' } });

    fireEvent.change(statusSelect, { target: { value: 'inactive' } });
    expect(screen.getByText(OMAR.full_name)).toBeTruthy();
    expect(screen.queryByText(SARA.full_name)).toBeNull();
  });

  it('pages the list and goes back to the first page when the search changes', () => {
    renderScreen({ pageSize: 2 });
    expect(screen.queryByText(OMAR.full_name)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    expect(screen.getByText(OMAR.full_name)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('بحث بالاسم، البريد، الجوال أو الدور...'), { target: { value: 'example' } });
    expect(screen.getByText(ME.full_name)).toBeTruthy();
    expect(screen.queryByText(OMAR.full_name)).toBeNull();
  });

  it('deactivates and activates an account in one tap', async () => {
    const { onUpdateUser } = renderScreen();
    fireEvent.click(within(row(SARA.full_name)).getByTitle('تعطيل الحساب'));
    await waitFor(() =>
      expect(onUpdateUser).toHaveBeenCalledWith(SARA.id, {
        full_name: SARA.full_name,
        email: SARA.email,
        phone: SARA.phone,
        role_id: CASHIER_ROLE.id,
        is_active: false,
      })
    );
    fireEvent.click(within(row(OMAR.full_name)).getByTitle('تفعيل الحساب'));
    await waitFor(() => expect(onUpdateUser).toHaveBeenLastCalledWith(OMAR.id, expect.objectContaining({ is_active: true })));
  });

  it('deletes an account only after the question is answered', async () => {
    const { onDeleteUser } = renderScreen();
    fireEvent.click(within(row(SARA.full_name)).getByTitle('حذف المستخدم'));
    const dialog = screen.getByRole('dialog', { name: 'تأكيد حذف المستخدم' });
    expect(dialog.textContent).toContain(`هل أنت متأكد من حذف "${SARA.full_name}"؟`);
    fireEvent.click(within(dialog).getByRole('button', { name: 'إلغاء' }));
    expect(onDeleteUser).not.toHaveBeenCalled();

    fireEvent.click(within(row(SARA.full_name)).getByTitle('حذف المستخدم'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'حذف' }));
    await waitFor(() => expect(onDeleteUser).toHaveBeenCalledWith(SARA.id));
  });
});

describe('the user form', () => {
  it('creates a cashier by default and closes after saving', async () => {
    const { onCreateUser } = renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'إضافة مستخدم' }));
    const dialog = screen.getByRole('dialog', { name: 'إضافة مستخدم جديد' });
    fireEvent.change(field('الاسم الكامل'), { target: { value: 'ليلى' } });
    fireEvent.change(field('البريد الإلكتروني'), { target: { value: 'laila@example.test' } });
    fireEvent.change(field('رقم الجوال'), { target: { value: '0555555555' } });
    fireEvent.change(field('كلمة المرور'), { target: { value: 'secret-pass-1' } });
    expect(dialog.textContent).toContain('ملخص الصلاحيات:');
    expect(dialog.textContent).toContain('البيع فقط');
    fireEvent.click(within(dialog).getByRole('button', { name: 'إنشاء المستخدم' }));
    await waitFor(() =>
      expect(onCreateUser).toHaveBeenCalledWith({
        full_name: 'ليلى',
        email: 'laila@example.test',
        phone: '0555555555',
        password: 'secret-pass-1',
        role_id: CASHIER_ROLE.id,
        is_active: true,
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('stays open with what was typed when the save fails', async () => {
    const { onCreateUser } = renderScreen({ ok: false });
    fireEvent.click(screen.getByRole('button', { name: 'إضافة مستخدم' }));
    fireEvent.change(field('الاسم الكامل'), { target: { value: 'ليلى' } });
    fireEvent.change(field('البريد الإلكتروني'), { target: { value: 'laila@example.test' } });
    fireEvent.change(field('كلمة المرور'), { target: { value: 'secret-pass-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'إنشاء المستخدم' }));
    await waitFor(() => expect(onCreateUser).toHaveBeenCalled());
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(field('الاسم الكامل').value).toBe('ليلى');
  });

  // The owner's formats (2026-12-06; the server refuses the same).
  it('keeps the phone to its digits, and sends nothing with a wrong email or phone', async () => {
    const { onCreateUser } = renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'إضافة مستخدم' }));
    fireEvent.change(field('الاسم الكامل'), { target: { value: 'ليلى' } });
    fireEvent.change(field('البريد الإلكتروني'), { target: { value: 'laila@example' } });
    fireEvent.change(field('رقم الجوال'), { target: { value: '+966 ٥٠٠' } });
    fireEvent.change(field('كلمة المرور'), { target: { value: 'secret-pass-1' } });
    expect(field('رقم الجوال').value).toBe('966500');
    fireEvent.click(screen.getByRole('button', { name: 'إنشاء المستخدم' }));
    expect(screen.getByRole('dialog').textContent).toContain('صيغة البريد غير صحيحة، مثل name@example.com');
    expect(screen.getByRole('dialog').textContent).toContain('أرقام فقط، من 9 إلى 10 خانات');
    expect(onCreateUser).not.toHaveBeenCalled();

    fireEvent.change(field('البريد الإلكتروني'), { target: { value: 'laila@example.sa' } });
    fireEvent.change(field('رقم الجوال'), { target: { value: '٠٥٠١٢٣٤٥٦٧' } });
    fireEvent.click(screen.getByRole('button', { name: 'إنشاء المستخدم' }));
    await waitFor(() => expect(onCreateUser).toHaveBeenCalledWith(expect.objectContaining({ email: 'laila@example.sa', phone: '0501234567' })));
  });

  it('edits an account and keeps the password when the field is left empty', async () => {
    const { onUpdateUser } = renderScreen();
    fireEvent.click(within(row(SARA.full_name)).getByRole('button', { name: 'تعديل' }));
    const dialog = screen.getByRole('dialog', { name: 'تعديل بيانات المستخدم وصلاحيته' });
    expect(field('الاسم الكامل').value).toBe(SARA.full_name);
    expect((field('كلمة مرور جديدة (اتركها فارغة للإبقاء على الحالية)')).required).toBe(false);
    fireEvent.change(field('الاسم الكامل'), { target: { value: 'سارة محمد' } });
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: String(EMPTY_ROLE.id) } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'حفظ التعديلات' }));
    await waitFor(() =>
      expect(onUpdateUser).toHaveBeenCalledWith(SARA.id, {
        full_name: 'سارة محمد',
        email: SARA.email,
        phone: SARA.phone,
        password: undefined,
        role_id: EMPTY_ROLE.id,
        is_active: true,
      })
    );
  });

  it('does not let the signed-in user deactivate their own account', () => {
    renderScreen();
    fireEvent.click(within(row(ME.full_name)).getByRole('button', { name: 'تعديل' }));
    expect((screen.getByRole('checkbox') as HTMLInputElement).disabled).toBe(true);
  });
});

describe('roles and permissions', () => {
  const openRoles = () => fireEvent.click(tab('الأدوار والصلاحيات'));
  const pick = (name: string) => fireEvent.click(screen.getByText(name).closest('button')!);
  const permission = (label: string) => screen.getByText(label).closest('label')!.querySelector('input')!;

  it('locks the administrator role', () => {
    renderScreen();
    openRoles();
    expect(screen.getByText('دور مدير النظام يمتلك جميع الصلاحيات تلقائياً بشكل محمي لمنع فقدان الوصول الإداري.')).toBeTruthy();
    expect(permission('منح خصومات على الفاتورة').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'تحديد الكل' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'حذف الدور' })).toBeNull();
  });

  it("saves a role's permissions", async () => {
    const { onUpdateRole } = renderScreen();
    openRoles();
    pick(CASHIER_ROLE.name_ar);
    expect(screen.getByRole('heading', { name: new RegExp(CASHIER_ROLE.name_ar) }).textContent).toContain(`(${CASHIER_PERMISSIONS.length} / ${ALL_PERMISSION_KEYS.length} صلاحية)`);
    fireEvent.click(permission('منح خصومات على الفاتورة'));
    fireEvent.click(screen.getByRole('button', { name: 'حفظ صلاحيات الدور' }));
    await waitFor(() =>
      expect(onUpdateRole).toHaveBeenCalledWith(CASHIER_ROLE.id, {
        name_ar: CASHIER_ROLE.name_ar,
        name_en: CASHIER_ROLE.name_en,
        description_ar: CASHIER_ROLE.description_ar,
        description_en: CASHIER_ROLE.description_en,
        permissions: [...CASHIER_PERMISSIONS, 'pos.discount'],
      })
    );
  });

  it('selects or clears a whole group, and every permission at once', async () => {
    const { onUpdateRole } = renderScreen();
    openRoles();
    pick(EMPTY_ROLE.name_ar);
    fireEvent.click(screen.getByRole('button', { name: 'إلغاء الكل' }));
    const settingsGroup = screen.getByText('الإعدادات والصلاحيات والربط').parentElement!;
    fireEvent.click(within(settingsGroup).getByRole('button', { name: /تحديد/ }));
    expect(within(settingsGroup).getByRole('button').textContent).toContain('إلغاء');
    fireEvent.click(screen.getByRole('button', { name: 'حفظ صلاحيات الدور' }));
    await waitFor(() => expect(onUpdateRole).toHaveBeenCalledTimes(1));
    const saved = onUpdateRole.mock.calls[0][1] as { permissions: string[] };
    expect(saved.permissions).toContain('users.manage');
    expect(saved.permissions).toContain('audit.view');
    expect(saved.permissions).not.toContain('inventory.view');

    fireEvent.click(screen.getByRole('button', { name: 'تحديد الكل' }));
    fireEvent.click(screen.getByRole('button', { name: 'حفظ صلاحيات الدور' }));
    await waitFor(() => expect(onUpdateRole).toHaveBeenCalledTimes(2));
    expect((onUpdateRole.mock.calls[1][1] as { permissions: string[] }).permissions).toHaveLength(ALL_PERMISSION_KEYS.length);
  });

  it('creates a role and opens it', async () => {
    const { onCreateRole } = renderScreen();
    openRoles();
    fireEvent.click(screen.getByRole('button', { name: 'إنشاء دور جديد' }));
    const dialog = screen.getByRole('dialog', { name: 'إنشاء دور وظيفي جديد بصلاحيات مخصصة' });
    fireEvent.change(within(dialog).getByPlaceholderText('مثال: أمين مستودع'), { target: { value: 'مشرف' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'حفظ وإنشاء الدور' }));
    await waitFor(() =>
      expect(onCreateRole).toHaveBeenCalledWith({
        name_ar: 'مشرف',
        // The English name is no copy of the Arabic one any more: the server
        // refuses Arabic letters there (owner, 2026-12-06) and fills it in itself.
        name_en: '',
        description_ar: '',
        description_en: '',
        permissions: ['pos.access', 'sales.view', 'inventory.view'],
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('heading', { name: /مشرف/ })).toBeTruthy();
  });

  it('deletes only a custom role nobody uses, after the question', async () => {
    const { onDeleteRole } = renderScreen();
    openRoles();
    pick(CASHIER_ROLE.name_ar);
    expect(screen.queryByRole('button', { name: 'حذف الدور' })).toBeNull(); // a system role
    pick(EMPTY_ROLE.name_ar);
    fireEvent.click(screen.getByRole('button', { name: 'حذف الدور' }));
    const dialog = screen.getByRole('dialog', { name: 'تأكيد حذف الدور' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'حذف' }));
    await waitFor(() => expect(onDeleteRole).toHaveBeenCalledWith(EMPTY_ROLE.id));
  });

  it('refuses to delete a custom role that still has users', () => {
    renderScreen({ roles: [ADMIN_ROLE, CASHIER_ROLE, { ...EMPTY_ROLE, users_count: 2 }] });
    openRoles();
    pick(EMPTY_ROLE.name_ar);
    const remove = screen.getByRole('button', { name: 'حذف الدور' }) as HTMLButtonElement;
    expect(remove.disabled).toBe(true);
    expect(remove.title).toBe('انقل المستخدمين من هذا الدور قبل حذفه');
  });
});

describe('in English', () => {
  it('shows the same screen in English', () => {
    renderScreen({ lang: 'en' });
    expect(screen.getByText('Total Users')).toBeTruthy();
    expect(row(SARA.full_name).textContent).toContain('Never');
    fireEvent.click(tab('Roles & Permissions'));
    expect(screen.getByText('Available Roles')).toBeTruthy();
  });
});
