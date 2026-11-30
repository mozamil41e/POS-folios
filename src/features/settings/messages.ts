import { useLang } from '../../i18n-context';

/**
 * The words of the reports & settings screen (R4.6e), read with
 * useSettingsWords(). The logo and the audit log keep their own words.
 * English must have the same keys.
 */
const ar = {
  title: 'التقارير والإعدادات العامة',
  subtitle: 'التقارير المالية والمحاسبية والتشغيلية',
  paperWidth: (mm: number) => `عرض الورق: ${mm}mm`,
  sections: 'أقسام التقارير والإعدادات',
  reportsTab: 'التقارير',
  settingsTab: 'الإعدادات والطابعة',
  usersTab: 'المستخدمون والصلاحيات',
  auditTab: 'سجل التدقيق',
  printerTitle: 'إعدادات الطابعة الحرارية والرابط العام (QR)',
  printerHint: 'يتم تضمين رابط الفاتورة العام تلقائياً داخل رمز QR المطبوع على الإيصال الحراري.',
  baseUrl: 'الرابط الأساسي العام (Base URL)',
  useCurrentOrigin: 'استخدام الرابط الحالي تلقائياً',
  baseUrlHint: 'اتركه فارغاً لاستخدام نطاق التشغيل الحالي تلقائياً، أو أدخل نطاق الاستضافة العام مثل https://pos.example.com',
  qrPreview: 'معاينة رابط QR الناتج: ',
  fontSize: 'حجم الخط في النظام والفاتورة',
  large: 'كبير',
  medium: 'متوسط',
  small: 'صغير',
  paperRoll: 'عرض ورق الطابعة الحرارية',
  pageSize: 'حجم صفحات الجداول (Pagination)',
  pageSizeHint: 'عدد الصفوف المعروضة في كل صفحة لجميع جداول النظام',
  autoPrint: 'الطباعة التلقائية عند البيع',
  autoPrintHint: 'فتح نافذة الطابعة تلقائياً بعد إتمام الدفع',
  storeNameAr: 'اسم المتجر (عربي)',
  storeNameEn: 'اسم المتجر (إنجليزي)',
  vatNumber: 'الرقم الضريبي',
  crNumber: 'السجل التجاري',
  street: 'الحي / الشارع',
  city: 'المدينة',
  saving: 'جاري الحفظ...',
  save: 'حفظ الإعدادات',
  qrTitle: 'رمز QR في الإيصال',
  qrBody: 'يحتوي رمز QR المطبوع على الإيصال رابط صفحة الفاتورة العامة. عند مسحه بكاميرا هاتف العميل تُفتح الفاتورة بتفاصيلها ويمكن طباعتها من الهاتف.',
  qrLink: 'يُبنى الرابط من حقل «الرابط الأساسي العام (Base URL)» أعلاه، أو من نطاق الموقع إذا تُرك فارغاً.',
};

const en: typeof ar = {
  title: 'Financial Reports & General Settings',
  subtitle: 'Financial, accounting & operational reports',
  paperWidth: (mm) => `Paper: ${mm}mm`,
  sections: 'Reports and settings sections',
  reportsTab: 'Reports',
  settingsTab: 'Settings & Printer',
  usersTab: 'Users & Permissions',
  auditTab: 'Audit Log',
  printerTitle: 'Thermal Printer & Public QR Base URL',
  printerHint: 'Every printed thermal receipt encodes a public URL pointing to the Base URL below.',
  baseUrl: 'Public Base URL',
  useCurrentOrigin: 'Use current origin',
  baseUrlHint: 'Leave empty to use the active host origin automatically, or enter your production domain.',
  qrPreview: 'Generated QR URL preview: ',
  fontSize: 'System & Receipt Font Size',
  large: 'Large',
  medium: 'Medium',
  small: 'Small',
  paperRoll: 'Thermal Paper Roll Width',
  pageSize: 'Table Pagination Size',
  pageSizeHint: 'Rows displayed per page across all system tables',
  autoPrint: 'Auto-Print on Checkout',
  autoPrintHint: 'Trigger thermal print automatically after checkout',
  storeNameAr: 'Store Name (AR)',
  storeNameEn: 'Store Name (EN)',
  vatNumber: 'VAT Number',
  crNumber: 'CR Number',
  street: 'Street',
  city: 'City',
  saving: 'Saving...',
  save: 'Save Settings',
  qrTitle: 'Receipt QR code',
  qrBody: "The QR code printed on the receipt holds the link to the public invoice page. Scanning it with the customer's phone camera opens the invoice, which can be printed from the phone.",
  qrLink: 'The link uses the "Public Base URL" field above, or the site domain when it is empty.',
};

export const settingsMessages = { ar, en };

export const useSettingsWords = () => settingsMessages[useLang()];
