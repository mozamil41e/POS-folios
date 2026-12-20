import type { Language } from '../shared/types';

/** An ingredient a production batch is short of, or would take part of a piece of (stage B). */
export interface IngredientNeed {
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  unit_en: string;
  needed: number;
  available?: number;
}

/**
 * Turns the server's stable error codes into messages for the user (R1.10).
 * The server answers in English with a `code` (and `field`/`reason` for
 * invalid input); the client chooses the language. Unknown codes fall back to
 * the server's own message.
 */
export interface ApiErrorBody {
  error?: string;
  code?: string;
  field?: string;
  reason?: string;
  available?: number;
  /** The product short of stock, when the server names it (a purchase void, 2026-12-12). */
  sku?: string;
  /** Products still in a category that cannot be deleted. */
  count?: number;
  /** The 1-based line of a purchase or sale with a problem (R2.4b). */
  line?: number;
  /** The credit note that already reverses an invoice (R2.4b). */
  credit_note_number?: string;
  /** The highest total allowed for a line or a document (AMOUNT_TOO_LARGE, R3.3). */
  max?: number;
  /** When a refused request may be sent again (RATE_LIMITED, LOGIN_LOCKED). */
  retryAfterSeconds?: number;
  /** Every ingredient short for a production batch (PRODUCTION_SHORTAGE). */
  shortages?: IngredientNeed[];
  /** Ingredients a batch would take part of a piece of (PRODUCTION_PART_OF_PIECE). */
  parts?: IngredientNeed[];
  /** The shift still open when another is opened (SHIFT_ALREADY_OPEN, 2026-12-16). */
  shift_number?: string;
}

type Bilingual = { ar: string; en: string };

