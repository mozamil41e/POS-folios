import { WASTE_REASONS } from '../../../shared/constants.ts';
import { ALL_PERMISSION_KEYS, type VisibleDataKey } from '../../../shared/permissions.ts';
import { EMAIL_PATTERN, FULL_NAME_MAX_LENGTH, FULL_NAME_MIN_LENGTH, loginFields, newPasswordField, setupFields } from '../../../shared/schemas/auth.ts';
import { INPUT_LIMITS } from '../../../shared/schemas/common.ts';
import { productFields } from '../../../shared/schemas/inventory.ts';
import { RECIPE_MAX_LINES } from '../../../shared/schemas/production.ts';
import { PAGE_SIZE_DEFAULT, PAGE_SIZE_MAX } from '../../../shared/schemas/pagination.ts';
import { customerFields, supplierFields } from '../../../shared/schemas/parties.ts';
import { PAYMENT_STATUSES, amountFields, headerFields, lineFields } from '../../../shared/schemas/purchases.ts';
import { HELD_LABEL_MAX, INVOICE_SUBTYPES, SALE_ORDER_TYPES, SALE_PAYMENT_METHODS, checkoutFields } from '../../../shared/schemas/sales.ts';
import { FONT_SIZES, TABLE_PAGE_SIZES, THERMAL_WIDTHS, settingsFields } from '../../../shared/schemas/settings.ts';
import { SHIFT_MOVEMENT_KIND_LIST } from '../../../shared/schemas/shifts.ts';
import { ROLE_NAME_MAX_LENGTH, ROLE_NAME_MIN_LENGTH, userFields } from '../../../shared/schemas/users.ts';
import { VOID_REASON_MAX, VOID_REASON_MIN, VOUCHER_CHANNELS, VOUCHER_KINDS, voucherFields } from '../../../shared/schemas/vouchers.ts';
import { DIGIT_LENGTHS, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, PHONE_MAX_DIGITS, PHONE_MIN_DIGITS } from '../../../shared/validation.ts';
import type { PermissionKey } from '../../../shared/types.ts';
import { arrayOf, boolean, enumOf, fromZod, integer, number, object, string, type JsonSchema } from './schema.ts';

/**
 * Every /api/v1 route, documented (R2.5d). The order is also the order in
 * which tests/api/openapi.test.ts runs the examples on an empty database, so
 * the ids in the examples are the real ones (the four default roles are 1–4,
 * the first product is 1, ...). Add a new v1 route here: the tests fail
 * until it is documented and its example works.
 */
export type Access =
  | { kind: 'public' }
  | { kind: 'session' }
  | { kind: 'permission'; permission: PermissionKey }
  | { kind: 'canView'; list: VisibleDataKey };

export interface RouteExample {
  params?: Record<string, number>;
  query?: Record<string, string | number>;
  body?: unknown;
  headers?: Record<string, string>;
  /** The status this example answers with (default: the success status). */
  status?: number;
}

export interface RouteDoc {
  method: 'get' | 'post' | 'patch' | 'put' | 'delete';
  /** Express form: /api/v1/products/:id */
  path: string;
  tag: string;
  summary: string;
  summaryAr: string;
  access: Access;
  paged?: boolean;
  body?: JsonSchema;
  headers?: Array<{ name: string; required: boolean; description: string }>;
  /** The success answer; null when the route only ever answers an error (vouchers DELETE). `file`: a download of that media type (the backup). */
  success: { status: number; data: string; list?: boolean } | { status: number; file: string } | { status: 204 } | null;
  errors?: readonly string[];
  example: RouteExample;
}

const session: Access = { kind: 'session' };
const pub: Access = { kind: 'public' };
const perm = (permission: PermissionKey): Access => ({ kind: 'permission', permission });
const view = (list: VisibleDataKey): Access => ({ kind: 'canView', list });
const VALIDATION = 'VALIDATION_FAILED';
const len = (max: number, min = 0) => (min > 0 ? `${min} to ${max} characters.` : `At most ${max} characters.`);
const notSent = 'Not sent: keeps its current value.';

// ------------------------------------------------------------------- bodies
const vat = '15 digits starting and ending with 3 (KSA VAT number), or empty.';
// The owner's formats (2026-12-06). On a change, a stored value sent back unchanged is
// kept even when it predates them; only a new value must suit.
const kept = 'A stored value sent unchanged is kept.';
const arabic = (rest: string) => `Must contain Arabic letters (English words may be added); ${rest}`;
const english = (rest: string) => `No Arabic letters; ${rest}`;
const digits = (count: number) => `Empty or exactly ${count} digits (Arabic digits are stored as Latin ones). ${kept}`;
const phone = `Empty or ${PHONE_MIN_DIGITS} to ${PHONE_MAX_DIGITS} digits (Arabic digits are stored as Latin ones). ${kept}`;
const email = `Empty or a full address such as name@example.com; ${len(INPUT_LIMITS.email)} ${kept}`;

const setupBody = fromZod(setupFields, {
  required: ['full_name', 'email', 'password'],
  describe: {
    full_name: len(FULL_NAME_MAX_LENGTH, FULL_NAME_MIN_LENGTH),
    email: `A valid address (${EMAIL_PATTERN.source}); ${len(INPUT_LIMITS.email)} Stored in lower case.`,
    password: len(PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH),
  },
  extra: { setup_token: string('The SETUP_TOKEN of the server; required when one is configured (always in production).') },
});

const loginBody = fromZod(loginFields, { required: ['email', 'password'] });

const userBody = (update: boolean) =>
  fromZod(userFields(newPasswordField), {
    required: update ? [] : ['full_name', 'email', 'password', 'role_id'],
    describe: {
      full_name: len(FULL_NAME_MAX_LENGTH, FULL_NAME_MIN_LENGTH),
      email: `A full address such as name@example.com; ${len(INPUT_LIMITS.email)} ${kept}`,
      phone,
      password: update ? `A new password (${len(PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH)}); not sent or empty: unchanged.` : len(PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH),
    },
    extra: {
      role_id: integer('An existing role id.'),
      is_active: boolean('false or 0 deactivate; default active. Deactivation signs the user out.'),
    },
  });

const roleBody = (update: boolean) =>
  object(
    {
      name_ar: string(arabic(len(ROLE_NAME_MAX_LENGTH, ROLE_NAME_MIN_LENGTH))),
      name_en: string(english(`not sent or empty: the Arabic name.${update ? ` ${notSent}` : ''}`)),
      description_ar: string(),
      description_en: string(english('not sent or empty: the Arabic description.')),
      permissions: arrayOf(enumOf(ALL_PERMISSION_KEYS), update ? 'Replaces the permissions; not sent: unchanged. The admin role always has all.' : 'Unknown keys are dropped.'),
    },
    update ? [] : ['name_ar']
  );

const settingsBody = fromZod(settingsFields, {
  describe: {
    public_base_url: `http(s) link for the receipt QR, saved without a trailing slash; ${len(INPUT_LIMITS.url)} ${notSent}`,
    name_ar: arabic(`required (with vat_number); ${len(INPUT_LIMITS.name)} ${kept}`),
    name_en: english(`${len(INPUT_LIMITS.name)} ${kept}`),
    vat_number: '15 digits starting and ending with 3. Required.',
    cr_number: digits(DIGIT_LENGTHS.cr),
    street_ar: len(INPUT_LIMITS.street),
    building_no: digits(DIGIT_LENGTHS.buildingNo),
    city_ar: len(INPUT_LIMITS.city),
    postal_code: digits(DIGIT_LENGTHS.postalCode),
  },
  override: {
    thermal_width_mm: enumOf(THERMAL_WIDTHS, 'Paper width in mm.'),
    auto_print_receipt: enumOf([0, 1, true, false], 'Print the receipt after each sale.'),
    font_size: enumOf(FONT_SIZES),
    table_page_size: enumOf(TABLE_PAGE_SIZES, 'Rows per page in the tables.'),
  },
});

const partyDescriptions = {
  name_ar: arabic(`required; ${len(INPUT_LIMITS.name)} ${kept}`),
  name_en: english(`not sent or empty: the Arabic name. ${len(INPUT_LIMITS.name)} ${kept}`),
  vat_number: `${vat} The same number may appear on several records (branches).`,
  cr_number: digits(DIGIT_LENGTHS.cr),
  phone,
  address_ar: len(INPUT_LIMITS.address),
};
const customerBody = (update: boolean) => fromZod(customerFields, { required: update ? [] : ['name_ar'], describe: partyDescriptions });
const supplierBody = (update: boolean) =>
  fromZod(supplierFields, { required: update ? [] : ['name_ar'], describe: { ...partyDescriptions, email } });

