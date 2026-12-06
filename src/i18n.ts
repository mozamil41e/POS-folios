import type { Language } from '../shared/types';

export const translations = {
  ar: {
    brand: 'ميزان POS',
    navDashboard: 'الرئيسية',
    navPos: 'نقطة البيع',
    navSales: 'المبيعات',
    navInventory: 'المخزون',
    navPurchases: 'المشتريات',
    navInvoices: 'التقارير والإعدادات',
    langToggle: 'English',
    themeDark: 'الوضع الداكن',
    themeLight: 'الوضع الفاتح',
    // General messages of the app (R4.5)
    auditLoadFailed: 'تعذّر تحميل سجل التدقيق',
    customerAdded: 'تمت إضافة العميل',
    customerUpdated: 'تم تحديث بيانات العميل',
    productAdded: 'تمت إضافة الصنف بنجاح',
    productUpdated: 'تم تحديث بيانات الصنف',
    categoryAdded: 'تمت إضافة التصنيف',
    categoryUpdated: 'تم تحديث التصنيف وأصنافه',
    categoryDeleted: 'تم حذف التصنيف',
    stockUpdated: 'تم تحديث الرصيد المخزني',
    supplierAdded: 'تمت إضافة المورد بنجاح',
    supplierPaymentRecorded: 'تم تسجيل دفعة السداد للمورد',
    voucherSaved: 'تم حفظ السند بنجاح',
    voucherVoided: 'تم إلغاء السند',
    settingsSaved: 'تم حفظ الإعدادات',
    logoSaveFailed: 'تعذّر حفظ الشعار',
    logoSaved: 'تم حفظ الشعار',
    logoRemoveFailed: 'تعذّر حذف الشعار',
    logoRemoved: 'تم حذف الشعار',
    userCreated: 'تمت إضافة المستخدم بنجاح',
    userUpdated: 'تم تحديث بيانات المستخدم',
    userDeleted: 'تم حذف المستخدم',
    roleCreated: 'تم إنشاء الدور الوظيفي',
    rolePermissionsSaved: 'تم حفظ صلاحيات الدور بنجاح',
    roleDeleted: 'تم حذف الدور',
    retry: 'إعادة المحاولة',
    loading: 'جاري التحميل...',
    productsImported: (count: number) => `تم استيراد ${count} صنف`,
    invoiceIssued: (n: string) => `تم إصدار الفاتورة ${n}`,
    summaryLoadFailed: 'تعذّر تحميل ملخص المبيعات',
    invoicesLoadFailed: 'تعذّر تحميل سجل الفواتير',
    invoicesExportFailed: 'تعذّر تصدير الفواتير',
    reportLoadFailed: 'تعذّر تحميل التقرير',
    backupDownloaded: (file: string) => `تم تنزيل النسخة الاحتياطية \u2068${file}\u2069`,
    backupFailed: 'تعذّر تنزيل النسخة الاحتياطية',
    backupStatusFailed: 'تعذّر تحميل حالة النسخ الاحتياطي',
    creditNoteIssued: (n: string) => `تم إصدار إشعار دائن ${n}`,
    purchaseRecorded: (n: string) => `تم تسجيل فاتورة المشتريات ${n} وتحديث المخزون`,
    logout: 'خروج',
    mainNavigation: 'القائمة الرئيسية',
    account: 'الحساب',
    usersAndPermissions: 'المستخدمون والصلاحيات',
    // Confirmations (R4.4): the app's own dialog, src/ui/ConfirmDialog.tsx.
    // A Latin code or a typed label inside Arabic is isolated (FSI/PDI) so it is not reordered.
    confirmCancel: 'إلغاء',
    confirmDelete: 'حذف',
    creditNoteTitle: (invoiceNumber: string) => `إصدار إشعار دائن (مرتجع) كامل للفاتورة \u2068${invoiceNumber}\u2069؟`,
    creditNoteMessage: (amount: string) => `بقيمة ${amount}. الأصناف لا تعود إلى المخزون. لا يمكن التراجع عن هذه العملية.`,
    creditNoteConfirm: 'إصدار الإشعار الدائن',
    replaceCartTitle: 'استبدال السلة الحالية؟',
    replaceCartMessage: 'السلة الحالية ستُستبدل بالفاتورة المعلقة.',
    replaceCartConfirm: 'استبدال السلة',
    deleteHeldCartTitle: (label: string) => `حذف "\u2068${label}\u2069" نهائياً؟`,

    // POS
    barcodePlaceholder: 'امسح الباركود أو اكتب رقم SKU ثم اضغط Enter...',
    searchProducts: 'ابحث باسم الصنف أو التصنيف...',
    allCategories: 'الكل',
    addByBarcode: 'إضافة بالباركود',
    stockLabel: 'المخزون',
    outOfStock: 'نفد المخزون',
    lowStock: 'منخفض',
    sar: 'ر.س',
    inclVat: 'شامل الضريبة',

    // Cart
    currentOrder: 'فاتورة البيع الحالية',
    clearCart: 'إفراغ',
    holdCart: 'تعليق',
    heldOrders: 'الفواتير المعلقة',
    resumeOrder: 'استرجاع',
    emptyCartTitle: 'السلة فارغة',
    emptyCartHint: 'امسح باركود الصنف أو انقر على المنتجات لإضافتها للفاتورة',
    b2cSimplified: 'مبسطة (B2C)',
    b2bStandard: 'ضريبية (B2B)',
    selectCustomer: 'اختر العميل (منشأة B2B)',
    addCustomer: '+ عميل جديد',
    cash: 'نقدي',
    card: 'مدى / شبكة',
    split: 'مقسم',
    cashPaid: 'المبلغ النقدي المدفوع',
    changeDue: 'المتبقي للعميل',
    discount: 'الخصم (ر.س)',
    subtotal: 'المجموع قبل الضريبة',
    vatAmount: 'ضريبة القيمة المضافة (15%)',
    grandTotal: 'الإجمالي المستحق',
    checkoutBtnDirect: 'إتمام الدفع وطباعة الفاتورة',
    processing: 'جاري حفظ وإصدار الفاتورة...',

    // Inventory
    filterAll: 'الكل',
    skuCol: 'الباركود / SKU',
    productCol: 'الصنف',
    actionsCol: 'إجراءات',
    editAction: 'تعديل',

    // Invoices
    invNoCol: 'رقم الفاتورة',
    typeCol: 'النوع',
    totalCol: 'الإجمالي',
    copyCode: 'نسخ الكود',
    copied: 'تم النسخ',

    // Purchases

    // Sales
  },
  en: {
    brand: 'Mizan POS',
    navDashboard: 'Dashboard',
    navPos: 'POS Terminal',
    navSales: 'Sales',
    navInventory: 'Inventory',
    navPurchases: 'Purchases',
    navInvoices: 'Reports & Settings',
    langToggle: 'العربية',
    themeDark: 'Dark Mode',
    themeLight: 'Light Mode',
    // General messages of the app (R4.5)
    auditLoadFailed: 'Could not load the audit log',
    customerAdded: 'Customer added',
    customerUpdated: 'Customer updated',
    productAdded: 'Product added',
    productUpdated: 'Product updated',
    categoryAdded: 'Category added',
    categoryUpdated: 'Category and its products updated',
    categoryDeleted: 'Category deleted',
    stockUpdated: 'Stock updated',
    supplierAdded: 'Supplier added',
    supplierPaymentRecorded: 'Supplier payment recorded',
    voucherSaved: 'Voucher saved',
    voucherVoided: 'Voucher voided',
    settingsSaved: 'Settings saved',
    logoSaveFailed: 'Could not save the logo',
    logoSaved: 'Logo saved',
    logoRemoveFailed: 'Could not remove the logo',
    logoRemoved: 'Logo removed',
    userCreated: 'User created successfully',
    userUpdated: 'User updated',
    userDeleted: 'User deleted',
    roleCreated: 'Role created',
    rolePermissionsSaved: 'Role permissions saved',
    roleDeleted: 'Role deleted',
    retry: 'Retry',
    loading: 'Loading...',
    productsImported: (count: number) => `${count} products imported`,
    invoiceIssued: (n: string) => `Issued ${n}`,
    summaryLoadFailed: 'Could not load the sales summary',
    invoicesLoadFailed: 'Could not load the invoices',
    invoicesExportFailed: 'Could not export the invoices',
    reportLoadFailed: 'Could not load the report',
    backupDownloaded: (file: string) => `Backup downloaded: ${file}`,
    backupFailed: 'Could not download the backup',
    backupStatusFailed: 'Could not load the backup status',
    creditNoteIssued: (n: string) => `Issued Credit Note ${n}`,
    purchaseRecorded: (n: string) => `Purchase ${n} recorded & stock updated`,
    logout: 'Logout',
    mainNavigation: 'Main navigation',
    account: 'Account',
    usersAndPermissions: 'Users & Permissions',
    // Confirmations (R4.4): the app's own dialog, src/ui/ConfirmDialog.tsx
    confirmCancel: 'Cancel',
    confirmDelete: 'Delete',
    creditNoteTitle: (invoiceNumber: string) => `Issue a full credit note for ${invoiceNumber}?`,
    creditNoteMessage: (amount: string) => `Amount ${amount}. Items are not returned to stock. This cannot be undone.`,
    creditNoteConfirm: 'Issue credit note',
    replaceCartTitle: 'Replace the current cart?',
    replaceCartMessage: 'The current cart will be replaced by the held order.',
    replaceCartConfirm: 'Replace cart',
    deleteHeldCartTitle: (label: string) => `Delete "${label}" permanently?`,

    // POS
    barcodePlaceholder: 'Scan barcode or enter SKU then press Enter...',
    searchProducts: 'Search products by name or category...',
    allCategories: 'All',
    addByBarcode: 'Add SKU',
    stockLabel: 'Stock',
    outOfStock: 'Out of stock',
    lowStock: 'Low stock',
    sar: 'SAR',
    inclVat: 'Incl. VAT',

    // Cart
    currentOrder: 'Current Sale Invoice',
    clearCart: 'Clear',
    holdCart: 'Hold',
    heldOrders: 'Held Carts',
    resumeOrder: 'Resume',
    emptyCartTitle: 'Cart is empty',
    emptyCartHint: 'Scan a barcode or click any product card to add it to the invoice',
    b2cSimplified: 'Simplified (B2C)',
    b2bStandard: 'Standard Tax (B2B)',
    selectCustomer: 'Select B2B Customer',
    addCustomer: '+ New Customer',
    cash: 'Cash',
    card: 'Mada / Card',
    split: 'Split',
    cashPaid: 'Cash Tendered',
    changeDue: 'Change Due',
    discount: 'Discount (SAR)',
    subtotal: 'Taxable Subtotal',
    vatAmount: 'VAT (15%)',
    grandTotal: 'Total Payable',
    checkoutBtnDirect: 'Complete Sale & Print Receipt',
    processing: 'Issuing Invoice...',

    // Inventory
    filterAll: 'All Items',
    skuCol: 'Barcode / SKU',
    productCol: 'Product',
    actionsCol: 'Actions',
    editAction: 'Edit',

    // Invoices
    invNoCol: 'Invoice #',
    typeCol: 'Type',
    totalCol: 'Total',
    copyCode: 'Copy Code',
    copied: 'Copied',

    // Purchases

    // Sales
  },
} as const;

export function formatMoney(amount: number, lang: Language): string {
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return lang === 'ar' ? `${formatted} ر.س` : `${formatted} SAR`;
}

/**
 * A time stamp as the restaurant reads it: always Riyadh time (R4.5), not the
 * device's time zone, which on a till fresh from the factory is often not
 * Riyadh's, so a receipt would print the wrong hour.
 */
export function formatDateTime(iso: string, lang: Language): string {
  const date = new Date(iso);
  return date.toLocaleString(lang === 'ar' ? 'ar-SA' : 'en-GB', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
