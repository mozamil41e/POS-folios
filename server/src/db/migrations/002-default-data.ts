import { sql, type Kysely } from 'kysely';

/**
 * The rows every installation starts with (R3.2), as src/server/db.ts creates
 * them today: the four default roles and one neutral settings row. Production
 * has no other data until first-run setup (R1.7).
 *
 * The values are written out here, not imported, so this migration means the
 * same thing in every later version. The administrator role keeps every
 * permission whatever its stored list says: the code grants it (auth
 * repository), and from R3.3 the start-up refreshes its list as db.ts does.
 */

interface DefaultRole {
  slug: string;
  name_ar: string;
  name_en: string;
  description_ar: string;
  description_en: string;
  permissions: string[];
  is_system: 0 | 1;
}

export const DEFAULT_ROLES: readonly DefaultRole[] = [
  {
    slug: 'admin',
    name_ar: 'مدير النظام',
    name_en: 'System Admin',
    description_ar: 'صلاحيات كاملة لإدارة جميع أقسام النظام والمستخدمين والأدوار',
    description_en: 'Full administrative access across all modules, users, and roles',
    permissions: [
      'pos.access',
      'pos.discount',
      'pos.hold',
      'sales.view',
      'sales.return',
      'customers.manage',
      'inventory.view',
      'inventory.manage',
      'inventory.adjust',
      'purchases.view',
      'purchases.manage',
      'reports.view',
      'vouchers.manage',
      'settings.manage',
      'users.manage',
    ],
    is_system: 1,
  },
  {
    slug: 'manager',
    name_ar: 'مشرف / مدير فرع',
    name_en: 'Branch Manager',
    description_ar: 'إدارة المبيعات والمخزون والمشتريات والتقارير والسندات دون تعديل المستخدمين',
    description_en: 'Manage POS, sales, inventory, purchases, reports, and vouchers',
    permissions: [
      'pos.access',
      'pos.discount',
      'pos.hold',
      'sales.view',
      'sales.return',
      'customers.manage',
      'inventory.view',
      'inventory.manage',
      'inventory.adjust',
      'purchases.view',
      'purchases.manage',
      'reports.view',
      'vouchers.manage',
    ],
    is_system: 0,
  },
  {
    slug: 'accountant',
    name_ar: 'محاسب',
    name_en: 'Accountant',
    description_ar: 'الوصول للتقارير المالية، مراجعة المبيعات والمشتريات، وإدارة السندات',
    description_en: 'Access financial reports, audit sales/purchases, and manage vouchers',
    permissions: [
      'sales.view',
      'customers.manage',
      'inventory.view',
      'purchases.view',
      'purchases.manage',
      'reports.view',
      'vouchers.manage',
    ],
    is_system: 0,
  },
  {
    slug: 'cashier',
    name_ar: 'كاشير',
    name_en: 'Cashier',
    description_ar: 'تنفيذ عمليات البيع في نقطة البيع، تعليق الفواتير، والاطلاع على العملاء والمخزون',
    description_en: 'Operate POS checkout, hold carts, and view sales & stock balances',
    permissions: ['pos.access', 'pos.hold', 'sales.view', 'customers.manage', 'inventory.view'],
    is_system: 0,
  },
];

export const DEFAULT_SETTINGS = {
  id: 1,
  name_ar: 'اسم المطعم',
  name_en: 'Restaurant name',
  vat_number: '',
  cr_number: '',
  street_ar: '',
  building_no: '',
  city_ar: '',
  postal_code: '',
  country_code: 'SA',
  public_base_url: '',
  thermal_width_mm: 80,
  auto_print_receipt: 0,
  font_size: 'medium',
  table_page_size: 10,
} as const;

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const role of DEFAULT_ROLES) {
    await sql`
      INSERT INTO roles (slug, name_ar, name_en, description_ar, description_en, permissions_json, is_system, created_at)
      VALUES (${role.slug}, ${role.name_ar}, ${role.name_en}, ${role.description_ar}, ${role.description_en},
              ${JSON.stringify(role.permissions)}, ${role.is_system}, UTC_TIMESTAMP(3))
    `.execute(db);
  }
  const s = DEFAULT_SETTINGS;
  await sql`
    INSERT INTO organization_settings (
      id, name_ar, name_en, vat_number, cr_number, street_ar, building_no, city_ar, postal_code,
      country_code, public_base_url, thermal_width_mm, auto_print_receipt, font_size, table_page_size
    ) VALUES (
      ${s.id}, ${s.name_ar}, ${s.name_en}, ${s.vat_number}, ${s.cr_number}, ${s.street_ar}, ${s.building_no},
      ${s.city_ar}, ${s.postal_code}, ${s.country_code}, ${s.public_base_url}, ${s.thermal_width_mm},
      ${s.auto_print_receipt}, ${s.font_size}, ${s.table_page_size}
    )
  `.execute(db);
}

/** For development and tests: refused by the foreign keys once users use these roles. */
export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DELETE FROM organization_settings WHERE id = 1`.execute(db);
  for (const role of [...DEFAULT_ROLES].reverse()) {
    await sql`DELETE FROM roles WHERE slug = ${role.slug}`.execute(db);
  }
}