const productBody = (update: boolean) =>
  fromZod(productFields, {
    required: update ? [] : ['sku', 'name_ar', 'sell_price', 'tax_rate'],
    describe: {
      sku: `Barcode / SKU, unique; no spaces and no Arabic letters; ${len(INPUT_LIMITS.sku)} ${kept}`,
      name_ar: arabic(`${len(INPUT_LIMITS.name)} ${kept}`),
      name_en: english(`not sent or empty: the Arabic name. ${len(INPUT_LIMITS.name)} ${kept}`),
      unit_ar: arabic(`Older clients: the unit as text (a standard unit it names, the unit of that name, or a new package unit); base_unit_id wins. Not sent or empty: حبة. ${len(INPUT_LIMITS.unit)} ${kept}`),
      unit_en: english(`not sent or empty: Pcs. ${len(INPUT_LIMITS.unit)} ${kept}`),
      cost_price: `0 to ${INPUT_LIMITS.maxAmount}; hidden from users without cost permission.`,
      sell_price: `Above 0 (0 allowed for a raw material), at most ${INPUT_LIMITS.maxAmount}; VAT included: what the customer pays (VAT is taken out of it at checkout).`,
      min_stock_alert: 'Whole number, in the base unit.',
      expiry_date: 'YYYY-MM-DD or null.',
    },
    override: { tax_rate: enumOf([15, 0], 'VAT in percent: 15 or 0.') },
    extra: {
      kind: enumOf(
        ['stocked', 'dish', 'raw'],
        'stocked (the default): sold, holds stock. dish: sold, holds no stock (never bought or moved). raw: bought and counted, never sold. Not sent on a change: kept.'
      ),
      ...(update
        ? {}
        : {
            stock_qty: number(
              'Opening stock in the base unit (recorded as a movement): whole for pieces and packages, up to 3 decimals for a weight or a volume; later changes only through stock movements. None for a dish.'
            ),
          }),
      base_unit_id: integer(
        'The unit its stock is kept in (GET /api/v1/units); unit_ar / unit_en become its names. Changes only while the product has no sale, purchase or movement (409 PRODUCT_UNIT_LOCKED). Not sent on a change: kept.'
      ),
      purchase_units: arrayOf(
        object(
          {
            unit_id: integer('A unit other than the base unit.'),
            factor: number('Base units in one (a carton of 36 pieces: 36). Ignored for a unit of the same fixed dimension (kg for g: 1000).'),
            weighed: boolean('true: no fixed factor, the actual quantity (a carton of meat\'s weight) is entered on every receipt.'),
            is_default: boolean('The purchase form starts on it; at most one.'),
          },
          ['unit_id']
        ),
        'The other units it is bought in; a unit with no fixed conversion needs a factor or weighed (FACTOR_REQUIRED). Replaces the stored ones; not sent: kept. None for a dish.'
      ),
      category_id: integer('An existing category; or send category_ar to find or create one by name.'),
      category_ar: string(arabic(len(INPUT_LIMITS.category))),
      category_en: string(english(len(INPUT_LIMITS.category))),
    },
  });

const unitBody = (update: boolean) =>
  object(
    {
      name_ar: string(arabic(`unique; ${len(INPUT_LIMITS.unit)} ${kept}`)),
      name_en: string(english(`${len(INPUT_LIMITS.unit)} ${kept}`)),
      ...(update
        ? {}
        : {
            dimension: enumOf(['count', 'mass', 'volume', 'package'], 'count, mass and volume units convert by their size; a package\'s content is set per product.'),
            base_size: number('Not for a package: its size in the smallest unit of its kind (a dozen: 12 pieces; a tonne: 1000000 g), above 0.'),
          }),
    },
    update ? [] : ['name_ar', 'dimension']
  );

const categoryBody = (update: boolean) =>
  object(
    {
      name_ar: string(arabic(`unique; ${len(INPUT_LIMITS.category)} ${kept}`)),
      name_en: string(english(`not sent or empty: the Arabic name. ${kept}`)),
    },
    update ? [] : ['name_ar']
  );

const movementBody = object(
  {
    product_id: integer('An active product.'),
    type: enumOf(['purchase', 'adjustment', 'return'], 'purchase and return add; adjustment adds or takes off by its sign.'),
    qty: number(`Not 0, in the base unit: whole for pieces and packages, up to 3 decimals for a weight or a volume; at most ${INPUT_LIMITS.maxQty}. Stock never goes below 0.`),
    notes: string(len(INPUT_LIMITS.notes)),
    reference_no: string(`${len(INPUT_LIMITS.reference)} Generated when empty.`),
  },
  ['product_id', 'type', 'qty']
);

const wasteBody = object(
  {
    product_id: integer('An active product that holds stock (not a dish).'),
    qty: number(`Above 0, in the base unit: whole for pieces and packages, up to 3 decimals for a weight or a volume; at most the balance.`),
    reason: enumOf([...WASTE_REASONS], 'expired, spoiled, leftover (no longer fit to sell), broken (or spilt), other.'),
    notes: string(`${len(INPUT_LIMITS.notes)} Required when the reason is other.`),
  },
  ['product_id', 'qty', 'reason']
);

const purchaseBody = fromZod(headerFields, {
  pick: ['supplier_id', 'supplier_invoice_no', 'payment_status', 'paid_amount', 'notes', 'prices_include_vat', 'items'],
  required: ['supplier_id', 'items'],
  describe: {
    supplier_id: 'An existing supplier.',
    paid_amount: 'Read for "partial" only; the status then follows the amount (0: credit, the total: paid).',
  },
  override: {
    payment_status: enumOf(PAYMENT_STATUSES, 'Default paid.'),
    prices_include_vat: boolean(
      'The unit costs as the supplier\'s invoice shows them: true, VAT included (taken out of each line, as in a sale); false or not sent, before VAT (added). The stored cost is always before VAT. Also 1 / 0.'
    ),
    items: arrayOf(
      fromZod(lineFields, {
        required: ['product_id', 'qty'],
        describe: {
          qty: `Above 0 in unit_id: whole for pieces and packages, up to 3 decimals for a weight or a volume; at most ${INPUT_LIMITS.maxQty}.`,
          unit_cost: 'Per unit_id, before VAT or with it (prices_include_vat); its net per base unit enters the product\'s weighted average cost.',
        },
        override: { tax_rate: enumOf([15, 0], 'Default 15.') },
        extra: {
          product_id: integer('An active product.'),
          unit_id: integer('The unit bought in: the base unit (not sent) or one of the product\'s purchase_units (UNIT_NOT_ALLOWED). 2 cartons of 36 add 72 pieces.'),
          actual_qty: number('For a weighed purchase unit (ACTUAL_QTY_REQUIRED): the quantity actually received, e.g. a carton of meat weighing 7 kg.'),
          actual_unit_id: integer('The unit of actual_qty: the base unit (not sent) or one of its fixed dimension (kg for meat kept in g); UNIT_INCOMPATIBLE otherwise.'),
        },
      }),
      'At least one line; a product may appear on several lines.'
    ),
  },
  extra: { supplier_invoice_no: string(), notes: string() },
});

const paymentBody = fromZod(amountFields, { required: ['amount'], override: { amount: number('Above 0; more than is owed is capped.') } });

const voucherBody = fromZod(voucherFields('2026-01-01'), {
  required: ['party_name', 'amount'],
  describe: {
    party_name: len(INPUT_LIMITS.name),
    voucher_date: 'YYYY-MM-DD, not after today (Riyadh); not sent: today.',
    category: `${len(INPUT_LIMITS.category)} Empty: a default by type.`,
    notes: len(INPUT_LIMITS.notes),
  },
  override: {
    amount: number('At least 0.01 after rounding to halalas.'),
    voucher_type: enumOf(VOUCHER_KINDS, 'Default receipt.'),
    payment_channel: enumOf(VOUCHER_CHANNELS, 'Default cash.'),
  },
});

const voidBody = object({ reason: string(len(VOID_REASON_MAX, VOID_REASON_MIN)) }, ['reason']);

// Shifts (owner, 2026-12-16).
const openShiftBody = object({ opening_float: number('The cash in the drawer at the start, as counted (0 when there is no change). 0 or more; At most 1,000,000, kept to 2 decimals.') }, ['opening_float']);
const closeShiftBody = object(
  {
    counted_cash: number('The cash counted in the drawer, typed before the expected amount is shown (the blind count). 0 or more; At most 1,000,000, kept to 2 decimals.'),
    card_terminal_total: number("Optional: the card terminal's total for the shift. Empty or not sent: no card difference. 0 or more; At most 1,000,000, kept to 2 decimals."),
  },
  ['counted_cash']
);
const shiftMovementBody = object(
  {
    kind: enumOf(SHIFT_MOVEMENT_KIND_LIST, 'withdrawal: cash taken out of the drawer (to the bank); deposit: cash put in (more change). Not a voucher.'),
    amount: number('Above 0; At most 1,000,000, kept to 2 decimals.'),
    reason: string(len(INPUT_LIMITS.notes, 1)),
  },
  ['kind', 'amount', 'reason']
);
const shiftNoteBody = object({ notes: string(`${len(INPUT_LIMITS.notes)} ${notSent}`) });