const FIELD_LABELS: Record<string, Bilingual> = {
  image: { ar: 'الشعار', en: 'Logo' },
  sku: { ar: 'الباركود / SKU', en: 'SKU / barcode' },
  name_ar: { ar: 'الاسم بالعربية', en: 'Arabic name' },
  name_en: { ar: 'الاسم بالإنجليزية', en: 'English name' },
  category_ar: { ar: 'الفئة بالعربية', en: 'Arabic category' },
  category_en: { ar: 'الفئة بالإنجليزية', en: 'English category' },
  unit_ar: { ar: 'الوحدة بالعربية', en: 'Arabic unit' },
  unit_en: { ar: 'الوحدة بالإنجليزية', en: 'English unit' },
  cost_price: { ar: 'سعر التكلفة', en: 'Cost price' },
  sell_price: { ar: 'سعر البيع', en: 'Selling price' },
  tax_rate: { ar: 'نسبة الضريبة', en: 'VAT rate' },
  tax_category: { ar: 'فئة الضريبة', en: 'VAT category' },
  stock_qty: { ar: 'الكمية الافتتاحية', en: 'Opening stock' },
  min_stock_alert: { ar: 'حد التنبيه', en: 'Low-stock alert' },
  kind: { ar: 'نوع الصنف', en: 'Kind' },
  from: { ar: 'من تاريخ', en: 'From' },
  to: { ar: 'إلى تاريخ', en: 'To' },
  expiry_date: { ar: 'تاريخ الانتهاء', en: 'Expiry date' },
  vat_number: { ar: 'الرقم الضريبي', en: 'VAT number' },
  cr_number: { ar: 'السجل التجاري', en: 'CR number' },
  phone: { ar: 'رقم الجوال', en: 'Phone' },
  email: { ar: 'البريد الإلكتروني', en: 'Email' },
  full_name: { ar: 'الاسم الكامل', en: 'Full name' },
  role_id: { ar: 'الدور الوظيفي', en: 'Role' },
  street_ar: { ar: 'الشارع', en: 'Street' },
  building_no: { ar: 'رقم المبنى', en: 'Building number' },
  city_ar: { ar: 'المدينة', en: 'City' },
  postal_code: { ar: 'الرمز البريدي', en: 'Postal code' },
  public_base_url: { ar: 'رابط الفاتورة العامة', en: 'Public invoice link' },
  thermal_width_mm: { ar: 'عرض ورق الطابعة', en: 'Paper width' },
  auto_print_receipt: { ar: 'الطباعة التلقائية', en: 'Auto print' },
  font_size: { ar: 'حجم الخط', en: 'Font size' },
  table_page_size: { ar: 'عدد صفوف الجدول', en: 'Rows per page' },
  address_ar: { ar: 'العنوان', en: 'Address' },
  type: { ar: 'نوع الحركة', en: 'Movement type' },
  qty: { ar: 'الكمية', en: 'Quantity' },
  notes: { ar: 'الملاحظات', en: 'Notes' },
  reference_no: { ar: 'رقم المرجع', en: 'Reference' },
  category_id: { ar: 'التصنيف', en: 'Category' },
  ids: { ar: 'ترتيب التصنيفات', en: 'Category order' },
  supplier_id: { ar: 'المورد', en: 'Supplier' },
  items: { ar: 'بنود الفاتورة', en: 'Invoice lines' },
  payment_status: { ar: 'حالة الدفع', en: 'Payment status' },
  paid_amount: { ar: 'المبلغ المدفوع', en: 'Amount paid' },
  amount: { ar: 'المبلغ', en: 'Amount' },
  product_id: { ar: 'الصنف', en: 'Product' },
  unit_cost: { ar: 'سعر الوحدة', en: 'Unit cost' },
  party_name: { ar: 'اسم الطرف أو البيان', en: 'Party or description' },
  voucher_date: { ar: 'تاريخ السند', en: 'Voucher date' },
  voucher_type: { ar: 'نوع السند', en: 'Voucher type' },
  payment_channel: { ar: 'طريقة الدفع', en: 'Payment channel' },
  category: { ar: 'التصنيف', en: 'Category' },
  reason: { ar: 'السبب', en: 'Reason' },
  discount_total: { ar: 'الخصم', en: 'Discount' },
  discount: { ar: 'الخصم', en: 'Discount' },
  cash_amount: { ar: 'المبلغ النقدي', en: 'Cash amount' },
  payment_method: { ar: 'طريقة الدفع', en: 'Payment method' },
  invoice_subtype: { ar: 'نوع الفاتورة', en: 'Invoice type' },
  label: { ar: 'اسم الطلب المعلق', en: 'Held order name' },
  description_ar: { ar: 'الوصف بالعربية', en: 'Arabic description' },
  description_en: { ar: 'الوصف بالإنجليزية', en: 'English description' },
  // Units of measure (owner, 2026-12-13, stage A).
  base_unit_id: { ar: 'الوحدة الأساسية', en: 'Base unit' },
  purchase_units: { ar: 'وحدات الشراء', en: 'Purchase units' },
  unit_id: { ar: 'وحدة الشراء', en: 'Purchase unit' },
  actual_qty: { ar: 'الوزن أو الحجم الفعلي', en: 'Actual weight or volume' },
  actual_unit_id: { ar: 'وحدة الوزن أو الحجم الفعلي', en: 'Unit of the actual weight or volume' },
  dimension: { ar: 'نوع الوحدة', en: 'Unit type' },
  base_size: { ar: 'حجم الوحدة', en: 'Unit size' },
  // Recipes and production (owner, 2026-12-13, stage B).
  yield_qty: { ar: 'عدد الوحدات الناتجة من الوصفة', en: 'Recipe yield' },
  lines: { ar: 'مكونات الوصفة', en: 'Recipe ingredients' },
};

/** One entry of a product's purchase units, as the server names it: purchase_units.2.factor. */
const PURCHASE_UNIT_PARTS: Record<string, Bilingual> = {
  unit_id: { ar: 'الوحدة', en: 'unit' },
  factor: { ar: 'المعامل', en: 'factor' },
};

