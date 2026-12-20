import type { AuditAction } from '../shared/constants';
import { PERMISSION_GROUPS } from '../shared/permissions';
import type { Language } from '../shared/types';
import { formatMoney } from './i18n';
import { WASTE_REASON_WORDS } from './waste';

/**
 * Readable audit log details (R3.4, owner 2026-11-30): the field names and
 * stored codes the server writes into `details`, in Arabic or English.
 * A field missing here still shows, under its own name.
 */
type Text = Record<Language, string>;

export const ACTION_LABELS: Record<AuditAction, Text> = {
  'invoice.create': { ar: 'فاتورة بيع', en: 'Sale' },
  'credit_note.create': { ar: 'إشعار دائن (مرتجع)', en: 'Credit note' },
  'purchase.create': { ar: 'فاتورة مشتريات', en: 'Purchase' },
  'purchase.pay': { ar: 'سداد للمورد', en: 'Supplier payment' },
  'purchase.void': { ar: 'إلغاء فاتورة مشتريات', en: 'Purchase voided' },
  'voucher.create': { ar: 'سند جديد', en: 'Voucher' },
  'voucher.void': { ar: 'إلغاء سند', en: 'Voucher voided' },
  'stock_movement.create': { ar: 'حركة مخزون يدوية', en: 'Stock movement' },
  'stock_movement.waste': { ar: 'تسجيل تالف', en: 'Waste recorded' },
  'product.create': { ar: 'إضافة صنف', en: 'Product added' },
  'product.update': { ar: 'تعديل صنف', en: 'Product changed' },
  // Before 2026-12-12 this only hid a product; since then it deletes one that has no records.
  'product.delete': { ar: 'حذف صنف', en: 'Product deleted' },
  'product.deactivate': { ar: 'تعطيل صنف', en: 'Product disabled' },
  'product.activate': { ar: 'تفعيل صنف', en: 'Product enabled' },
  'product.import': { ar: 'استيراد أصناف', en: 'Products imported' },
  'category.create': { ar: 'إضافة تصنيف', en: 'Category added' },
  'category.update': { ar: 'تعديل تصنيف', en: 'Category changed' },
  'category.delete': { ar: 'حذف تصنيف', en: 'Category deleted' },
  'category.reorder': { ar: 'ترتيب التصنيفات', en: 'Categories reordered' },
  'product.reorder': { ar: 'ترتيب الأصناف في شاشة البيع', en: 'Till products reordered' },
  'unit.create': { ar: 'إضافة وحدة قياس', en: 'Unit added' },
  'unit.update': { ar: 'تعديل وحدة قياس', en: 'Unit changed' },
  'recipe.update': { ar: 'كتابة وصفة صنف محضّر', en: 'Recipe written' },
  'production.create': { ar: 'دفعة إنتاج', en: 'Production batch' },
  'production.void': { ar: 'إلغاء دفعة إنتاج', en: 'Production batch voided' },
  'customer.create': { ar: 'إضافة عميل', en: 'Customer added' },
  'customer.update': { ar: 'تعديل عميل', en: 'Customer changed' },
  'supplier.create': { ar: 'إضافة مورد', en: 'Supplier added' },
  'supplier.update': { ar: 'تعديل مورد', en: 'Supplier changed' },
  'settings.update': { ar: 'تعديل الإعدادات', en: 'Settings changed' },
  'user.create': { ar: 'إضافة مستخدم', en: 'User added' },
  'user.update': { ar: 'تعديل مستخدم', en: 'User changed' },
  'user.delete': { ar: 'حذف مستخدم', en: 'User deleted' },
  'role.create': { ar: 'إضافة دور', en: 'Role added' },
  'role.update': { ar: 'تعديل دور', en: 'Role changed' },
  'role.delete': { ar: 'حذف دور', en: 'Role deleted' },
  'shift.open': { ar: 'فتح وردية', en: 'Shift opened' },
  'shift.close': { ar: 'إغلاق وردية', en: 'Shift closed' },
  'shift.cash_movement': { ar: 'سحب أو إيداع في الدرج', en: 'Drawer withdrawal or deposit' },
  'shift.update': { ar: 'ملاحظة على وردية', en: 'Shift note' },
  'system.setup': { ar: 'الإعداد الأول للنظام', en: 'First-run setup' },
  'backup.download': { ar: 'تنزيل نسخة احتياطية', en: 'Backup downloaded' },
};

