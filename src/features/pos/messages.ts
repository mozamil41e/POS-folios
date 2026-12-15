/**
 * The words of the till (R4.6f): its catalog, cart, payment and arrange mode.
 * The till takes its language as a prop, so its parts read posMessages[lang].
 * Words other screens use too (cash, card, discount, totals, the invoice
 * types…) stay in src/i18n.ts (translations[lang]). English must have the
 * same keys.
 */
const ar = {
  // The catalog
  barcodePlaceholder: 'امسح الباركود أو اكتب رقم SKU ثم اضغط Enter...',
  allCategories: 'الكل',
  addByBarcode: 'إضافة بالباركود',
  stockLabel: 'المخزون',
  noMatches: 'لا توجد أصناف مطابقة للبحث',
  barcodeNotFound: (code: string) => `لم يتم العثور على باركود: ${code}`,
  itemOutOfStock: (name: string) => `الصنف "${name}" غير متوفر في المخزون`,
  maxStock: (qty: number) => `الحد الأقصى المتوفر في المخزون هو ${qty}`,
  onlyInStock: (qty: number) => `المخزون المتاح ${qty} فقط`,
  // Sell-only fullscreen
  exitFullscreenTitle: 'إظهار القوائم والهيدر (Esc)',
  enterFullscreenTitle: 'تكبير شاشة البيع وإخفاء كافة القوائم',
  exitFullscreen: 'إظهار القوائم',
  enterFullscreen: 'شاشة البيع فقط',
  // The arrange mode (owner, 2026-12-12)
  arrangeProducts: 'ترتيب الأصناف',
  arrangeTitle: 'وضع ترتيب الأصناف',
  arrangeHint: 'اضغط مطولاً على الصنف أو الفئة ثم اسحبه إلى مكانه. الضغط هنا لا يضيف للسلة، والترتيب يظهر على كل الأجهزة بعد الحفظ.',
  arrangeLoading: 'جارٍ فتح الترتيب...',
  saveArrangement: 'حفظ الترتيب',
  cancelArrangement: 'إلغاء',
  arrangementSaved: 'تم حفظ ترتيب الأصناف',
  arrangeKeyboard: 'لتحريكه بلوحة المفاتيح: اضغط المسافة، ثم الأسهم، ثم المسافة لوضعه أو Escape للتراجع.',
  dragPicked: (name: string) => `التُقط ${name}`,
  dragOver: (name: string, over: string) => `${name} في مكان ${over}`,
  dragDropped: (name: string, over: string) => `وُضع ${name} في مكان ${over}`,
  dragCancelled: (name: string) => `أُلغي تحريك ${name}`,
  // The cart
  currentOrder: 'فاتورة البيع الحالية',
  clearCart: 'إفراغ',
  emptyCartTitle: 'السلة فارغة',
  emptyCartHint: 'امسح باركود الصنف أو انقر على المنتجات لإضافتها للفاتورة',
  // Held carts
  heldOrders: 'الفواتير المعلقة',
  resumeOrder: 'استرجاع',
  deleteHeldCart: 'حذف الفاتورة المعلقة',
  heldLabel: (count: number) => `سلة معلقة (${count} أصناف)`,
  heldDone: 'تم تعليق الفاتورة بنجاح',
  heldUnreadable: 'تعذر قراءة الفاتورة المعلقة',
  // A Latin code or a typed label inside Arabic is isolated (FSI/PDI) so it is not reordered.
  replaceCartTitle: 'استبدال السلة الحالية؟',
  replaceCartMessage: 'السلة الحالية ستُستبدل بالفاتورة المعلقة.',
  replaceCartConfirm: 'استبدال السلة',
  deleteHeldCartTitle: (label: string) => `حذف "⁨${label}⁩" نهائياً؟`,
  // The customer of a tax invoice
  selectCustomer: 'اختر العميل (منشأة B2B)',
  companyNameAr: 'اسم المنشأة (عربي)',
  vatNumber: 'الرقم الضريبي (15 خانة)',
  cancel: 'إلغاء',
  save: 'حفظ',
  needB2bCustomer: 'يرجى اختيار عميل مسجل لإصدار الفاتورة الضريبية B2B',
  invalidBuyerVat: 'الفاتورة الضريبية تتطلب رقماً ضريبياً صحيحاً للعميل (15 رقماً يبدأ وينتهي بـ 3)',
  // Payment and totals
  cashPaid: 'المبلغ النقدي المدفوع',
  cashPaidHint: 'في الدفع المقسّم: اكتب هنا الجزء النقدي، والباقي شبكة',
  changeDue: 'المتبقي للعميل',
  vatAmount: 'ضريبة القيمة المضافة (15%)',
  // The order type and the payment buttons (owner, 2026-12-15)
  orderType: 'نوع الطلب',
  chooseOrderType: 'اختر نوع الطلب: محلي أو سفري',
  payButtons: 'إتمام البيع وطباعة الفاتورة حسب طريقة الدفع',
  payCash: 'دفع نقدي',
  payCard: 'دفع شبكة',
  paySplit: 'مقسّم',
  splitNeedsCash: 'في الدفع المقسّم اكتب الجزء النقدي في "المبلغ النقدي المدفوع"، أكبر من 0 وأقل من الإجمالي، والباقي يُدفع شبكة',
};