/** One line of a recipe, as the server names it: lines.0.qty (stage B). */
const RECIPE_LINE_PARTS: Record<string, Bilingual> = {
  component_id: { ar: 'المكوّن', en: 'ingredient' },
  qty: { ar: 'الكمية', en: 'quantity' },
  unit_id: { ar: 'الوحدة', en: 'unit' },
};

function fieldLabel(field: string | undefined): Bilingual | undefined {
  if (!field) return undefined;
  const line = /^lines\.(\d+)\.(\w+)$/.exec(field);
  if (line) {
    const part = RECIPE_LINE_PARTS[line[2]];
    const n = Number(line[1]) + 1;
    if (!part) return FIELD_LABELS.lines;
    return { ar: `سطر المكوّن ${n} - ${part.ar}`, en: `Ingredient line ${n} ${part.en}` };
  }
  const entry = /^purchase_units\.(\d+)\.(\w+)$/.exec(field);
  if (!entry) return FIELD_LABELS[field];
  const part = PURCHASE_UNIT_PARTS[entry[2]];
  if (!part) return FIELD_LABELS.purchase_units;
  const n = Number(entry[1]) + 1;
  return { ar: `وحدة الشراء ${n} - ${part.ar}`, en: `Purchase unit ${n} ${part.en}` };
}

const REASONS: Record<string, Bilingual> = {
  REQUIRED: { ar: 'مطلوب', en: 'is required' },
  TOO_SHORT: { ar: 'أقصر من المسموح', en: 'is too short' },
  TOO_LONG: { ar: 'أطول من المسموح', en: 'is too long' },
  INVALID_NUMBER: { ar: 'يجب أن يكون رقماً', en: 'must be a number' },
  NOT_INTEGER: { ar: 'يجب أن يكون عدداً صحيحاً', en: 'must be a whole number' },
  MUST_BE_POSITIVE: { ar: 'يجب أن يكون أكبر من صفر', en: 'must be greater than 0' },
  MUST_NOT_BE_NEGATIVE: { ar: 'لا يمكن أن يكون سالباً', en: 'cannot be negative' },
  TOO_LARGE: { ar: 'أكبر من المسموح', en: 'is too large' },
  INVALID_TAX: { ar: 'المسموح 15% (S) أو 0% (Z أو E) فقط', en: 'must be 15% (S) or 0% (Z or E)' },
  INVALID_VAT: {
    ar: 'يجب أن يكون 15 رقماً يبدأ وينتهي بالرقم 3',
    en: 'must be 15 digits starting and ending with 3',
  },
  INVALID_EMAIL: { ar: 'صيغة البريد غير صحيحة، مثل name@example.com', en: 'is not a valid email address, e.g. name@example.com' },
  // The owner's formats of 2026-12-06 (shared/validation.ts).
  INVALID_PHONE: { ar: 'أرقام فقط، من 9 إلى 10 خانات', en: 'must be 9 to 10 digits' },
  ARABIC_REQUIRED: { ar: 'يجب أن يحتوي على حروف عربية', en: 'must contain Arabic letters' },
  ARABIC_NOT_ALLOWED: { ar: 'بالحروف الإنجليزية فقط، دون حروف عربية', en: 'must not contain Arabic letters' },
  INVALID_CR: { ar: 'يجب أن يكون 10 أرقام', en: 'must be 10 digits' },
  INVALID_BUILDING_NO: { ar: 'يجب أن يكون 4 أرقام', en: 'must be 4 digits' },
  INVALID_POSTAL_CODE: { ar: 'يجب أن يكون 5 أرقام', en: 'must be 5 digits' },
  INVALID_SKU: { ar: 'دون مسافات ودون حروف عربية', en: 'must have no spaces and no Arabic letters' },
  INVALID_DATE: { ar: 'تاريخ غير صحيح', en: 'is not a valid date' },
  INVALID_CHOICE: { ar: 'قيمة غير مسموحة', en: 'is not an allowed value' },
  NOT_FOUND: { ar: 'غير موجود', en: 'was not found' },
  DUPLICATE_IN_FILE: { ar: 'مكرر في نفس الملف', en: 'appears twice in the file' },
  ALREADY_EXISTS: { ar: 'موجود مسبقاً في النظام', en: 'already exists in the system' },
  FUTURE_DATE: { ar: 'لا يمكن أن يكون بعد اليوم', en: 'cannot be after today' },
  NOT_STOCKED: { ar: 'الطبق لا يحمل رصيداً في المخزون', en: 'a dish holds no stock' },
  INVALID_URL: { ar: 'رابط غير صحيح، يبدأ بـ https:// أو http://', en: 'must be a link starting with https:// or http://' },
  // Units of measure (owner, 2026-12-13, stage A).
  TOO_MANY_DECIMALS: { ar: 'ثلاث خانات عشرية على الأكثر', en: 'can have at most 3 decimals' },
  DUPLICATE: { ar: 'مكرر', en: 'is listed twice' },
  IS_BASE_UNIT: { ar: 'هي الوحدة الأساسية نفسها، فلا تُضاف وحدة شراء', en: 'is the base unit itself, not a purchase unit' },
  FACTOR_REQUIRED: {
    ar: 'اكتب كم وحدة أساسية فيها، أو اجعلها بالوزن الفعلي عند الاستلام',
    en: 'needs how many base units it holds, or to be weighed on receipt',
  },
  UNIT_NOT_ALLOWED: { ar: 'ليست من وحدات شراء هذا الصنف', en: "is not one of this product's purchase units" },
  UNIT_INCOMPATIBLE: { ar: 'لا تتحول إلى وحدة الصنف الأساسية', en: "does not convert to the product's base unit" },
  ACTUAL_QTY_REQUIRED: { ar: 'مطلوب: هذه الوحدة تُستلم بالوزن الفعلي', en: 'is required: this unit is weighed on receipt' },
  // Recipes and production (owner, 2026-12-13, stage B).
  NOT_PURCHASABLE: { ar: 'صنف محضّر: يزيد رصيده بالإنتاج ولا يُشترى', en: 'is a prepared product: production adds it, it is never bought' },
  SELF_REFERENCE: { ar: 'لا يكون الصنف مكوّناً في وصفته هو', en: 'cannot be an ingredient of its own recipe' },
};

