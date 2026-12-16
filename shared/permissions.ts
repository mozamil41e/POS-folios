import type { AuthUser, PermissionKey } from './types';

export interface PermissionDefinition {
  key: PermissionKey;
  label_ar: string;
  label_en: string;
  desc_ar: string;
  desc_en: string;
}

export interface PermissionGroupDefinition {
  id: string;
  title_ar: string;
  title_en: string;
  permissions: PermissionDefinition[];
}

export const PERMISSION_GROUPS: PermissionGroupDefinition[] = [
  {
    id: 'pos',
    title_ar: 'نقطة البيع (الكاشير)',
    title_en: 'POS Terminal',
    permissions: [
      {
        key: 'pos.access',
        label_ar: 'الوصول لنقطة البيع وإصدار الفواتير',
        label_en: 'Access POS & Issue Sales',
        desc_ar: 'فتح شاشة الكاشير وإتمام عمليات البيع والطباعة',
        desc_en: 'Open cashier screen and complete sales checkout',
      },
      {
        key: 'pos.discount',
        label_ar: 'منح خصومات على الفاتورة',
        label_en: 'Apply Invoice Discounts',
        desc_ar: 'تعديل خانة الخصم في سلة نقطة البيع',
        desc_en: 'Apply manual discounts at POS checkout',
      },
      {
        key: 'pos.hold',
        label_ar: 'تعليق واسترجاع الطلبات',
        label_en: 'Hold & Resume Carts',
        desc_ar: 'حفظ الفواتير المعلقة مؤقتاً واسترجاعها لاحقاً',
        desc_en: 'Park active carts and resume held orders',
      },
      {
        // Owner, 2026-12-16: migration 017 gave it to every role that had pos.access.
        key: 'shifts.operate',
        label_ar: 'فتح الوردية وإغلاقها',
        label_en: 'Open & Close Shifts',
        desc_ar: 'فتح وردية الدرج بالفكّة، وإغلاقها بعدّ النقد قبل رؤية المتوقع، وطباعة تقريرها',
        desc_en: 'Open the drawer shift with its float, close it by counting the cash before seeing the expected amount, and print its report',
      },
    ],
  },
  {
    // Owner, 2026-12-16 (the restaurant manager's request): migration 017 gave it to the branch manager role.
    id: 'shifts',
    title_ar: 'الورديات',
    title_en: 'Shifts',
    permissions: [
      {
        key: 'shifts.manage',
        label_ar: 'مراجعة الورديات والسحب والإيداع',
        label_en: 'Review Shifts, Withdrawals & Deposits',
        desc_ar: 'شاشة الورديات: المتوقع والمعدود والفرق لكل وردية، وتسجيل السحب من الدرج والإيداع فيه، وملاحظة المدير',
        desc_en: 'The shifts screen: expected, counted and difference of each shift, cash taken out of or put into the drawer, and the manager note',
      },
    ],
  },
  {
    id: 'sales',
    title_ar: 'المبيعات والعملاء',
    title_en: 'Sales & Customers',
    permissions: [
      {
        key: 'sales.view',
        label_ar: 'عرض سجل المبيعات والفواتير',
        label_en: 'View Sales & Invoices',
        desc_ar: 'تصفح الفواتير المصدرة، الأرباح، وإعادة طباعة الإيصالات',
        desc_en: 'Browse issued invoices, profit analytics, and reprints',
      },
      {
        key: 'sales.return',
        label_ar: 'إصدار المرتجعات والإشعارات الدائنة',
        label_en: 'Issue Returns & Credit Notes',
        desc_ar: 'إرجاع فواتير المبيعات وإعادة الكميات للمخزون',
        desc_en: 'Issue credit notes (381) and restock returned items',
      },
      {
        key: 'customers.manage',
        label_ar: 'إدارة دليل العملاء',
        label_en: 'Manage Customers',
        desc_ar: 'إضافة وتعديل بيانات العملاء والمنشآت الضريبية',
        desc_en: 'Create and update B2C and B2B customer profiles',
      },
    ],
  },
  {
    id: 'inventory',
    title_ar: 'المخزون والأصناف',
    title_en: 'Inventory & Stock',
    permissions: [
      {
        key: 'inventory.view',
        label_ar: 'عرض المخزون وسجل الحركات',
        label_en: 'View Inventory & Movements',
        desc_ar: 'مراقبة الأرصدة المتوفرة، النواقص، وحركات الصنف',
        desc_en: 'Monitor stock quantities, alerts, and movement ledger',
      },
      {
        key: 'inventory.manage',
        label_ar: 'إضافة وتعديل الأصناف والأسعار',
        label_en: 'Create & Edit Products',
        desc_ar: 'إنشاء أصناف جديدة وتعديل الأسعار والتكلفة والباركود',
        desc_en: 'Add new SKUs and edit product pricing and metadata',
      },
      {
        key: 'inventory.adjust',
        label_ar: 'التوريد والجرد وتسجيل الإهلاك',
        label_en: 'Stock Adjustments & Wastage',
        desc_ar: 'تنفيذ حركات التوريد اليدوي والتسوية المخزنية والإهلاك',
        desc_en: 'Perform stock restocks, adjustments, and product wastage',
      },
    ],
  },
  {
    id: 'purchases',
    title_ar: 'المشتريات والموردون',
    title_en: 'Purchases & Suppliers',
    permissions: [
      {
        key: 'purchases.view',
        label_ar: 'عرض فواتير المشتريات والموردين',
        label_en: 'View Purchases & Suppliers',
        desc_ar: 'الاطلاع على فواتير الشراء وذمم الموردين المستحقة',
        desc_en: 'Review purchase invoices and supplier balances',
      },
      {
        key: 'purchases.manage',
        label_ar: 'إنشاء فواتير المشتريات وسداد الموردين',
        label_en: 'Manage Purchases & Pay Suppliers',
        desc_ar: 'تسجيل فواتير شراء جديدة، إضافة موردين، وتسديد الدفعات',
        desc_en: 'Create purchase invoices, add suppliers, and record payments',
      },
    ],
  },
  {
    // Owner, 2026-12-13 (stage B, decision 3a): given to whoever prepares, such as the kitchen.
    id: 'production',
    title_ar: 'الإنتاج والوصفات',
    title_en: 'Production & Recipes',
    permissions: [
      {
        key: 'production.manage',
        label_ar: 'الإنتاج ووصفات الأصناف المحضّرة',
        label_en: 'Production & Recipes',
        desc_ar: 'كتابة وصفات الأصناف المحضّرة، وتسجيل دفعات الإنتاج التي تخصم المواد وتضيف الناتج، وإلغاؤها',
        desc_en: 'Write the recipes of prepared products, record production batches (ingredients out, product in) and void them',
      },
    ],
  },
  {
    id: 'reports',
    title_ar: 'التقارير المالية والسندات',
    title_en: 'Reports & Vouchers',
    permissions: [
      {
        key: 'reports.view',
        label_ar: 'عرض مركز التقارير المالية والتشغيلية',
        label_en: 'View Financial & Operational Reports',
        desc_ar: 'الوصول لتقارير الأرباح، الميزانية، الجرد، وتصدير CSV/الطباعة',
        desc_en: 'Access financial statements, inventory reports, and exports',
      },
      {
        key: 'vouchers.manage',
        label_ar: 'إدارة سندات القبض والصرف',
        label_en: 'Manage Receipt & Payment Vouchers',
        desc_ar: 'إضافة وحذف سندات القبض والصرف النقدي والبنكي',
        desc_en: 'Create and delete cash/bank receipt and payment vouchers',
      },
    ],
  },
  {
    id: 'system',
    title_ar: 'الإعدادات والصلاحيات والربط',
    title_en: 'System, Settings & Users',
    permissions: [
      {
        key: 'settings.manage',
        label_ar: 'تعديل إعدادات المتجر والطابعة والنظام',
        label_en: 'Manage Store & Printer Settings',
        desc_ar: 'تعديل بيانات المنشأة، الطابعة الحرارية، حجم الخط، والترقيم',
        desc_en: 'Configure store info, thermal printer, font size, and pagination',
      },
      {
        key: 'users.manage',
        label_ar: 'إدارة المستخدمين والأدوار والصلاحيات',
        label_en: 'Manage Users, Roles & Permissions',
        desc_ar: 'إضافة المستخدمين، تفعيل/تعطيل الحسابات، وتخصيص صلاحيات الأدوار',
        desc_en: 'Create users, toggle account status, and customize role permissions',
      },
      {
        key: 'audit.view',
        label_ar: 'عرض سجل التدقيق',
        label_en: 'View Audit Log',
        desc_ar: 'معرفة من أنشأ أو عدّل أو ألغى كل مستند، ومن غيّر الإعدادات والمستخدمين والصلاحيات',
        desc_en: 'See who created, changed or voided each document, and who changed settings, users and roles',
      },
    ],
  },
];