const en: typeof ar = {
  // The catalog
  barcodePlaceholder: 'Scan barcode or enter SKU then press Enter...',
  allCategories: 'All',
  addByBarcode: 'Add SKU',
  stockLabel: 'Stock',
  noMatches: 'No matching products found',
  barcodeNotFound: (code) => `Barcode not found: ${code}`,
  itemOutOfStock: (name) => `"${name}" is out of stock`,
  maxStock: (qty) => `Maximum available stock is ${qty}`,
  onlyInStock: (qty) => `Only ${qty} available in stock`,
  // Sell-only fullscreen
  exitFullscreenTitle: 'Show navigation & header (Esc)',
  enterFullscreenTitle: 'Sell-only fullscreen mode',
  exitFullscreen: 'Exit Fullscreen',
  enterFullscreen: 'Sell Fullscreen',
  // The arrange mode (owner, 2026-12-12)
  arrangeProducts: 'Arrange products',
  arrangeTitle: 'Arranging the products',
  arrangeHint: 'Press and hold a product or a category, then drag it into place. Tapping here adds nothing to the cart; once saved, every device shows the new order.',
  arrangeLoading: 'Opening the arrangement...',
  saveArrangement: 'Save order',
  cancelArrangement: 'Cancel',
  arrangementSaved: 'Product order saved',
  arrangeKeyboard: 'To move it with the keyboard: press Space, then the arrow keys, then Space to drop it or Escape to cancel.',
  dragPicked: (name) => `Picked up ${name}`,
  dragOver: (name, over) => `${name} over ${over}`,
  dragDropped: (name, over) => `Dropped ${name} in the place of ${over}`,
  dragCancelled: (name) => `Moving ${name} was cancelled`,
  // The cart
  currentOrder: 'Current Sale Invoice',
  clearCart: 'Clear',
  emptyCartTitle: 'Cart is empty',
  emptyCartHint: 'Scan a barcode or click any product card to add it to the invoice',
  // Held carts
  heldOrders: 'Held Carts',
  resumeOrder: 'Resume',
  deleteHeldCart: 'Delete held order',
  heldLabel: (count) => `Held Order (${count} items)`,
  heldDone: 'Order placed on hold',
  heldUnreadable: 'This held order could not be read',
  replaceCartTitle: 'Replace the current cart?',
  replaceCartMessage: 'The current cart will be replaced by the held order.',
  replaceCartConfirm: 'Replace cart',
  deleteHeldCartTitle: (label) => `Delete "${label}" permanently?`,
  // The customer of a tax invoice
  selectCustomer: 'Select B2B Customer',
  companyNameAr: 'Company Name (AR)',
  vatNumber: 'VAT Number (15 digits)',
  cancel: 'Cancel',
  save: 'Save',
  needB2bCustomer: 'Select a B2B customer for a Standard Tax Invoice',
  invalidBuyerVat: 'A tax invoice requires the customer to have a valid 15-digit VAT number (starting and ending with 3)',
  // Payment and totals
  cashPaid: 'Cash Tendered',
  cashPaidHint: 'Split payment: type the cash part here; the rest goes on card',
  changeDue: 'Change Due',
  vatAmount: 'VAT (15%)',
  // The order type and the payment buttons (owner, 2026-12-15)
  orderType: 'Order type',
  chooseOrderType: 'Choose the order type: dine-in or takeaway',
  payButtons: 'Complete the sale and print the receipt by payment method',
  payCash: 'Pay Cash',
  payCard: 'Pay Card',
  paySplit: 'Split',
  splitNeedsCash: 'For a split payment, type the cash part in "Cash Tendered", above 0 and below the total; the rest is paid by card',
};

export const posMessages = { ar, en };

export type PosWords = typeof ar;