/** "⁨TEA-1⁩ لحم: المطلوب 2400 جم، المتوفر 1500 جم": one ingredient of a refused batch. */
function needText(need: IngredientNeed, lang: Language): string {
  const isAr = lang === 'ar';
  const unit = isAr ? need.unit_ar : need.unit_en || need.unit_ar;
  const name = isAr ? need.name_ar : need.name_en || need.name_ar;
  // Latin digits, as the screens write quantities and amounts.
  const number = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });
  const needed = `${number(need.needed)} ${unit}`.trim();
  if (typeof need.available !== 'number') return isAr ? `⁨${need.sku}⁩ ${name}: ${needed}` : `${name} (${need.sku}): ${needed}`;
  const available = `${number(need.available)} ${unit}`.trim();
  return isAr
    ? `⁨${need.sku}⁩ ${name}: المطلوب ${needed}، المتوفر ${available}`
    : `${name} (${need.sku}): needs ${needed}, ${available} in stock`;
}

/** The ingredients an error lists, each on its own line, or none. */
function needsOf(list: unknown): IngredientNeed[] {
  return Array.isArray(list) ? (list as IngredientNeed[]).filter((n) => n && typeof n.sku === 'string') : [];
}

/** The Arabic or English text of a validation reason (also used by the import preview). */
export function reasonText(reason: string, lang: Language): string {
  const text = REASONS[reason];
  if (!text) return reason;
  return lang === 'ar' ? text.ar : text.en;
}