// Recipes and production (owner, 2026-12-13, stage B).
const positiveQty = (what: string) => number(`${what} Above 0, at most 3 decimals, at most ${INPUT_LIMITS.maxQty}.`);
const recipeBody = object(
  {
    yield_qty: positiveQty("How many of the product one round of the recipe makes, in its base unit (default 1); whole for pieces and packages."),
    notes: string(len(INPUT_LIMITS.notes)),
    lines: arrayOf(
      object(
        {
          component_id: integer('An active product that holds stock (raw, stocked or another prepared product; never a dish, never the product itself), each once.'),
          qty: positiveQty('In unit_id, or in the ingredient\'s base unit when no unit is sent.'),
          unit_id: integer("Optional: the ingredient's base unit or one of its dimension (kg for an ingredient kept in g). Stored converted to the base unit."),
        },
        ['component_id', 'qty']
      ),
      `1 to ${RECIPE_MAX_LINES} ingredients. Replaces the whole recipe; batches made before keep their own copy.`
    ),
  },
  ['lines']
);
const productionBody = object(
  {
    product_id: integer('An active prepared product with a recipe.'),
    qty: positiveQty('How many to make, in its base unit: whole for pieces and packages.'),
    notes: string(len(INPUT_LIMITS.notes)),
  },
  ['product_id', 'qty']
);

const saleLine = object({ product_id: integer('An active product.'), qty: integer(`Whole number above 0; at most ${INPUT_LIMITS.maxQty}.`) }, ['product_id', 'qty']);
const checkoutBody = fromZod(checkoutFields, {
  pick: ['items', 'invoice_subtype', 'payment_method', 'discount_total', 'cash_amount', 'order_type', 'customer_id'],
  required: ['items'],
  describe: {
    discount_total: 'Needs pos.discount; comes off what the customer pays (prices include VAT), at most the total; the VAT shrinks in proportion.',
    cash_amount: 'Split only: above 0 and below the total; the card part is the rest.',
  },
  override: {
    invoice_subtype: enumOf(INVOICE_SUBTYPES, '0200000 simplified (default) or 0100000 tax invoice (needs a customer with a VAT number).'),
    payment_method: enumOf(SALE_PAYMENT_METHODS, 'Default cash.'),
    order_type: enumOf(SALE_ORDER_TYPES, 'Dine-in or takeaway, printed on the receipt. The till always sends one; left out, the sale has none (null). A credit note copies its sale\'s.'),
  },
  extra: { items: arrayOf(saleLine, 'At least one line. Prices and VAT come from the database.'), customer_id: integer('A registered customer; required for a tax invoice.') },
});

const heldCartBody = object({
  label: string(`${len(HELD_LABEL_MAX)} Not sent: a generated name.`),
  items: arrayOf(saleLine),
  discount: number(),
  customer_id: integer(),
  invoice_subtype: enumOf(INVOICE_SUBTYPES),
  order_type: enumOf(SALE_ORDER_TYPES, 'Kept with the cart; null when not chosen yet.'),
});

const IDEMPOTENCY_HEADER = {
  name: 'Idempotency-Key',
  required: true,
  description: '8 to 100 letters, digits, - _ : . One per sale attempt; the same key again returns the first invoice (Idempotent-Replayed: true).',
};