export const ALL_PERMISSION_KEYS: PermissionKey[] = PERMISSION_GROUPS.flatMap((g) =>
  g.permissions.map((p) => p.key)
);

const PERMISSION_SET = new Set<string>(ALL_PERMISSION_KEYS);

export function sanitizePermissions(input: unknown): PermissionKey[] {
  if (!Array.isArray(input)) return [];
  const unique = new Set<PermissionKey>();
  for (const item of input) {
    if (typeof item === 'string' && PERMISSION_SET.has(item)) {
      unique.add(item as PermissionKey);
    }
  }
  return Array.from(unique);
}

/**
 * Read access to workspace data (R1.3, SEC-02). The server only sends a list to
 * users holding at least one of these permissions; the UI hiding a screen is
 * not access control. Keep this in sync with what each screen needs.
 */
export const DATA_VISIBILITY = {
  products: [
    'pos.access',
    'sales.view',
    'sales.return',
    'inventory.view',
    'inventory.manage',
    'inventory.adjust',
    'purchases.view',
    'purchases.manage',
    // The production screen shows the prepared products and their ingredients' stock (owner, 2026-12-13).
    'production.manage',
    'reports.view',
  ],
  // Units of measure (owner, 2026-12-13): shown wherever products are.
  units: [
    'pos.access',
    'sales.view',
    'sales.return',
    'inventory.view',
    'inventory.manage',
    'inventory.adjust',
    'purchases.view',
    'purchases.manage',
    'production.manage',
    'reports.view',
  ],
  // Category names are shown wherever products are (POS tabs, inventory).
  categories: [
    'pos.access',
    'sales.view',
    'sales.return',
    'inventory.view',
    'inventory.manage',
    'inventory.adjust',
    'purchases.view',
    'purchases.manage',
    'production.manage',
    'reports.view',
  ],
  customers: ['pos.access', 'sales.view', 'sales.return', 'customers.manage', 'reports.view'],
  invoices: ['sales.view', 'sales.return', 'reports.view'],
  movements: ['inventory.view', 'inventory.manage', 'inventory.adjust', 'reports.view'],
  suppliers: ['purchases.view', 'purchases.manage', 'reports.view'],
  purchases: ['purchases.view', 'purchases.manage', 'reports.view'],
  vouchers: ['vouchers.manage', 'reports.view'],
  heldCarts: ['pos.hold'],
} as const satisfies Record<string, readonly PermissionKey[]>;

export type VisibleDataKey = keyof typeof DATA_VISIBILITY;

/** Product cost price, and profit derived from it, is hidden from everyone else (D11). */
export const COST_VIEW_PERMISSIONS: readonly PermissionKey[] = [
  'inventory.manage',
  'purchases.view',
  'purchases.manage',
  'reports.view',
];

export function canViewData(user: AuthUser | null | undefined, key: VisibleDataKey): boolean {
  return hasAnyPermission(user, [...DATA_VISIBILITY[key]]);
}

export function canViewCost(user: AuthUser | null | undefined): boolean {
  return hasAnyPermission(user, [...COST_VIEW_PERMISSIONS]);
}

export function hasPermission(user: AuthUser | null | undefined, perm: PermissionKey): boolean {
  if (!user || user.is_active === 0) return false;
  return Array.isArray(user.permissions) && user.permissions.includes(perm);
}

export function hasAnyPermission(
  user: AuthUser | null | undefined,
  perms: PermissionKey[]
): boolean {
  if (!user || user.is_active === 0) return false;
  return perms.some((p) => user.permissions.includes(p));
}