/** Stored codes and their words. */
const choices = (map: Record<string, Text>) => (value: unknown, lang: Language) =>
  typeof value === 'string' && map[value] ? map[value][lang] : undefined;

const yesNo = (value: unknown, lang: Language) =>
  value === true || value === 1 ? (lang === 'ar' ? 'نعم' : 'yes') : value === false || value === 0 ? (lang === 'ar' ? 'لا' : 'no') : undefined;

const money = (value: unknown, lang: Language) => (typeof value === 'number' ? formatMoney(value, lang) : undefined);

const PERMISSION_LABELS = new Map<string, Text>(
  PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => [p.key, { ar: p.label_ar, en: p.label_en }] as const))
);

const permissions = (value: unknown, lang: Language) =>
  Array.isArray(value)
    ? value.map((key) => (typeof key === 'string' ? (PERMISSION_LABELS.get(key)?.[lang] ?? key) : String(key))).join('، ')
    : undefined;

interface FieldLabel {
  label: Text;
  /** The value in words; undefined falls back to the value as stored. */
  value?: (value: unknown, lang: Language) => string | undefined;
}

const PAYMENT_METHOD = choices({ cash: { ar: 'نقدي', en: 'cash' }, card: { ar: 'مدى / شبكة', en: 'card' }, split: { ar: 'مقسّم', en: 'split' } });
const PURCHASE_STATUS = choices({ paid: { ar: 'مدفوعة', en: 'paid' }, credit: { ar: 'آجلة', en: 'credit' }, partial: { ar: 'مدفوعة جزئياً', en: 'partly paid' } });