export function describeApiError(body: ApiErrorBody | null | undefined, lang: Language): string | null {
  if (!body?.code) return null;
  const isAr = lang === 'ar';

  switch (body.code) {
    case 'VALIDATION_FAILED': {
      const label = fieldLabel(body.field);
      const reason = body.reason ? REASONS[body.reason] : undefined;
      if (!label || !reason) return null;
      return isAr ? `${label.ar}: ${reason.ar}` : `${label.en} ${reason.en}`;
    }
    case 'SKU_EXISTS':
      return isAr ? 'هذا الباركود مستخدم لصنف آخر' : 'This SKU / barcode is already used by another product';
    case 'CATEGORY_EXISTS':
      return isAr ? 'يوجد تصنيف بهذا الاسم' : 'A category with this name already exists';
    // Units of measure (owner, 2026-12-13, stage A).
    case 'UNIT_NOT_FOUND':
      return isAr ? 'الوحدة غير موجودة' : 'Unit not found';
    case 'UNIT_EXISTS':
      return isAr ? 'توجد وحدة بهذا الاسم' : 'A unit with this name already exists';
    case 'PRODUCT_UNIT_LOCKED':
      return isAr
        ? 'على هذا الصنف حركات مسجّلة، فلا تتغير وحدته الأساسية. عطّله وأضفه من جديد بالوحدة الصحيحة'
        : 'This product has records, so its base unit cannot change. Disable it and add it again in the right unit';
    case 'CATEGORY_IN_USE':
      return typeof body.count === 'number'
        ? isAr
          ? `لا يمكن حذف التصنيف: عليه ${body.count} صنف. انقلها إلى تصنيف آخر أولاً`
          : `Cannot delete: ${body.count} product(s) still use this category. Move them first`
        : null;
    case 'IMPORT_INVALID':
      return isAr
        ? 'الملف فيه أخطاء، لم يُستورد أي صنف. راجع المعاينة وصحّح الملف'
        : 'The file has problems; nothing was imported. Check the preview and fix the file';
    // Customers and suppliers (R2.4b); CUSTOMER_NOT_FOUND also comes from the checkout.
    // Sales (R2.4b; the codes are those of R1.5–R1.11)
    // R3.3 (owner's option a): one line or one document above 10,000,000 SAR.
    case 'AMOUNT_TOO_LARGE': {
      const max = typeof body.max === 'number' ? body.max.toLocaleString(isAr ? 'ar-SA' : 'en-US') : '10,000,000';
      if (typeof body.line === 'number') {
        return isAr
          ? `البند ${body.line}: إجمالي البند أكبر من الحد المسموح (${max} ر.س)`
          : `Line ${body.line}: the line total is above the limit (${max} SAR)`;
      }
      return isAr ? `إجمالي المستند أكبر من الحد المسموح (${max} ر.س)` : `The document total is above the limit (${max} SAR)`;
    }
    case 'INVALID_SPLIT':
      return isAr
        ? 'الدفع المقسّم يحتاج جزءاً نقدياً أكبر من صفر وأقل من الإجمالي. إن كان المبلغ كله نقداً أو كله شبكة فاختر نقدي أو شبكة'
        : 'A split payment needs a cash part above 0 and below the total. If it is all cash or all card, choose cash or card';
    case 'INVALID_QTY': {
      const reason = body.reason ? REASONS[body.reason] : undefined;
      if (typeof body.line !== 'number' || !reason) return null;
      return isAr ? `البند ${body.line} - الكمية: ${reason.ar}` : `Line ${body.line}: Quantity ${reason.en}`;
    }
    // Shifts (owner, 2026-12-16): nothing is sold or returned without an open shift.
    case 'SHIFT_REQUIRED':
      return isAr ? 'افتح وردية من شاشة الكاشير أولاً: لا بيع ولا مرتجع بلا وردية مفتوحة' : 'Open a shift from the till first: nothing is sold or returned without one';
    // The midnight close (owner, 2026-12-20): the shift opened yesterday takes no sale until it is closed.
    case 'SHIFT_EXPIRED':
      return typeof body.shift_number === 'string'
        ? isAr
          ? `انتهى يوم الوردية ${body.shift_number} عند منتصف الليل: أغلقها وافتح وردية جديدة`
          : `Shift ${body.shift_number} ended at midnight: close it and open a new one`
        : isAr
          ? 'انتهى يوم الوردية عند منتصف الليل: أغلقها وافتح وردية جديدة'
          : 'The shift ended at midnight: close it and open a new one';
    case 'SHIFT_ALREADY_OPEN':
      return typeof body.shift_number === 'string'
        ? isAr
          ? `الوردية ${body.shift_number} ما زالت مفتوحة: أغلقها أولاً`
          : `Shift ${body.shift_number} is still open: close it first`
        : isAr
          ? 'توجد وردية مفتوحة: أغلقها أولاً'
          : 'A shift is still open: close it first';
    case 'SHIFT_CLOSED':
      return isAr ? 'هذه الوردية مغلقة، ولا تتغير أرقامها' : 'This shift is closed; its figures do not change';
    case 'SHIFT_NOT_FOUND':
      return isAr ? 'الوردية غير موجودة' : 'Shift not found';
    case 'DISCOUNT_NOT_ALLOWED':
      return isAr ? 'ليست لديك صلاحية الخصم' : 'You are not allowed to give discounts';
    case 'INVALID_DOCUMENT_TYPE':
      return isAr ? 'لا تُصدر هنا إلا فواتير البيع' : 'Only sales invoices can be issued here';
    case 'CUSTOMER_REQUIRED':
      return isAr ? 'الفاتورة الضريبية تحتاج عميلاً مسجلاً' : 'A tax invoice needs a registered customer';
    case 'CUSTOMER_VAT_INVALID':
      return isAr
        ? 'الفاتورة الضريبية تتطلب رقماً ضريبياً صحيحاً للعميل (15 رقماً يبدأ وينتهي بـ 3)'
        : 'A tax invoice needs the customer to have a valid 15-digit VAT number';
    case 'INVOICE_NOT_FOUND':
      return isAr ? 'الفاتورة الأصلية غير موجودة' : 'Original invoice not found';
    case 'NOT_A_SALES_INVOICE':
      return isAr ? 'الإشعار الدائن يصدر لفاتورة بيع فقط' : 'A credit note can only be issued for a sales invoice';
    case 'ALREADY_RETURNED':
      return body.credit_note_number
        ? isAr
          ? `هذه الفاتورة مرتجعة مسبقاً بالإشعار ${body.credit_note_number}`
          : `This invoice was already returned by ${body.credit_note_number}`
        : null;
    // Cash vouchers (R1.8 codes, Arabic texts since R2.4b)
    case 'VOID_REASON_REQUIRED':
      return isAr ? 'اكتب سبب الإلغاء (من 3 إلى 300 حرف)' : 'Enter a reason for voiding (3 to 300 characters)';
    case 'ALREADY_VOID':
      return isAr ? 'هذا السند ملغى مسبقاً' : 'This voucher is already void';
    case 'PURCHASE_VOID':
      return isAr ? 'فاتورة الشراء هذه ملغاة: لا تُسدَّد ولا تُلغى مرة أخرى' : 'This purchase invoice is void: it takes no payment and cannot be voided again';
    case 'VOUCHER_DELETE_NOT_ALLOWED':
      return isAr ? 'لا تُحذف السندات. ألغِ السند مع ذكر السبب' : 'Vouchers cannot be deleted. Void it with a reason';
    case 'NOT_FOUND':
      return isAr ? 'العنصر المطلوب غير موجود' : 'The requested item was not found';
    // Backups (R8.6)
    case 'BACKUP_IN_PROGRESS':
      return isAr ? 'يجري تجهيز نسخة احتياطية الآن. انتظر قليلاً ثم حاول مرة أخرى' : 'A backup is being made. Wait a moment and try again';
    // Too many requests from this network (the sign-in screen shows its own countdown).
    case 'RATE_LIMITED': {
      const minutes = Math.max(1, Math.ceil((Number(body.retryAfterSeconds) || 60) / 60));
      const inArabic = minutes === 1 ? 'دقيقة' : minutes === 2 ? 'دقيقتين' : minutes <= 10 ? `${minutes} دقائق` : `${minutes} دقيقة`;
      return isAr ? `طلبات كثيرة في وقت قصير. حاول مرة أخرى بعد ${inArabic}` : `Too many requests in a short time. Try again in ${minutes} min`;
    }
    // Purchases (R2.4b): the line number and the field of the problem.
    case 'INVALID_PURCHASE_LINE': {
      const label = fieldLabel(body.field);
      const reason = body.reason ? REASONS[body.reason] : undefined;
      if (typeof body.line !== 'number' || !label || !reason) return null;
      return isAr ? `البند ${body.line} - ${label.ar}: ${reason.ar}` : `Line ${body.line}: ${label.en} ${reason.en}`;
    }
    case 'PRODUCT_NOT_FOUND':
      if (typeof body.line === 'number') {
        return isAr
          ? `البند ${body.line}: الصنف غير موجود أو موقوف`
          : `Line ${body.line}: the product does not exist or is inactive`;
      }
      return isAr ? 'الصنف غير موجود أو موقوف' : 'The product does not exist or is inactive';
    // Product kinds (owner, 2026-12-01)
    case 'PRODUCT_NOT_SELLABLE':
      return isAr ? 'هذه مادة خام: تُشترى وتُجرد ولا تُباع' : 'This is a raw material: it is bought and counted, never sold';
    case 'PRODUCT_NOT_STOCKED': {
      const text = isAr ? 'هذا طبق لا يحمل رصيداً: لا يُشترى ولا تُسجَّل له حركة مخزون' : 'This is a dish and holds no stock: it is never bought or moved in stock';
      if (typeof body.line !== 'number') return text;
      return isAr ? `البند ${body.line}: ${text}` : `Line ${body.line}: ${text}`;
    }
    case 'PURCHASE_NOT_FOUND':
      return isAr ? 'فاتورة الشراء غير موجودة' : 'Purchase invoice not found';
    // Recipes and production (owner, 2026-12-13, stage B).
    case 'PRODUCT_NOT_PURCHASABLE': {
      const text = isAr ? 'هذا صنف محضّر: يزيد رصيده بالإنتاج ولا يُشترى' : 'This is a prepared product: production adds it, it is never bought';
      if (typeof body.line !== 'number') return text;
      return isAr ? `البند ${body.line}: ${text}` : `Line ${body.line}: ${text}`;
    }
    case 'PRODUCT_IN_RECIPE':
      return isAr
        ? 'هذا الصنف مكوّن في وصفة صنف محضّر، فلا يُحذف. احذفه من الوصفة أولاً أو عطّله'
        : 'This product is an ingredient of a recipe and cannot be deleted. Take it out of the recipe first, or disable it';
    case 'PRODUCT_NOT_PREPARED':
      return isAr ? 'الوصفات والإنتاج للأصناف المحضّرة فقط' : 'Recipes and production are for prepared products only';
    case 'RECIPE_REQUIRED':
      return isAr ? 'هذا الصنف ليست له وصفة بعد. اكتب وصفته أولاً من تبويب الوصفات' : 'This product has no recipe yet. Write it first in the recipes tab';
    case 'PRODUCTION_SHORTAGE': {
      const list = needsOf(body.shortages).map((n) => needText(n, lang));
      const head = isAr ? 'لا تكفي المواد لهذه الدفعة، ولم يُخصم شيء' : 'Not enough ingredients for this batch; nothing was taken';
      return list.length > 0 ? `${head}:\n${list.join('\n')}` : head;
    }
    case 'PRODUCTION_PART_OF_PIECE': {
      const list = needsOf(body.parts).map((n) => needText(n, lang));
      const head = isAr
        ? 'هذه الكمية تحتاج جزءاً من مكوّن يُعدّ بالحبة. اختر كمية تأخذ حبات كاملة'
        : 'This quantity needs part of an ingredient counted in pieces. Choose a quantity that takes whole ones';
      return list.length > 0 ? `${head}:\n${list.join('\n')}` : head;
    }
    case 'PRODUCTION_BATCH_NOT_FOUND':
      return isAr ? 'دفعة الإنتاج غير موجودة' : 'Production batch not found';
    case 'PRODUCTION_VOID':
      return isAr ? 'دفعة الإنتاج هذه ملغاة مسبقاً' : 'This production batch is already void';
    case 'CUSTOMER_NOT_FOUND':
      return isAr ? 'العميل غير موجود' : 'Customer not found';
    case 'SUPPLIER_NOT_FOUND':
      return isAr ? 'المورد غير موجود' : 'Supplier not found';
    // Users and roles (R2.4b)
    case 'PASSWORD_TOO_SHORT':
      return isAr ? 'كلمة المرور يجب أن تكون من 8 إلى 128 حرفاً' : 'The password must be 8 to 128 characters long';
    case 'EMAIL_EXISTS':
      return isAr ? 'هذا البريد مستخدم لحساب آخر' : 'This email is already used by another account';
    case 'USER_NOT_FOUND':
      return isAr ? 'المستخدم غير موجود، ربما حُذف' : 'User not found; it may have been deleted';
    case 'CANNOT_DEACTIVATE_SELF':
      return isAr ? 'لا يمكنك إيقاف حسابك أنت' : 'You cannot deactivate your own account';
    case 'CANNOT_DELETE_SELF':
      return isAr ? 'لا يمكنك حذف حسابك أنت' : 'You cannot delete your own account';
    case 'PRODUCT_ORDER_STALE':
      return isAr
        ? 'تغيّرت الأصناف أثناء الترتيب (أُضيف صنف أو عُطّل). أعد فتح الترتيب وحاول مرة أخرى'
        : 'The products changed while you were arranging them (one was added or disabled). Open the arrangement again and retry';
    case 'PRODUCT_HAS_RECORDS':
      return isAr
        ? 'على هذا الصنف مبيعات أو مشتريات أو حركات مخزون، فلا يُحذف. عطّله بدلاً من ذلك'
        : 'This product has sales, purchases or stock movements and cannot be deleted. Disable it instead';
    case 'USER_HAS_RECORDS':
      return isAr
        ? 'لهذا المستخدم مستندات أو عمليات مسجّلة، فلا يمكن حذفه. عطّله بدلاً من ذلك'
        : 'This user has documents or changes on record and cannot be deleted. Deactivate the account instead';
    case 'LAST_ADMIN':
      return isAr
        ? 'لا يمكن تنزيل أو إيقاف آخر مدير للمستخدمين. امنح الصلاحية لحساب آخر أولاً'
        : 'You cannot demote or deactivate the last user administrator. Give another account the permission first';
    case 'ROLE_NOT_FOUND':
      return isAr ? 'الدور غير موجود، ربما حُذف' : 'Role not found; it may have been deleted';
    case 'SYSTEM_ROLE':
      return isAr ? 'لا يمكن حذف دور مدير النظام' : 'The system administrator role cannot be deleted';
    case 'ROLE_IN_USE':
      return typeof body.count === 'number'
        ? isAr
          ? `لا يمكن حذف الدور: عليه ${body.count} مستخدم. انقلهم إلى دور آخر أولاً`
          : `Cannot delete: ${body.count} user(s) still have this role. Move them first`
        : null;
    case 'INSUFFICIENT_STOCK':
      if (typeof body.available === 'number' && body.sku) {
        return isAr
          ? `المتوفر في المخزون من ⁨${body.sku}⁩ هو ${body.available} فقط`
          : `Only ${body.available} of ${body.sku} left in stock`;
      }
      return typeof body.available === 'number'
        ? isAr
          ? `الكمية أكبر من المتوفر في المخزون (المتاح ${body.available})`
          : `Not enough stock (only ${body.available} available)`
        : null;
    default:
      return null;
  }
}
