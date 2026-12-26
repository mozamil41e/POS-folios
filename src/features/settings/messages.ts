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
  // What the receipt shows (owner, 2026-12-12)
  receiptTitle: 'ما يظهر في الإيصال',
  receiptHint:
    'أوقف ما لا تريد طباعته. يسري على الإيصال الحراري وفاتورة A4 والمعاينة وإعادة طباعة الفواتير القديمة، وعلى صفحة الفاتورة العامة. الشعار يظهر ما دام مرفوعاً، واحذفه لإخفائه.',
  showVat: 'إظهار الرقم الضريبي',
  vatWarning:
    'تنبيه: إذا كان المطعم مسجلاً في ضريبة القيمة المضافة فالرقم الضريبي ورمز QR إلزاميان على الفاتورة الضريبية المبسطة، حسب علمنا. راجع محاسبك قبل إخفائهما.',
  showCr: 'إظهار رقم السجل التجاري',
  showAddress: 'إظهار العنوان',
  showNameEn: 'إظهار الاسم بالإنجليزية',
  showCashier: 'إظهار اسم الكاشير (لا يظهر في الصفحة العامة أبداً)',
  publicLinkOn: 'تفعيل رابط الفاتورة العام ورمز QR',
  publicLinkHint:
    'عند إيقافه: لا يُطبع رمز QR، وتختفي أزرار نسخ الرابط وفتحه، وتجيب صفحة الفاتورة العامة بأن الفاتورة غير متاحة، حتى للإيصالات المطبوعة من قبل. تشغيله من جديد يعيد الروابط القديمة للعمل.',
  // The shift's midnight close (owner, 2026-12-20)
  shiftTitle: 'الورديات',
  shiftMidnightClose: 'إغلاق الوردية إجبارياً عند منتصف الليل',
  shiftMidnightHint:
    'عند تشغيله: إن بقيت وردية مفتوحة بعد الساعة 12 ليلاً يتوقف البيع حتى يعدّ الكاشير الدرج ويغلقها ثم يفتح وردية جديدة، فتبقى كل وردية داخل يوم واحد. عند إيقافه تستمر الوردية بعد 12 حتى تُغلق، ويُحسب كل ما فيها من بيع ومرتجع وسندات نقدية ليوم فتحها. وإن بقيت مفتوحة حتى 12 ظهراً من اليوم التالي يتوقف البيع حتى تُغلق.',
  // Backups (R8.6)
  backupTitle: 'النسخ الاحتياطي',
  backupHint:
    'نسخة من كل بيانات المطعم في ملف واحد: الفواتير والأصناف والمشتريات والسندات والعملاء والمستخدمون والإعدادات. نزّلها مرة في الأسبوع على الأقل واحفظها خارج هذا الجهاز (Google Drive أو فلاش). Hostinger تحتفظ بنسخها لآخر 7 أيام فقط.',
  backupPrivate: 'الملف فيه بيانات العملاء وبصمات كلمات المرور: احفظه في مكان آمن ولا ترسله لأحد.',
  backupDownload: 'تنزيل نسخة احتياطية',
  backupWorking: 'جاري تجهيز النسخة...',
  backupLoading: 'جاري التحقق من آخر نسخة...',
  backupUnknown: 'تعذّر معرفة تاريخ آخر نسخة.',
  backupNone: 'لم تُنزَّل أي نسخة احتياطية بعد. نزّل أول نسخة الآن.',
  backupLast: (when: string, ago: string, user: string) => `آخر نسخة: ${when} (${ago})، بواسطة ${user}.`,
  backupSize: (size: string) => `حجم الملف: ${size}`,
  backupOverdue: (days: number) => `مرّت ${days} أيام أو أكثر على آخر نسخة. نزّل نسخة جديدة الآن.`,
  backupAgo: (days: number) =>
    days <= 0 ? 'اليوم' : days === 1 ? 'أمس' : days === 2 ? 'قبل يومين' : days <= 10 ? `قبل ${days} أيام` : `قبل ${days} يوماً`,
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
  receiptTitle: 'What the receipt shows',
  receiptHint:
    'Turn off what you do not want printed. It applies to the thermal receipt, the A4 invoice, the preview, reprints of old invoices and the public invoice page. The logo shows while one is uploaded; remove it to hide it.',
  showVat: 'Show the VAT number',
  vatWarning:
    'Note: if the restaurant is VAT-registered, the VAT number and the QR code are required on a simplified tax invoice, as far as we know. Ask your accountant before hiding them.',
  showCr: 'Show the CR number',
  showAddress: 'Show the address',
  showNameEn: 'Show the English name',
  showCashier: 'Show the cashier name (never on the public page)',
  publicLinkOn: 'Turn on the public invoice link and QR code',
  publicLinkHint:
    'When off: no QR code is printed, the copy and open link buttons disappear, and the public invoice page answers that the invoice is not available, even for receipts printed before. Turning it on again makes the old links work again.',
  shiftTitle: 'Shifts',
  shiftMidnightClose: 'Close the shift at midnight',
  shiftMidnightHint:
    "When on: a shift still open after 12 midnight stops sales until the cashier counts the drawer, closes it and opens a new shift, so every shift stays inside one day. When off, the shift goes on after 12 until it is closed, and all its sales, returns and cash vouchers count on the day it was opened. Still open at 12 noon the next day, it stops sales until it is closed.",
  backupTitle: 'Backup',
  backupHint:
    "A copy of all the restaurant's data in one file: invoices, products, purchases, vouchers, customers, users and settings. Download it at least once a week and keep it off this device (Google Drive or a USB stick). Hostinger keeps its own copies for the last 7 days only.",
  backupPrivate: 'The file holds customer details and password hashes: keep it somewhere safe and send it to no one.',
  backupDownload: 'Download a backup',
  backupWorking: 'Preparing the backup...',
  backupLoading: 'Checking the latest backup...',
  backupUnknown: 'Could not tell when the latest backup was made.',
  backupNone: 'No backup has been downloaded yet. Download the first one now.',
  backupLast: (when, ago, user) => `Latest backup: ${when} (${ago}), by ${user}.`,
  backupSize: (size) => `File size: ${size}`,
  backupOverdue: (days) => `${days} days or more since the latest backup. Download a new one now.`,
  backupAgo: (days) => (days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`),
};

export const settingsMessages = { ar, en };

export const useSettingsWords = () => settingsMessages[useLang()];