export const FIELD_LABELS: Record<string, FieldLabel> = {
  // Sales
  grand_total: { label: { ar: 'الإجمالي', en: 'Total' }, value: money },
  discount_total: { label: { ar: 'الخصم', en: 'Discount' }, value: money },
  payment_method: { label: { ar: 'طريقة الدفع', en: 'Payment' }, value: PAYMENT_METHOD },
  invoice_subtype: {
    label: { ar: 'نوع الفاتورة', en: 'Invoice type' },
    value: choices({ '0200000': { ar: 'مبسطة', en: 'simplified' }, '0100000': { ar: 'ضريبية', en: 'tax' } }),
  },
  customer_id: {
    label: { ar: 'العميل', en: 'Customer' },
    value: (v, lang) => (v === null ? (lang === 'ar' ? 'عميل نقدي' : 'cash customer') : `#${String(v)}`),
  },
  lines: { label: { ar: 'عدد البنود', en: 'Lines' } },
  // A purchase void that put a product's cost back (owner, 2026-12-12).
  costs_restored: {
    label: { ar: 'تكلفة أُعيدت', en: 'Cost put back' },
    value: (v) =>
      Array.isArray(v)
        ? v
            .map((c: unknown) => (c && typeof c === 'object' && 'product_id' in c && 'from' in c && 'to' in c ? `#${String(c.product_id)}: ${String(c.from)} → ${String(c.to)}` : ''))
            .filter(Boolean)
            .join(' · ')
        : undefined,
  },
  related_invoice_number: { label: { ar: 'الفاتورة الأصلية', en: 'Original invoice' } },
  // Purchases
  supplier_id: { label: { ar: 'رقم المورد', en: 'Supplier no.' } },
  supplier_name: { label: { ar: 'المورد', en: 'Supplier' } },
  payment_status: { label: { ar: 'حالة الدفع', en: 'Payment status' }, value: PURCHASE_STATUS },
  paid_amount: { label: { ar: 'المدفوع', en: 'Paid' }, value: money },
  amount: { label: { ar: 'المبلغ', en: 'Amount' }, value: money },
  applied: { label: { ar: 'المحتسب', en: 'Applied' }, value: money },
  paid_before: { label: { ar: 'المدفوع قبل', en: 'Paid before' }, value: money },
  paid_after: { label: { ar: 'المدفوع بعد', en: 'Paid after' }, value: money },
  status_before: { label: { ar: 'الحالة قبل', en: 'Status before' }, value: PURCHASE_STATUS },
  status_after: { label: { ar: 'الحالة بعد', en: 'Status after' }, value: PURCHASE_STATUS },
  // Vouchers
  voucher_type: {
    label: { ar: 'نوع السند', en: 'Voucher type' },
    value: choices({ receipt: { ar: 'قبض', en: 'receipt' }, payment: { ar: 'صرف', en: 'payment' } }),
  },
  payment_channel: {
    label: { ar: 'القناة', en: 'Channel' },
    value: choices({ cash: { ar: 'نقدي', en: 'cash' }, bank: { ar: 'بنكي', en: 'bank' } }),
  },
  party_name: { label: { ar: 'الجهة', en: 'Party' } },
  voucher_date: { label: { ar: 'تاريخ السند', en: 'Voucher date' } },
  // A void's reason is free text; waste keeps one of its codes (2026-12-14), shown in words.
  reason: { label: { ar: 'السبب', en: 'Reason' }, value: choices(WASTE_REASON_WORDS) },
  loss: { label: { ar: 'قيمة الخسارة', en: 'Loss' }, value: money },
  // Stock
  product_id: { label: { ar: 'رقم الصنف', en: 'Product no.' } },
  type: {
    label: { ar: 'نوع الحركة', en: 'Movement' },
    value: choices({
      sale: { ar: 'بيع', en: 'sale' },
      purchase: { ar: 'إضافة', en: 'stock in' },
      adjustment: { ar: 'تسوية', en: 'adjustment' },
      return: { ar: 'مرتجع', en: 'return' },
      purchase_void: { ar: 'إلغاء مشتريات', en: 'purchase voided' },
      production_out: { ar: 'استهلاك إنتاج', en: 'used in production' },
      production_in: { ar: 'ناتج إنتاج', en: 'produced' },
      production_void: { ar: 'إلغاء إنتاج', en: 'production voided' },
      waste: { ar: 'تالف', en: 'waste' },
    }),
  },
  qty_delta: { label: { ar: 'الكمية', en: 'Quantity' } },
  // Recipes and production (owner, 2026-12-13)
  qty: { label: { ar: 'الكمية', en: 'Quantity' } },
  yield_qty: { label: { ar: 'عدد الوحدات الناتجة من الوصفة', en: 'Recipe yield' } },
  unit_cost: { label: { ar: 'التكلفة للوحدة', en: 'Unit cost' } },
  total_cost: { label: { ar: 'التكلفة الإجمالية', en: 'Total cost' } },
  before: { label: { ar: 'قبل التعديل', en: 'Before' } },
  balance_before: { label: { ar: 'الرصيد قبل', en: 'Balance before' } },
  balance_after: { label: { ar: 'الرصيد بعد', en: 'Balance after' } },
  stock_qty: { label: { ar: 'الرصيد', en: 'Stock' } },
  opening_stock: { label: { ar: 'الرصيد الافتتاحي', en: 'Opening stock' } },
  reference_no: { label: { ar: 'المرجع', en: 'Reference' } },
  notes: { label: { ar: 'ملاحظات', en: 'Notes' } },
  // Shifts (owner, 2026-12-16)
  opening_float: { label: { ar: 'الفكّة الافتتاحية', en: 'Opening float' }, value: money },
  expected_cash: { label: { ar: 'النقد المتوقع', en: 'Expected cash' }, value: money },
  counted_cash: { label: { ar: 'النقد المعدود', en: 'Counted cash' }, value: money },
  cash_difference: { label: { ar: 'فرق النقد', en: 'Cash difference' }, value: money },
  card_expected: { label: { ar: 'الشبكة المتوقعة', en: 'Expected card' }, value: money },
  card_terminal_total: { label: { ar: 'مجموع جهاز مدى', en: 'Card terminal total' }, value: money },
  card_difference: { label: { ar: 'فرق الشبكة', en: 'Card difference' }, value: money },
  movement: {
    label: { ar: 'الحركة', en: 'Movement' },
    value: choices({ withdrawal: { ar: 'سحب من الدرج', en: 'withdrawal' }, deposit: { ar: 'إيداع في الدرج', en: 'deposit' } }),
  },
  // Products and categories
  sku: { label: { ar: 'الباركود', en: 'SKU' } },
  name_ar: { label: { ar: 'الاسم بالعربية', en: 'Arabic name' } },
  name_en: { label: { ar: 'الاسم بالإنجليزية', en: 'English name' } },
  category_id: { label: { ar: 'رقم التصنيف', en: 'Category no.' } },
  category_ar: { label: { ar: 'التصنيف', en: 'Category' } },
  category_created: { label: { ar: 'تصنيف جديد', en: 'New category' }, value: yesNo },
  unit_created: { label: { ar: 'وحدة جديدة', en: 'New unit' }, value: yesNo },
  unit_ar: { label: { ar: 'الوحدة', en: 'Unit (Arabic)' } },
  unit_en: { label: { ar: 'الوحدة بالإنجليزية', en: 'Unit' } },
  sell_price: { label: { ar: 'سعر البيع', en: 'Price' }, value: money },
  cost_price: { label: { ar: 'سعر التكلفة', en: 'Cost' }, value: money },
  tax_rate: { label: { ar: 'نسبة الضريبة', en: 'VAT rate' }, value: (v) => (typeof v === 'number' ? `${v}%` : undefined) },
  tax_category: {
    label: { ar: 'فئة الضريبة', en: 'VAT category' },
    value: choices({ S: { ar: 'خاضع', en: 'standard' }, Z: { ar: 'صفري', en: 'zero-rated' }, E: { ar: 'معفى', en: 'exempt' } }),
  },
  min_stock_alert: { label: { ar: 'حد التنبيه', en: 'Low-stock alert' } },
  kind: {
    label: { ar: 'نوع الصنف', en: 'Kind' },
    value: choices({
      stocked: { ar: 'صنف مخزني', en: 'stocked' },
      prepared: { ar: 'محضّر', en: 'prepared' },
      dish: { ar: 'طبق', en: 'dish' },
      raw: { ar: 'مادة خام', en: 'raw material' },
    }),
  },
  expiry_date: { label: { ar: 'تاريخ الانتهاء', en: 'Expiry date' } },
  imported: { label: { ar: 'عدد الأصناف المستوردة', en: 'Imported' } },
  new_categories: { label: { ar: 'تصنيفات جديدة', en: 'New categories' } },
  skus: { label: { ar: 'الأصناف', en: 'SKUs' } },
  order: { label: { ar: 'الترتيب', en: 'Order' } },
  products: { label: { ar: 'عدد الأصناف', en: 'Products' } },
  // Customers, suppliers and settings
  vat_number: { label: { ar: 'الرقم الضريبي', en: 'VAT number' } },
  cr_number: { label: { ar: 'السجل التجاري', en: 'CR number' } },
  address_ar: { label: { ar: 'العنوان', en: 'Address' } },
  phone: { label: { ar: 'الجوال', en: 'Phone' } },
  email: { label: { ar: 'البريد', en: 'Email' } },
  street_ar: { label: { ar: 'الشارع', en: 'Street' } },
  building_no: { label: { ar: 'رقم المبنى', en: 'Building no.' } },
  city_ar: { label: { ar: 'المدينة', en: 'City' } },
  postal_code: { label: { ar: 'الرمز البريدي', en: 'Postal code' } },
  country_code: { label: { ar: 'الدولة', en: 'Country' } },
  public_base_url: { label: { ar: 'رابط الفواتير العام', en: 'Public invoice link' } },
  thermal_width_mm: { label: { ar: 'عرض ورق الطابعة', en: 'Paper width' }, value: (v) => (typeof v === 'number' ? `${v}mm` : undefined) },
  auto_print_receipt: { label: { ar: 'طباعة تلقائية', en: 'Auto print' }, value: yesNo },
  font_size: {
    label: { ar: 'حجم الخط', en: 'Font size' },
    value: choices({ small: { ar: 'صغير', en: 'small' }, medium: { ar: 'متوسط', en: 'medium' }, large: { ar: 'كبير', en: 'large' } }),
  },
  table_page_size: { label: { ar: 'صفوف الجدول', en: 'Rows per page' } },
  // What the receipt shows (owner, 2026-12-12)
  print_vat_number: { label: { ar: 'الرقم الضريبي في الإيصال', en: 'VAT number on receipt' }, value: yesNo },
  print_cr_number: { label: { ar: 'السجل التجاري في الإيصال', en: 'CR number on receipt' }, value: yesNo },
  print_address: { label: { ar: 'العنوان في الإيصال', en: 'Address on receipt' }, value: yesNo },
  print_name_en: { label: { ar: 'الاسم الإنجليزي في الإيصال', en: 'English name on receipt' }, value: yesNo },
  print_cashier: { label: { ar: 'الكاشير في الإيصال', en: 'Cashier on receipt' }, value: yesNo },
  public_link_enabled: { label: { ar: 'رابط الفاتورة العام', en: 'Public invoice link' }, value: yesNo },
  shift_midnight_close: { label: { ar: 'إغلاق الوردية عند منتصف الليل', en: 'Shift closed at midnight' }, value: yesNo },
  logo: {
    label: { ar: 'الشعار', en: 'Logo' },
    value: choices({ updated: { ar: 'تغيّر', en: 'changed' }, removed: { ar: 'حُذف', en: 'removed' } }),
  },
  bytes: { label: { ar: 'الحجم', en: 'Size' }, value: (v) => (typeof v === 'number' ? `${Math.round(v / 1024)} KB` : undefined) },
  // Users and roles
  full_name: { label: { ar: 'الاسم', en: 'Name' } },
  role: { label: { ar: 'الدور', en: 'Role' } },
  is_active: {
    label: { ar: 'الحالة', en: 'Status' },
    value: (v, lang) => (v === 1 || v === true ? (lang === 'ar' ? 'نشط' : 'active') : v === 0 || v === false ? (lang === 'ar' ? 'موقوف' : 'inactive') : undefined),
  },
  description_ar: { label: { ar: 'الوصف', en: 'Description (Arabic)' } },
  description_en: { label: { ar: 'الوصف بالإنجليزية', en: 'Description' } },
  permissions: { label: { ar: 'الصلاحيات', en: 'Permissions' }, value: permissions },
  permissions_added: { label: { ar: 'صلاحيات أُضيفت', en: 'Permissions added' }, value: permissions },
  permissions_removed: { label: { ar: 'صلاحيات أُزيلت', en: 'Permissions removed' }, value: permissions },
  // Backups (the size is `bytes` above)
  tables: { label: { ar: 'الجداول', en: 'Tables' } },
  rows: { label: { ar: 'الصفوف', en: 'Rows' } },
};

/** The field's name in the screen's language, or the stored name when it has none. */
export const fieldLabel = (field: string, lang: Language): string => FIELD_LABELS[field]?.label[lang] ?? field;

/** The value in words when the field has a rule for it, else undefined. */
export const fieldValue = (field: string, value: unknown, lang: Language): string | undefined =>
  FIELD_LABELS[field]?.value?.(value, lang);