// --------------------------------------------------------------------- routes
export const ROUTES: readonly RouteDoc[] = [
  { method: 'get', path: '/api/v1/health', tag: 'Health', summary: 'Server and database are reachable', summaryAr: 'هل الخادم وقاعدة البيانات متاحان', access: pub, success: { status: 200, data: '{ status: "ok", commit, built_at }: the running build ("dev" and null when run from the sources)' }, errors: ['UNHEALTHY'], example: {} },

  // ----------------------------------------------------------------- auth
  { method: 'get', path: '/api/v1/auth/status', tag: 'Auth', summary: 'Whether first-run setup is still open', summaryAr: 'هل الإعداد الأول ما زال مفتوحاً', access: pub, success: { status: 200, data: '{ hasUsers, setupTokenRequired }' }, example: {} },
  { method: 'post', path: '/api/v1/auth/setup', tag: 'Auth', summary: 'First-run setup: the first administrator (also sets the session cookies)', summaryAr: 'الإعداد الأول: إنشاء أول مدير (ويضبط cookie الجلسة)', access: pub, body: setupBody, success: { status: 201, data: '{ token, user: AuthUser }' }, errors: ['REGISTRATION_CLOSED', 'INVALID_SETUP_TOKEN', VALIDATION, 'PASSWORD_TOO_SHORT', 'RATE_LIMITED'], example: { body: { full_name: 'Owner', email: 'owner@example.com', password: 'owner-pass-123', setup_token: '<SETUP_TOKEN>' } } },
  { method: 'post', path: '/api/v1/auth/login', tag: 'Auth', summary: 'Sign in (also sets the session cookies)', summaryAr: 'تسجيل الدخول (ويضبط cookie الجلسة)', access: pub, body: loginBody, success: { status: 200, data: '{ token, user: AuthUser }' }, errors: [VALIDATION, 'INVALID_CREDENTIALS', 'LOGIN_LOCKED', 'ACCOUNT_DEACTIVATED', 'RATE_LIMITED'], example: { body: { email: 'owner@example.com', password: 'owner-pass-123' } } },
  { method: 'get', path: '/api/v1/auth/me', tag: 'Auth', summary: 'The signed-in user and permissions', summaryAr: 'المستخدم الحالي وصلاحياته', access: session, success: { status: 200, data: 'AuthUser' }, example: {} },

  // ------------------------------------------------------------- settings
  { method: 'get', path: '/api/v1/settings', tag: 'Settings', summary: 'Restaurant and printing settings (public fields)', summaryAr: 'إعدادات المطعم والطباعة', access: session, success: { status: 200, data: 'OrganizationSettings' }, example: {} },
  { method: 'put', path: '/api/v1/settings/logo', tag: 'Settings', summary: 'Set the restaurant logo (PNG, JPEG or WebP data URL, at most 200 KB); answers with the settings', summaryAr: 'رفع شعار المطعم', access: perm('settings.manage'), body: object({ image: string('A data URL: data:image/png;base64,... (PNG, JPEG or WebP; the bytes must be that type; at most 204800 bytes).') }, ['image']), success: { status: 200, data: 'OrganizationSettings' }, errors: [VALIDATION], example: { body: { image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' } } },
  { method: 'patch', path: '/api/v1/settings', tag: 'Settings', summary: 'Change the settings', summaryAr: 'تعديل الإعدادات', access: perm('settings.manage'), body: settingsBody, success: { status: 200, data: 'OrganizationSettings' }, errors: [VALIDATION], example: { body: { name_ar: 'مطعم الميزان', vat_number: '300000000000003', city_ar: 'الرياض' } } },
  { method: 'post', path: '/api/v1/backups', tag: 'Backups', summary: 'A backup of the whole database, to save: one SQL file, gzipped, named rahmapoint-backup-<Riyadh date and time>.sql.gz (Content-Disposition), read at one moment without stopping sales; every table is dropped and created again on restore; sessions, sign-in attempts and idempotency keys keep their tables, not their rows. Recorded in the audit log; one at a time, 5 per 10 minutes', summaryAr: 'تنزيل نسخة احتياطية كاملة من قاعدة البيانات', access: perm('settings.manage'), success: { status: 200, file: 'application/gzip' }, errors: ['BACKUP_IN_PROGRESS', 'RATE_LIMITED'], example: {} },
  { method: 'get', path: '/api/v1/backups/status', tag: 'Backups', summary: 'The latest backup downloaded (from the audit log): when, by whom, the file, its size, tables and rows; latest is null before the first', summaryAr: 'آخر نسخة احتياطية نُزّلت', access: perm('settings.manage'), success: { status: 200, data: 'BackupStatus' }, example: {} },

  // ---------------------------------------------------------- users, roles
  { method: 'get', path: '/api/v1/roles', tag: 'Roles', summary: 'All roles', summaryAr: 'كل الأدوار', access: perm('users.manage'), success: { status: 200, data: 'RoleRecord', list: true }, example: {} },
  { method: 'post', path: '/api/v1/roles', tag: 'Roles', summary: 'Create a role', summaryAr: 'إنشاء دور', access: perm('users.manage'), body: roleBody(false), success: { status: 201, data: 'RoleRecord' }, errors: [VALIDATION], example: { body: { name_ar: 'مطبخ', name_en: 'Kitchen', permissions: ['inventory.view'] } } },
  { method: 'patch', path: '/api/v1/roles/:id', tag: 'Roles', summary: 'Change a role', summaryAr: 'تعديل دور', access: perm('users.manage'), body: roleBody(true), success: { status: 200, data: 'RoleRecord' }, errors: [VALIDATION, 'ROLE_NOT_FOUND'], example: { params: { id: 5 }, body: { permissions: ['inventory.view', 'reports.view'] } } },
  { method: 'get', path: '/api/v1/audit-logs', tag: 'Audit', summary: 'The audit log, newest first; filters: from, to (Riyadh dates), user_id, action, entity_type, entity_id', summaryAr: 'سجل التدقيق، الأحدث أولاً؛ فلترة بالتاريخ والمستخدم ونوع العملية والمستند', access: perm('audit.view'), paged: true, success: { status: 200, data: 'AuditLogEntry', list: true }, errors: [VALIDATION], example: { query: { action: 'invoice.create', from: '2026-01-01' } } },
  { method: 'get', path: '/api/v1/reports/sales-summary', tag: 'Reports', summary: 'The sales summary of a period, from every document: sales, returns, payments, profit (cost permission), purchases, vouchers, VAT due, best sellers, days, and the sales by Riyadh hour. from and to are Riyadh dates (default today), at most 366 days', summaryAr: 'ملخص المبيعات لفترة من كل المستندات: المبيعات والمرتجعات وطرق الدفع والربح والمشتريات والسندات والضريبة المستحقة والأكثر مبيعاً والأيام والمبيعات حسب الساعة', access: perm('reports.view'), success: { status: 200, data: 'SalesSummary' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/daily-sales', tag: 'Reports', summary: 'Each day with sales or returns, newest first: counts, before VAT, VAT and total after returns; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'المبيعات اليومية بعد المرتجعات (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'DailySalesReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/payment-methods', tag: 'Reports', summary: 'Cash and card received and refunded (a split sale in both), and the split sales; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'المبيعات حسب طرق الدفع (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'PaymentMethodsReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/top-items', tag: 'Reports', summary: 'Products by revenue after returns, with the profit from the cost when sold (cost permission); from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'الأصناف الأكثر مبيعاً (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'TopItemsReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/credit-notes', tag: 'Reports', summary: 'The credit notes, newest first, with their original invoices and totals; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'فواتير المرتجعات (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'CreditNotesReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/returned-items', tag: 'Reports', summary: 'The returned products: quantity and refunded value; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'الأصناف المرتجعة (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'ReturnedItemsReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/customers', tag: 'Reports', summary: 'Every registered customer: sales and total after returns, VAT included; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'مبيعات وكشوفات العملاء (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'CustomersReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/customer-profit', tag: 'Reports', summary: 'Net sales, cost and profit per customer (walk-in sales by name); from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'أرباح العملاء (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'CustomerProfitReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/gross-profit', tag: 'Reports', summary: 'Each sale and credit note with revenue and cost, and the period totals; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'مجمل الربح لكل فاتورة (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'GrossProfitReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/slow-movers', tag: 'Reports', summary: 'Products in stock sold twice or less in the period, with the money tied up; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'الأصناف الراكدة (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'SlowMoversReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/purchases', tag: 'Reports', summary: 'Each purchase of the period (by the day received), latest first: before VAT, input VAT, total, still owed; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'فواتير المشتريات وضريبة المدخلات (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'PurchasesReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/purchases-by-supplier', tag: 'Reports', summary: 'The purchases of the period per supplier, the largest first; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'المشتريات حسب المورد (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'PurchasesBySupplierReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/supplier-payables', tag: 'Reports', summary: 'Every registered supplier: the purchases of the period, what was paid on them and what is left; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'ذمم ومستحقات الموردين (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'SupplierPayablesReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/vouchers', tag: 'Reports', summary: 'Every voucher of the period, void ones too; totals of the active ones; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'سندات القبض والصرف (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'VouchersReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/operating-expenses', tag: 'Reports', summary: 'The active payment vouchers, cash and bank totals; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'المصروفات التشغيلية (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'OperatingExpensesReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/revenues-expenses', tag: 'Reports', summary: 'Sales, returns (negative) and receipt vouchers against purchases and payment vouchers, before VAT; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'الإيرادات والمصروفات (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'RevenuesExpensesReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/stock-movements', tag: 'Reports', summary: 'Every stock movement of the period (by its Riyadh day), latest first, with its product and unit, the balance before and after it, the cost it kept (cost permission; none before migration 012) and who made it, and what came in and went out; product_id keeps one product; from and to are optional Riyadh dates (none: every movement); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'عمليات الأصناف خلال فترة (محسوب في الخادم من كل حركات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'StockMovementsReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/wastage', tag: 'Reports', summary: 'The stock lost in the period: waste with its reason and the adjustments that took stock out, each at the cost it kept (the cost price today for one from before migration 012), with the loss per reason; from and to are optional Riyadh dates (none: every movement); at most REPORT_ROW_LIMIT rows (row_count says how many)', summaryAr: 'إهلاك المنتجات (محسوب في الخادم من كل حركات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'WastageReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/prepared-products', tag: 'Reports', summary: 'Each prepared product over the period: its balance at the start and the end (after its last movement before each), and what was made, sold, wasted, used as an ingredient and adjusted in between; from and to are optional Riyadh dates (none: every movement); at most REPORT_ROW_LIMIT rows', summaryAr: 'المنتجات المحضّرة: الرصيد أول الفترة وآخرها والمنتج والمبيع والتالف والمستخدم (محسوب في الخادم من كل حركات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'PreparedProductsReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/raw-consumption', tag: 'Reports', summary: 'What production batches took of each ingredient in the period, less what voided batches gave back, at the cost each movement kept (cost permission), the largest cost first; from and to are optional Riyadh dates (none: every movement); at most REPORT_ROW_LIMIT rows', summaryAr: 'استهلاك المواد الخام في الإنتاج (محسوب في الخادم من كل حركات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'RawConsumptionReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/daily-production', tag: 'Reports', summary: 'The active production batches per business day and product, latest day first: how many, what they made, what it cost (cost permission); from and to are optional Riyadh dates (none: every batch); at most REPORT_ROW_LIMIT rows', summaryAr: 'الإنتاج اليومي لكل منتج (محسوب في الخادم من كل دفعات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'DailyProductionReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/production-cost', tag: 'Reports', summary: "Each active batch of the period, latest first: its cost a unit when made beside its recipe's at today's costs (none without a recipe), and the difference; from and to are optional Riyadh dates (none: every batch); needs cost permission; at most REPORT_ROW_LIMIT rows", summaryAr: 'تكلفة الإنتاج لكل دفعة مقارنة بتقدير الوصفة اليوم (محسوب في الخادم من كل دفعات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'ProductionCostReport' }, errors: [VALIDATION, 'FORBIDDEN'], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/purchase-items', tag: 'Reports', summary: "Every line of the period's active purchases, latest first: the quantity and price in the supplier's unit, beside what entered stock in the base unit at its cost before VAT; product_id keeps one product; from and to are optional Riyadh dates (none: every purchase); at most REPORT_ROW_LIMIT rows (row_count says how many)", summaryAr: 'أصناف المشتريات بوحدة المورد وما دخل المخزون بالوحدة الأساسية (محسوب في الخادم من كل مشتريات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'PurchaseItemsReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/trial-balance', tag: 'Reports', summary: 'The trial balance of the period: ten accounts moved by sales, returns, purchases and vouchers (every supplier payment from the bank); from and to are optional Riyadh dates (none: every document)', summaryAr: 'ميزان المراجعة (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'TrialBalanceReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/financial-position', tag: 'Reports', summary: 'Cash, bank, stock (today, at cost) and input VAT against suppliers, output VAT and overdrafts; from and to are optional Riyadh dates (none: every document); needs cost permission', summaryAr: 'الموقف المالي (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'FinancialPositionReport' }, errors: [VALIDATION, 'FORBIDDEN'], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/net-profit', tag: 'Reports', summary: 'The income statement of the period, the cost of each line when it was sold; from and to are optional Riyadh dates (none: every document); needs cost permission', summaryAr: 'صافي الربح (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'NetProfitReport' }, errors: [VALIDATION, 'FORBIDDEN'], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/cash-drawer', tag: 'Reports', summary: 'Every cash movement of the period (cash sales and refunds, active cash vouchers), latest first, with the running balance; from and to are optional Riyadh dates (none: every document); at most REPORT_ROW_LIMIT rows', summaryAr: 'عمليات الدرج (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'CashDrawerReport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/reports/balance-sheet', tag: 'Reports', summary: 'The balance sheet over every document to date (no period); equity balances it; needs cost permission', summaryAr: 'الميزانية (محسوب في الخادم من كل مستندات الفترة)', access: perm('reports.view'), success: { status: 200, data: 'BalanceSheetReport' }, errors: [VALIDATION, 'FORBIDDEN'], example: { query: { from: '2026-01-01', to: '2026-01-31' } } },
  { method: 'get', path: '/api/v1/users', tag: 'Users', summary: 'All user accounts', summaryAr: 'كل حسابات المستخدمين', access: perm('users.manage'), success: { status: 200, data: 'ManagedUser', list: true }, example: {} },
  { method: 'post', path: '/api/v1/users', tag: 'Users', summary: 'Create a user account', summaryAr: 'إنشاء حساب مستخدم', access: perm('users.manage'), body: userBody(false), success: { status: 201, data: 'ManagedUser' }, errors: [VALIDATION, 'PASSWORD_TOO_SHORT', 'EMAIL_EXISTS'], example: { body: { full_name: 'Cashier One', email: 'cashier@example.com', phone: '0500000000', password: 'cashier-pass-1', role_id: 4, is_active: true } } },
  { method: 'patch', path: '/api/v1/users/:id', tag: 'Users', summary: 'Change a user account', summaryAr: 'تعديل حساب مستخدم', access: perm('users.manage'), body: userBody(true), success: { status: 200, data: 'ManagedUser' }, errors: [VALIDATION, 'PASSWORD_TOO_SHORT', 'USER_NOT_FOUND', 'EMAIL_EXISTS', 'CANNOT_DEACTIVATE_SELF', 'LAST_ADMIN'], example: { params: { id: 2 }, body: { phone: '0501234567' } } },

  // ----------------------------------------------- customers and suppliers
  { method: 'post', path: '/api/v1/customers', tag: 'Customers', summary: 'Add a customer', summaryAr: 'إضافة عميل', access: perm('customers.manage'), body: customerBody(false), success: { status: 201, data: 'Customer' }, errors: [VALIDATION], example: { body: { name_ar: 'شركة الأفق', vat_number: '300000000000003', phone: '0500000000' } } },
  { method: 'get', path: '/api/v1/customers', tag: 'Customers', summary: 'Customers, oldest first', summaryAr: 'العملاء، الأقدم أولاً', access: view('customers'), paged: true, success: { status: 200, data: 'Customer', list: true }, example: {} },
  { method: 'get', path: '/api/v1/customers/:id', tag: 'Customers', summary: 'One customer', summaryAr: 'عميل واحد', access: view('customers'), success: { status: 200, data: 'Customer' }, errors: ['CUSTOMER_NOT_FOUND'], example: { params: { id: 1 } } },
  { method: 'patch', path: '/api/v1/customers/:id', tag: 'Customers', summary: 'Change a customer', summaryAr: 'تعديل عميل', access: perm('customers.manage'), body: customerBody(true), success: { status: 200, data: 'Customer' }, errors: [VALIDATION, 'CUSTOMER_NOT_FOUND'], example: { params: { id: 1 }, body: { cr_number: '1010101010' } } },
  { method: 'post', path: '/api/v1/suppliers', tag: 'Suppliers', summary: 'Add a supplier', summaryAr: 'إضافة مورد', access: perm('purchases.manage'), body: supplierBody(false), success: { status: 201, data: 'Supplier' }, errors: [VALIDATION], example: { body: { name_ar: 'مورد اللحوم', email: 'orders@meat.example' } } },
  { method: 'get', path: '/api/v1/suppliers', tag: 'Suppliers', summary: 'Suppliers, newest first', summaryAr: 'الموردون، الأحدث أولاً', access: view('suppliers'), paged: true, success: { status: 200, data: 'Supplier', list: true }, example: {} },
  { method: 'get', path: '/api/v1/suppliers/:id', tag: 'Suppliers', summary: 'One supplier', summaryAr: 'مورد واحد', access: view('suppliers'), success: { status: 200, data: 'Supplier' }, errors: ['SUPPLIER_NOT_FOUND'], example: { params: { id: 1 } } },
  { method: 'patch', path: '/api/v1/suppliers/:id', tag: 'Suppliers', summary: 'Change a supplier', summaryAr: 'تعديل مورد', access: perm('purchases.manage'), body: supplierBody(true), success: { status: 200, data: 'Supplier' }, errors: [VALIDATION, 'SUPPLIER_NOT_FOUND'], example: { params: { id: 1 }, body: { phone: '0112345678' } } },

  // ---------------------------------------------- categories and products
  { method: 'post', path: '/api/v1/units', tag: 'Units', summary: 'Add a unit of measure (owner 2026-12-13): count, mass or volume with its size in the smallest unit of its kind (g, ml, piece), or a package whose content is set per product', summaryAr: 'إضافة وحدة قياس', access: perm('inventory.manage'), body: unitBody(false), success: { status: 201, data: 'Unit' }, errors: [VALIDATION, 'UNIT_EXISTS'], example: { body: { name_ar: 'دزينة', name_en: 'Dozen', dimension: 'count', base_size: 12 } } },
  { method: 'get', path: '/api/v1/units', tag: 'Units', summary: 'Every unit of measure, the 9 standard ones first', summaryAr: 'وحدات القياس', access: view('units'), success: { status: 200, data: 'Unit', list: true }, example: {} },
  { method: 'patch', path: '/api/v1/units/:id', tag: 'Units', summary: 'Rename a unit (its kind and size never change); the products kept in it take the new names', summaryAr: 'إعادة تسمية وحدة قياس', access: perm('inventory.manage'), body: unitBody(true), success: { status: 200, data: 'Unit' }, errors: [VALIDATION, 'UNIT_NOT_FOUND', 'UNIT_EXISTS'], example: { params: { id: 10 }, body: { name_en: 'Dozen pieces' } } },
  { method: 'post', path: '/api/v1/categories', tag: 'Categories', summary: 'Add a category', summaryAr: 'إضافة تصنيف', access: perm('inventory.manage'), body: categoryBody(false), success: { status: 201, data: 'Category' }, errors: [VALIDATION, 'CATEGORY_EXISTS'], example: { body: { name_ar: 'مشروبات', name_en: 'Drinks' } } },
  { method: 'post', path: '/api/v1/products', tag: 'Products', summary: 'Add a product (opening stock as a movement)', summaryAr: 'إضافة صنف (الرصيد الافتتاحي حركة مخزون)', access: perm('inventory.manage'), body: productBody(false), success: { status: 201, data: 'Product' }, errors: [VALIDATION, 'SKU_EXISTS'], example: { body: { sku: 'TEA-1', name_ar: 'شاي', name_en: 'Tea', sell_price: 10, cost_price: 4, tax_rate: 15, stock_qty: 50, category_id: 1 } } },
  { method: 'get', path: '/api/v1/products', tag: 'Products', summary: 'Active products, oldest first; active=0: the disabled ones instead', summaryAr: 'الأصناف النشطة، الأقدم أولاً؛ active=0 للمعطّلة', access: view('products'), paged: true, success: { status: 200, data: 'Product', list: true }, example: { query: { page: 1, pageSize: 50 } } },
  { method: 'get', path: '/api/v1/products/:id', tag: 'Products', summary: 'One active product', summaryAr: 'صنف نشط واحد', access: view('products'), success: { status: 200, data: 'Product' }, errors: ['PRODUCT_NOT_FOUND'], example: { params: { id: 1 } } },
  { method: 'patch', path: '/api/v1/products/:id', tag: 'Products', summary: 'Change a product (not its stock)', summaryAr: 'تعديل صنف (لا يغيّر الرصيد)', access: perm('inventory.manage'), body: productBody(true), success: { status: 200, data: 'Product' }, errors: [VALIDATION, 'PRODUCT_NOT_FOUND', 'SKU_EXISTS'], example: { params: { id: 1 }, body: { sell_price: 12 } } },
  { method: 'put', path: '/api/v1/products/:id/image', tag: 'Products', summary: 'Set a product\'s picture (PNG, JPEG or WebP data URL, at most 200 KB; the screens send a square of about 30 KB); answers with the product and its new image_updated_at', summaryAr: 'رفع صورة الصنف', access: perm('inventory.manage'), body: object({ image: string('A data URL: data:image/jpeg;base64,... (PNG, JPEG or WebP; the bytes must be that type; at most 204800 bytes).') }, ['image']), success: { status: 200, data: 'Product' }, errors: [VALIDATION, 'PRODUCT_NOT_FOUND'], example: { params: { id: 1 }, body: { image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' } } },
  { method: 'get', path: '/api/v1/products/:id/image', tag: 'Products', summary: 'A product\'s picture, as stored; link it with ?v=<image_updated_at>: the answer is kept a year (a new picture is a new link)', summaryAr: 'صورة الصنف', access: view('products'), success: { status: 200, file: 'image/*' }, errors: ['IMAGE_NOT_FOUND'], example: { params: { id: 1 }, query: { v: '1' } } },
  { method: 'delete', path: '/api/v1/products/:id/image', tag: 'Products', summary: 'Remove a product\'s picture; answers with the product', summaryAr: 'حذف صورة الصنف', access: perm('inventory.manage'), success: { status: 200, data: 'Product' }, errors: ['PRODUCT_NOT_FOUND'], example: { params: { id: 1 } } },
  { method: 'get', path: '/api/v1/categories', tag: 'Categories', summary: 'All categories in till order', summaryAr: 'كل التصنيفات بترتيب نقطة البيع', access: view('categories'), success: { status: 200, data: 'Category', list: true }, example: {} },
  { method: 'patch', path: '/api/v1/categories/:id', tag: 'Categories', summary: 'Rename a category (reaches its products)', summaryAr: 'إعادة تسمية تصنيف', access: perm('inventory.manage'), body: categoryBody(true), success: { status: 200, data: 'Category' }, errors: [VALIDATION, 'CATEGORY_NOT_FOUND', 'CATEGORY_EXISTS'], example: { params: { id: 1 }, body: { name_ar: 'مشروبات ساخنة' } } },
  { method: 'put', path: '/api/v1/categories/order', tag: 'Categories', summary: 'Set the order of all categories', summaryAr: 'ترتيب التصنيفات', access: perm('inventory.manage'), body: object({ ids: arrayOf(integer(), 'Every category id exactly once, in the new order.') }, ['ids']), success: { status: 200, data: 'Category', list: true }, errors: [VALIDATION], example: { body: { ids: [1] } } },
  { method: 'put', path: '/api/v1/products/order', tag: 'Products', summary: 'Set the till\'s order of the products (one order for every device; a new product goes last); answers with the active products', summaryAr: 'ترتيب الأصناف في شاشة البيع', access: perm('inventory.manage'), body: object({ ids: arrayOf(integer(), 'Every active product id exactly once, in the new order.') }, ['ids']), success: { status: 200, data: 'Product', list: true }, errors: [VALIDATION, 'PRODUCT_ORDER_STALE'], example: { body: { ids: [1] } } },
  { method: 'post', path: '/api/v1/products/import', tag: 'Products', summary: 'Import products from CSV (preview by default, 200; imported, 201)', summaryAr: 'استيراد الأصناف من CSV (معاينة افتراضياً)', access: perm('inventory.manage'), body: object({ csv: string(`The file's text; at most 1000 rows; Arabic or English headings.`), dryRun: boolean('Default true (a preview). false imports, all rows or none.') }, ['csv']), success: { status: 200, data: 'ImportReport' }, errors: ['IMPORT_INVALID'], example: { body: { csv: 'الباركود,الاسم بالعربية,سعر البيع,النوع\nPOT-1,ترمس شاي,25,محضّر\n', dryRun: false }, status: 201 } },

  // ------------------------------------------------------------------ stock
  { method: 'post', path: '/api/v1/stock-movements', tag: 'Stock', summary: 'Record a stock movement', summaryAr: 'تسجيل حركة مخزون', access: perm('inventory.adjust'), body: movementBody, success: { status: 201, data: 'StockMovement' }, errors: [VALIDATION, 'PRODUCT_NOT_FOUND', 'PRODUCT_NOT_STOCKED', 'INSUFFICIENT_STOCK'], example: { body: { product_id: 1, type: 'adjustment', qty: -2, notes: 'تالف' } } },
  { method: 'post', path: '/api/v1/stock-movements/waste', tag: 'Stock', summary: "Throw stock away with its reason: one 'waste' movement numbered WST-, at the product's cost now (the loss); never more than the balance, never voided (a count adjustment puts a mistake right)", summaryAr: 'تسجيل تالف بسببه وتكلفته، برقم WST-', access: perm('inventory.adjust'), body: wasteBody, success: { status: 201, data: 'StockMovement' }, errors: [VALIDATION, 'PRODUCT_NOT_FOUND', 'PRODUCT_NOT_STOCKED', 'INSUFFICIENT_STOCK'], example: { body: { product_id: 1, qty: 3, reason: 'expired', notes: 'انتهت صلاحيته' } } },
  { method: 'get', path: '/api/v1/stock-movements', tag: 'Stock', summary: 'Stock movements, newest first', summaryAr: 'حركات المخزون، الأحدث أولاً', access: view('movements'), paged: true, success: { status: 200, data: 'StockMovement', list: true }, example: {} },

  // -------------------------------------------------------------- purchases
  { method: 'post', path: '/api/v1/purchases', tag: 'Purchases', summary: 'Record a purchase (adds stock)', summaryAr: 'تسجيل فاتورة شراء (تضيف للمخزون)', access: perm('purchases.manage'), body: purchaseBody, success: { status: 201, data: 'Purchase' }, errors: [VALIDATION, 'SUPPLIER_NOT_FOUND', 'PRODUCT_NOT_FOUND', 'PRODUCT_NOT_STOCKED', 'PRODUCT_NOT_PURCHASABLE', 'INVALID_PURCHASE_LINE', 'AMOUNT_TOO_LARGE'], example: { body: { supplier_id: 1, supplier_invoice_no: 'S-1001', payment_status: 'credit', items: [{ product_id: 1, qty: 10, unit_cost: 4, tax_rate: 15 }] } } },
  { method: 'get', path: '/api/v1/purchases', tag: 'Purchases', summary: "Purchases with lines, newest first; filters: q (a part of the purchase number, the supplier's name or the supplier's invoice number), from, to (Riyadh business dates), status (paid, credit, partial: active invoices only; void)", summaryAr: 'المشتريات وبنودها، الأحدث أولاً؛ بحث بالرقم أو المورد أو رقم فاتورة المورد وفلترة بالتاريخ وحالة السداد أو الإلغاء', access: view('purchases'), paged: true, success: { status: 200, data: 'Purchase', list: true }, errors: [VALIDATION], example: { query: { q: 'PO', status: 'credit' } } },
  { method: 'get', path: '/api/v1/purchases/summary', tag: 'Purchases', summary: "The purchases screen's figures: what the list's filters (q, from, to, status) keep, added up over every invoice: active invoices, total, VAT, still owed (a void invoice counts in none)", summaryAr: 'أرقام شاشة المشتريات: مجموع ما تبقيه فلاتر القائمة من كل الفواتير (العدد والإجمالي والضريبة والمستحق)، والملغاة لا تُحسب', access: view('purchases'), success: { status: 200, data: 'PurchaseSummary' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-12-31' } } },
  { method: 'get', path: '/api/v1/purchases/by-supplier', tag: 'Purchases', summary: "Each supplier's active purchase invoices, all of them: how many, their total, what is still owed (suppliers without any are left out)", summaryAr: 'لكل مورد: عدد فواتيره السارية وإجماليها والمستحق عليها', access: view('purchases'), success: { status: 200, data: 'SupplierPurchaseTotals', list: true }, example: {} },
  { method: 'get', path: '/api/v1/purchases/:id', tag: 'Purchases', summary: 'One purchase with its lines', summaryAr: 'فاتورة شراء واحدة', access: view('purchases'), success: { status: 200, data: 'Purchase' }, errors: ['PURCHASE_NOT_FOUND'], example: { params: { id: 1 } } },
  { method: 'post', path: '/api/v1/purchases/:id/payments', tag: 'Purchases', summary: 'Pay a supplier', summaryAr: 'دفعة لمورد', access: perm('purchases.manage'), body: paymentBody, success: { status: 200, data: 'Purchase' }, errors: [VALIDATION, 'PURCHASE_NOT_FOUND', 'PURCHASE_VOID'], example: { params: { id: 1 }, body: { amount: 20 } } },
  { method: 'post', path: '/api/v1/purchases/:id/void', tag: 'Purchases', summary: 'Void a whole purchase (owner 2026-12-12): kept with why, who and when; its quantities leave stock; counted in no report; refused when stock is short', summaryAr: 'إلغاء فاتورة شراء كاملة مع السبب (تخرج كمياتها من المخزون ولا تدخل في أي تقرير)', access: perm('purchases.manage'), body: voidBody, success: { status: 200, data: 'Purchase' }, errors: ['INVALID_ID', 'VOID_REASON_REQUIRED', 'PURCHASE_NOT_FOUND', 'PURCHASE_VOID', 'INSUFFICIENT_STOCK'], example: { params: { id: 1 }, body: { reason: 'أُدخلت مرتين' } } },

  // ------------------------------------------------- recipes and production
  // Product 2 is the prepared tea pot the import added; one pot takes 2 teas (product 1).
  { method: 'put', path: '/api/v1/products/:id/recipe', tag: 'Production', summary: "Write a prepared product's recipe whole (owner 2026-12-13): how many one round makes and each ingredient; batches made before keep their own copy", summaryAr: 'كتابة وصفة صنف محضّر', access: perm('production.manage'), body: recipeBody, success: { status: 200, data: 'Recipe' }, errors: ['INVALID_ID', VALIDATION, 'PRODUCT_NOT_FOUND', 'PRODUCT_NOT_PREPARED'], example: { params: { id: 2 }, body: { yield_qty: 1, notes: 'ترمس واحد', lines: [{ component_id: 1, qty: 2 }] } } },
  { method: 'get', path: '/api/v1/recipes', tag: 'Production', summary: 'Every recipe with its ingredients, each in its base unit and as written', summaryAr: 'وصفات الأصناف المحضّرة', access: perm('production.manage'), success: { status: 200, data: 'Recipe', list: true }, example: {} },
  { method: 'post', path: '/api/v1/production-batches', tag: 'Production', summary: "Make a batch of a prepared product: its recipe's ingredients leave stock and what it made comes in at their cost, numbered PRD-; refused whole when any ingredient is short (every one listed) or would be taken in part of a piece", summaryAr: 'دفعة إنتاج: تُخصم مواد الوصفة ويُضاف الناتج بتكلفتها، وتُرفض كاملة عند نقص أي مادة', access: perm('production.manage'), body: productionBody, success: { status: 201, data: 'ProductionBatch' }, errors: [VALIDATION, 'PRODUCT_NOT_FOUND', 'PRODUCT_NOT_PREPARED', 'RECIPE_REQUIRED', 'PRODUCTION_PART_OF_PIECE', 'PRODUCTION_SHORTAGE'], example: { body: { product_id: 2, qty: 2, notes: 'دفعة الصباح' } } },
  { method: 'get', path: '/api/v1/production-batches', tag: 'Production', summary: 'Production batches with what they used, newest first (costs only for who may see them)', summaryAr: 'دفعات الإنتاج، الأحدث أولاً', access: perm('production.manage'), paged: true, success: { status: 200, data: 'ProductionBatch', list: true }, example: {} },
  { method: 'get', path: '/api/v1/production-batches/:id', tag: 'Production', summary: 'One production batch with what it used', summaryAr: 'دفعة إنتاج واحدة', access: perm('production.manage'), success: { status: 200, data: 'ProductionBatch' }, errors: ['PRODUCTION_BATCH_NOT_FOUND'], example: { params: { id: 1 } } },
  { method: 'post', path: '/api/v1/production-batches/:id/void', tag: 'Production', summary: 'Void a whole batch with its reason: what it made leaves stock and its ingredients come back at the costs it kept; refused when part of what it made was sold or used since', summaryAr: 'إلغاء دفعة إنتاج كاملة مع السبب (يُسحب الناتج وتعود المواد)', access: perm('production.manage'), body: voidBody, success: { status: 200, data: 'ProductionBatch' }, errors: ['INVALID_ID', 'VOID_REASON_REQUIRED', 'PRODUCTION_BATCH_NOT_FOUND', 'PRODUCTION_VOID', 'INSUFFICIENT_STOCK'], example: { params: { id: 1 }, body: { reason: 'سُجّلت بالخطأ' } } },

  // ----------------------------------------------------------------- shifts
  // Owner, 2026-12-16: nothing is sold or returned without an open shift, so it is opened here, before the sales below.
  { method: 'get', path: '/api/v1/shifts/current', tag: 'Shifts', summary: "The open shift, or null: its number, who opened it, when, and the float; its figures (expected cash and card) only for shifts.manage, as the cashier counts blind", summaryAr: 'الوردية المفتوحة أو لا شيء، والمتوقع لمن يملك مراجعة الورديات فقط (العدّ الأعمى)', access: perm('shifts.operate'), success: { status: 200, data: 'Shift | null' }, example: {} },
  { method: 'post', path: '/api/v1/shifts', tag: 'Shifts', summary: "Open the drawer's shift with the float counted in it, numbered SHF-; one shift at a time", summaryAr: 'فتح وردية الدرج بالفكّة، وردية واحدة في كل وقت', access: perm('shifts.operate'), body: openShiftBody, success: { status: 201, data: 'ShiftDetails' }, errors: [VALIDATION, 'SHIFT_ALREADY_OPEN'], example: { body: { opening_float: 200 } } },
  { method: 'get', path: '/api/v1/shifts', tag: 'Shifts', summary: 'Shifts, newest first, with expected, counted and the differences (the open one with its figures as they stand); from and to: the Riyadh days they were opened', summaryAr: 'الورديات، الأحدث أولاً، بالمتوقع والمعدود والفروقات؛ فلترة بيوم الفتح', access: perm('shifts.manage'), paged: true, success: { status: 200, data: 'Shift', list: true }, errors: [VALIDATION], example: { query: { from: '2026-01-01' } } },
  { method: 'get', path: '/api/v1/shifts/:id', tag: 'Shifts', summary: 'One shift with its figures and its withdrawals and deposits', summaryAr: 'وردية واحدة بأرقامها وحركات السحب والإيداع', access: perm('shifts.manage'), success: { status: 200, data: 'ShiftDetails' }, errors: ['INVALID_ID', 'SHIFT_NOT_FOUND'], example: { params: { id: 1 } } },
  { method: 'post', path: '/api/v1/shifts/:id/cash-movements', tag: 'Shifts', summary: 'Cash taken out of the drawer or put in during the open shift, with its reason: counted in the expected cash, never an expense', summaryAr: 'سحب من الدرج أو إيداع فيه أثناء الوردية المفتوحة، وليس سند صرف', access: perm('shifts.manage'), body: shiftMovementBody, success: { status: 201, data: 'ShiftDetails' }, errors: ['INVALID_ID', VALIDATION, 'SHIFT_NOT_FOUND', 'SHIFT_CLOSED'], example: { params: { id: 1 }, body: { kind: 'withdrawal', amount: 100, reason: 'إيداع في البنك' } } },
  { method: 'patch', path: '/api/v1/shifts/:id', tag: 'Shifts', summary: "The manager's note on a shift; the figures never change", summaryAr: 'ملاحظة المدير على الوردية، والأرقام لا تتغير', access: perm('shifts.manage'), body: shiftNoteBody, success: { status: 200, data: 'ShiftDetails' }, errors: ['INVALID_ID', VALIDATION, 'SHIFT_NOT_FOUND'], example: { params: { id: 1 }, body: { notes: 'تسليم للوردية المسائية' } } },

  // --------------------------------------------------------------- vouchers
  { method: 'post', path: '/api/v1/vouchers', tag: 'Vouchers', summary: 'Record a cash receipt or payment', summaryAr: 'تسجيل سند قبض أو صرف', access: perm('vouchers.manage'), body: voucherBody, success: { status: 201, data: 'Voucher' }, errors: [VALIDATION], example: { body: { voucher_type: 'payment', payment_channel: 'cash', party_name: 'شركة الكهرباء', category: 'كهرباء', amount: 350 } } },
  { method: 'get', path: '/api/v1/vouchers', tag: 'Vouchers', summary: 'Vouchers by date, newest first', summaryAr: 'السندات بالتاريخ، الأحدث أولاً', access: view('vouchers'), paged: true, success: { status: 200, data: 'Voucher', list: true }, example: {} },
  { method: 'get', path: '/api/v1/vouchers/:id', tag: 'Vouchers', summary: 'One voucher', summaryAr: 'سند واحد', access: view('vouchers'), success: { status: 200, data: 'Voucher' }, errors: ['VOUCHER_NOT_FOUND'], example: { params: { id: 1 } } },
  { method: 'post', path: '/api/v1/vouchers/:id/void', tag: 'Vouchers', summary: 'Void a voucher (who, when, why are kept)', summaryAr: 'إلغاء سند مع السبب', access: perm('vouchers.manage'), body: voidBody, success: { status: 200, data: 'Voucher' }, errors: ['INVALID_ID', 'VOID_REASON_REQUIRED', 'NOT_FOUND', 'ALREADY_VOID'], example: { params: { id: 1 }, body: { reason: 'أُدخل مرتين' } } },
  { method: 'delete', path: '/api/v1/vouchers/:id', tag: 'Vouchers', summary: 'Always refused: vouchers are voided, never deleted', summaryAr: 'مرفوض دائماً: السندات تُلغى ولا تُحذف', access: perm('vouchers.manage'), success: null, errors: ['VOUCHER_DELETE_NOT_ALLOWED'], example: { params: { id: 1 }, status: 405 } },

  // ------------------------------------------------------------ held carts
  { method: 'post', path: '/api/v1/held-carts', tag: 'Held carts', summary: 'Put a cart on hold', summaryAr: 'تعليق طلب', access: perm('pos.hold'), body: heldCartBody, success: { status: 201, data: 'HeldCart' }, errors: [VALIDATION], example: { body: { label: 'طاولة 4', items: [{ product_id: 1, qty: 2 }] } } },
  { method: 'get', path: '/api/v1/held-carts', tag: 'Held carts', summary: 'All held carts, newest first', summaryAr: 'الطلبات المعلقة', access: view('heldCarts'), success: { status: 200, data: 'HeldCart', list: true }, example: {} },
  { method: 'delete', path: '/api/v1/held-carts/:id', tag: 'Held carts', summary: 'Take a cart back or drop it', summaryAr: 'استرجاع طلب معلق أو حذفه', access: perm('pos.hold'), success: { status: 204 }, example: { params: { id: 1 } } },

  // -------------------------------------------------------- invoices (sales)
  { method: 'post', path: '/api/v1/invoices', tag: 'Invoices', summary: 'Sell (checkout); requires an Idempotency-Key', summaryAr: 'بيع (يتطلب مفتاح منع التكرار)', access: perm('pos.access'), body: checkoutBody, headers: [IDEMPOTENCY_HEADER], success: { status: 201, data: 'Invoice' }, errors: ['IDEMPOTENCY_KEY_REQUIRED', 'INVALID_IDEMPOTENCY_KEY', 'IDEMPOTENCY_KEY_REUSED', 'INVALID_DOCUMENT_TYPE', VALIDATION, 'DISCOUNT_NOT_ALLOWED', 'CUSTOMER_NOT_FOUND', 'CUSTOMER_REQUIRED', 'CUSTOMER_VAT_INVALID', 'SHIFT_REQUIRED', 'SHIFT_EXPIRED', 'INVALID_QTY', 'PRODUCT_NOT_FOUND', 'PRODUCT_NOT_SELLABLE', 'INSUFFICIENT_STOCK', 'INVALID_SPLIT', 'AMOUNT_TOO_LARGE'], example: { headers: { 'Idempotency-Key': '3f1c2a9e-7b4d-4c1e-9a2b-1f0e9d8c7b6a' }, body: { items: [{ product_id: 1, qty: 2 }], payment_method: 'split', cash_amount: 10, order_type: 'takeaway', invoice_subtype: '0200000', discount_total: 0 } } },
  { method: 'get', path: '/api/v1/invoices', tag: 'Invoices', summary: 'Sales and credit notes with lines, newest first, each sale with the credit note that returned it (returned_by); filters: q (a part of the number, the customer name or VAT number, or the public id), from, to (Riyadh business dates), type (388, 381), payment (cash, card, split)', summaryAr: 'فواتير البيع والإشعارات الدائنة، الأحدث أولاً، مع الإشعار الذي أرجع كل فاتورة؛ بحث بالرقم أو العميل وفلترة بالتاريخ والنوع وطريقة الدفع', access: view('invoices'), paged: true, success: { status: 200, data: 'LedgerInvoice', list: true }, errors: [VALIDATION], example: { query: { q: 'INV', type: '388', payment: 'cash' } } },
  { method: 'get', path: '/api/v1/invoices/export', tag: 'Invoices', summary: "The ledger's CSV file (R6.4): every document the ledger's filters keep (q, from, to, type, payment), oldest first, headers only (no lines, no cost), at most limit (50,000); row_count is how many they keep in all", summaryAr: 'كل فواتير الدفتر المطابقة للبحث والفلاتر لملف CSV، الأقدم أولاً، حتى 50,000 فاتورة، مع عدد المطابق كله', access: perm('reports.view'), success: { status: 200, data: 'InvoiceExport' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-12-31', type: '388' } } },
  { method: 'get', path: '/api/v1/invoices/summary', tag: 'Invoices', summary: "The sales screen's figures (owner 2026-12-15): every document the ledger's filters (q, from, to, type, payment) keep, credit notes taken off: sales and returns, VAT, cash and card, before VAT, and the profit from each line's cost when sold (gross_profit and profit_margin null for a user who may not see costs)", summaryAr: 'أرقام شاشة المبيعات: مجموع ما تبقيه فلاتر الدفتر من كل الفواتير بعد المرتجعات، والربح من تكلفة لحظة البيع لمن يحق له رؤية التكلفة', access: view('invoices'), success: { status: 200, data: 'InvoiceSummary' }, errors: [VALIDATION], example: { query: { from: '2026-01-01', to: '2026-12-31' } } },
  { method: 'get', path: '/api/v1/invoices/analytics', tag: 'Invoices', summary: "The sales screen's analytics for the ledger's filters: each business day (newest first) and each product by net revenue, credit notes taken off; cost, profit and margin null for a user who may not see costs", summaryAr: 'تحليلات شاشة المبيعات لفلاتر الدفتر: كل يوم عمل وكل صنف بعد المرتجعات، والتكلفة والربح لمن يحق له', access: view('invoices'), success: { status: 200, data: 'InvoiceAnalytics' }, errors: [VALIDATION], example: { query: { payment: 'cash' } } },
  { method: 'get', path: '/api/v1/invoices/by-customer', tag: 'Invoices', summary: "Each customer's documents, all of them: how many sales, and what it bought less what it returned (customers without any are left out)", summaryAr: 'لكل عميل: عدد فواتير البيع وصافي مشترياته بعد المرتجعات، من كل فواتيره', access: view('invoices'), success: { status: 200, data: 'CustomerSalesTotals', list: true }, example: {} },
  { method: 'get', path: '/api/v1/invoices/:id', tag: 'Invoices', summary: 'One invoice or credit note with its lines', summaryAr: 'فاتورة واحدة', access: view('invoices'), success: { status: 200, data: 'Invoice' }, errors: ['INVOICE_NOT_FOUND'], example: { params: { id: 1 } } },
  { method: 'post', path: '/api/v1/invoices/:id/credit-note', tag: 'Invoices', summary: 'Reverse a whole sale, once (no restock, D5)', summaryAr: 'إشعار دائن لفاتورة كاملة مرة واحدة (دون إرجاع المخزون)', access: perm('sales.return'), success: { status: 201, data: 'Invoice' }, errors: ['SHIFT_REQUIRED', 'SHIFT_EXPIRED', 'INVOICE_NOT_FOUND', 'NOT_A_SALES_INVOICE', 'ALREADY_RETURNED'], example: { params: { id: 1 } } },

  // The shift's close, once the sales above are in it: the answer is its report.
  { method: 'post', path: '/api/v1/shifts/:id/close', tag: 'Shifts', summary: "Close the open shift with the cash counted and, if typed, the card terminal's total: answers the shift report, with the expected amounts and the differences, kept as they are", summaryAr: 'إغلاق الوردية بالنقد المعدود ومجموع جهاز مدى إن كُتب، والجواب تقرير الوردية بالفرق', access: perm('shifts.operate'), body: closeShiftBody, success: { status: 200, data: 'ShiftDetails' }, errors: ['INVALID_ID', VALIDATION, 'SHIFT_NOT_FOUND', 'SHIFT_CLOSED'], example: { params: { id: 1 }, body: { counted_cash: 120, card_terminal_total: 0 } } },

  // ----------------------------------------------------------- deletions
  { method: 'delete', path: '/api/v1/settings/logo', tag: 'Settings', summary: 'Remove the restaurant logo; answers with the settings', summaryAr: 'حذف شعار المطعم', access: perm('settings.manage'), success: { status: 200, data: 'OrganizationSettings' }, example: {} },
  // Owner, 2026-12-12: product 1 has sales and movements, so it is disabled (and its category can go), not deleted; enabled again after.
  { method: 'post', path: '/api/v1/products/:id/deactivate', tag: 'Products', summary: 'Disable a product: off the till, the forms and the stock reports; its documents keep it', summaryAr: 'تعطيل صنف: يختفي من البيع والنماذج وتقارير المخزون وتبقى مستنداته', access: perm('inventory.manage'), success: { status: 200, data: 'Product' }, errors: ['PRODUCT_NOT_FOUND'], example: { params: { id: 1 } } },
  { method: 'delete', path: '/api/v1/products/:id', tag: 'Products', summary: 'Delete a product for good, only with no sale, purchase or stock movement (an opening stock is one) and in no recipe; otherwise 409: disable it', summaryAr: 'حذف صنف نهائياً إن لم تكن عليه أي حركة، وإلا يُعطَّل', access: perm('inventory.manage'), success: { status: 204 }, errors: ['PRODUCT_HAS_RECORDS', 'PRODUCT_IN_RECIPE'], example: { params: { id: 1 }, status: 409 } },
  { method: 'delete', path: '/api/v1/categories/:id', tag: 'Categories', summary: 'Delete a category without active products', summaryAr: 'حذف تصنيف بلا أصناف نشطة', access: perm('inventory.manage'), success: { status: 204 }, errors: ['CATEGORY_NOT_FOUND', 'CATEGORY_IN_USE'], example: { params: { id: 1 } } },
  // Its category was deleted meanwhile: enabling finds or makes it again by name.
  { method: 'post', path: '/api/v1/products/:id/activate', tag: 'Products', summary: 'Enable a disabled product again (its category made again by name if it was deleted)', summaryAr: 'تفعيل صنف معطّل', access: perm('inventory.manage'), success: { status: 200, data: 'Product' }, errors: ['PRODUCT_NOT_FOUND'], example: { params: { id: 1 } } },
  { method: 'delete', path: '/api/v1/roles/:id', tag: 'Roles', summary: 'Delete a role without users', summaryAr: 'حذف دور بلا مستخدمين', access: perm('users.manage'), success: { status: 204 }, errors: ['ROLE_NOT_FOUND', 'SYSTEM_ROLE', 'ROLE_IN_USE'], example: { params: { id: 5 } } },
  { method: 'delete', path: '/api/v1/users/:id', tag: 'Users', summary: 'Delete a user account that has no records (and its sessions); otherwise deactivate it', summaryAr: 'حذف حساب مستخدم لا سجلات له (وإلا يُعطَّل)', access: perm('users.manage'), success: { status: 204 }, errors: ['USER_NOT_FOUND', 'CANNOT_DELETE_SELF', 'USER_HAS_RECORDS'], example: { params: { id: 2 } } },
  { method: 'post', path: '/api/v1/auth/logout', tag: 'Auth', summary: 'Sign out this session (and clear its cookies)', summaryAr: 'تسجيل الخروج (ويمسح cookie الجلسة)', access: session, success: { status: 204 }, example: {} },
];

export const PAGING = { defaultSize: PAGE_SIZE_DEFAULT, maxSize: PAGE_SIZE_MAX };
