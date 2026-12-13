import crypto from 'node:crypto';
import { riyadhDate } from '../../../../shared/dates.ts';
import { roundMoney, saleLineAmounts, saleTotals } from '../../../../shared/money.ts';
import { categories } from '../../modules/inventory/repository.ts';
import { unitForText } from '../../modules/inventory/units.ts';
import { settings } from '../../modules/settings/repository.ts';
import type { Executor } from '../kysely.ts';
import { nextDocumentNumber } from '../sequences.ts';

/**
 * Demo data for local development and the automated tests only (R1.7, H4);
 * on MySQL / MariaDB since R3.3 (it was src/server/demo-data.ts on SQLite).
 * Production starts empty and never calls this. Run it on an empty
 * development database with `npm run seed:dev`. Names are fictional; amounts
 * and the order of the rows are fixed because the tests rely on them
 * (tests/helpers/app.ts SEED: product ids 1 to 14 on a new database).
 * Restaurant-style demo data comes with the recipe inventory (R5).
 */

/** Tables that hold the restaurant's own records. Roles, settings and users are not demo data. */
const BUSINESS_TABLES = [
  'categories',
  'products',
  'stock_movements',
  'customers',
  'suppliers',
  'purchases',
  'invoices',
  'vouchers',
  'held_carts',
] as const;

export async function hasBusinessData(db: Executor): Promise<boolean> {
  for (const table of BUSINESS_TABLES) {
    if (await db.selectFrom(table).select((eb) => eb.lit(1).as('one')).limit(1).executeTakeFirst()) return true;
  }
  return false;
}

/**
 * Fills an empty database with the demo workspace in one transaction.
 * Returns false (and changes nothing) when any business data already exists.
 * Throws in production so demo records can never reach a real restaurant.
 */
export async function seedDemoData(db: Executor): Promise<boolean> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('DEMO_DATA_IN_PRODUCTION');
  }
  if (await hasBusinessData(db)) return false;
  await db.transaction().execute(async (trx) => {
    await seedDemoSettings(trx);
    const products = await seedDemoProducts(trx);
    await linkDemoCategories(trx);
    const customers = await seedDemoCustomers(trx);
    await seedInitialInvoices(trx, products, customers);
    await seedInitialSuppliersAndPurchases(trx, products);
    await seedInitialVouchers(trx);
  });
  return true;
}

interface SeededProduct {
  id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  cost_price: number;
  sell_price: number;
  tax_rate: number;
  tax_category: 'S' | 'Z' | 'E';
}

/** Only replaces the neutral defaults, never values someone has already entered. */
async function seedDemoSettings(trx: Executor): Promise<void> {
  await trx
    .updateTable('organization_settings')
    .set({
      name_ar: 'مطعم ميزان التجريبي',
      name_en: 'Mizan Demo Restaurant',
      vat_number: '300000000000003',
      cr_number: '1010648291',
      street_ar: 'طريق تجريبي - حي تجريبي',
      building_no: '4218',
      city_ar: 'الرياض',
      postal_code: '12214',
    })
    .where('id', '=', 1)
    .where('vat_number', '=', '')
    .execute();
}

const SEED_PRODUCTS = [
  ['6281007001014', 'حليب طازج كامل الدسم 2 لتر', 'Fresh Whole Milk 2L', 'الألبان والمشروبات', 'Dairy & Beverages', 'عبوة', 'Bottle', 9.5, 11.74, 15, 'S', 64, 15, '2026-12-05'],
  ['6281007002028', 'أرز بسمتي هندي فاخر 5 كجم', 'Premium Basmati Rice 5kg', 'المواد الغذائية', 'Groceries', 'كيس', 'Bag', 36.0, 42.61, 15, 'S', 32, 10, '2027-08-15'],
  ['6281007003035', 'زيت زيتون بكر ممتاز 500 مل', 'Extra Virgin Olive Oil 500ml', 'الزيوت والتوابل', 'Oils & Spices', 'زجاجة', 'Bottle', 24.0, 30.43, 15, 'S', 18, 8, '2027-05-20'],
  ['6281007004042', 'تمور خضري ملكي فاخر 1 كجم', 'Royal Khudri Dates 1kg', 'التمور والمكسرات', 'Dates & Nuts', 'علبة', 'Box', 18.0, 24.35, 15, 'S', 27, 10, '2027-03-01'],
  ['6281007005059', 'قهوة عربية شقراء بالهيل 500 جم', 'Saudi Arabic Coffee Cardamom 500g', 'القهوة والشاي', 'Coffee & Tea', 'عبوة', 'Pack', 22.0, 29.57, 15, 'S', 9, 12, '2027-06-30'],
  ['6281007006066', 'مياه شرب نقية 24 × 330 مل', 'Pure Drinking Water 24x330ml', 'الألبان والمشروبات', 'Dairy & Beverages', 'كرتون', 'Carton', 10.5, 13.91, 15, 'S', 95, 20, '2027-11-10'],
  ['6281007007073', 'خبز توست أبيض شرائح', 'White Sliced Toast Bread', 'المخبوزات', 'Bakery', 'كيس', 'Pack', 3.5, 4.78, 15, 'S', 14, 15, '2026-11-28'],
  ['6281007008080', 'لبن طازج قليل الدسم 1 لتر', 'Fresh Low-Fat Laban 1L', 'الألبان والمشروبات', 'Dairy & Beverages', 'عبوة', 'Bottle', 5.2, 6.96, 15, 'S', 42, 12, '2026-12-03'],
  ['6281007009097', 'زبادي طازج عائلي 1 كجم', 'Family Fresh Yogurt 1kg', 'الألبان والمشروبات', 'Dairy & Beverages', 'عبوة', 'Tub', 6.8, 8.7, 15, 'S', 7, 10, '2026-12-02'],
  ['6281007010109', 'مسحوق غسيل أوتوماتيك 2.5 كجم', 'Automatic Laundry Detergent 2.5kg', 'المنظفات والعناية', 'Home Care', 'كيس', 'Bag', 25.0, 33.91, 15, 'S', 21, 8, null],
  ['6281007011116', 'معجون طماطم مركز 8 × 135 جم', 'Concentrated Tomato Paste 8x135g', 'المواد الغذائية', 'Groceries', 'شدة', 'Pack', 11.0, 14.78, 15, 'S', 48, 12, '2027-09-12'],
  ['6281007012123', 'طحينة سمسم نقية 500 جم', 'Pure Sesame Tahina 500g', 'المواد الغذائية', 'Groceries', 'برطمان', 'Jar', 14.5, 19.13, 15, 'S', 16, 8, '2027-04-18'],
  ['6281007013130', 'شاي أحمر خيط 100 كيس', 'Black Tea Bags 100ct', 'القهوة والشاي', 'Coffee & Tea', 'علبة', 'Box', 13.0, 16.52, 15, 'S', 35, 10, '2028-01-10'],
  ['6281007014147', 'عصير برتقال طبيعي طازج 1.5 لتر', 'Fresh Orange Juice 1.5L', 'الألبان والمشروبات', 'Dairy & Beverages', 'عبوة', 'Bottle', 8.0, 10.43, 15, 'S', 0, 10, '2026-11-30'],
] as const;

async function seedDemoProducts(trx: Executor): Promise<SeededProduct[]> {
  const now = new Date().toISOString();
  const seeded: SeededProduct[] = [];
  for (const p of SEED_PRODUCTS) {
    const [sku, nameAr, nameEn, categoryAr, categoryEn, unitAr, unitEn, cost, sell, taxRate, taxCategory, stock, minStock, expiry] = p;
    // Each product in the unit its text names (owner, 2026-12-13), as migration 011 gave the products of that day.
    const { unit } = await unitForText(trx, unitAr, unitEn, now);
    const result = await trx
      .insertInto('products')
      .values({
        sku,
        name_ar: nameAr,
        name_en: nameEn,
        category_ar: categoryAr,
        category_en: categoryEn,
        unit_ar: unitAr,
        unit_en: unitEn,
        base_unit_id: unit.id,
        cost_price: cost,
        sell_price: sell,
        tax_rate: taxRate,
        tax_category: taxCategory,
        stock_qty: stock,
        min_stock_alert: minStock,
        expiry_date: expiry,
        active: 1,
        created_at: now,
        updated_at: now,
      })
      .executeTakeFirstOrThrow();
    const id = Number(result.insertId);
    await trx
      .insertInto('stock_movements')
      .values({
        product_id: id,
        type: 'purchase',
        qty_delta: stock,
        balance_after: stock,
        reference_no: 'INIT-OPENING',
        notes: 'رصيد افتتاحي للمخزون',
        created_at: now,
        unit_cost: cost,
      })
      .execute();
    seeded.push({
      id,
      sku,
      name_ar: nameAr,
      name_en: nameEn,
      unit_ar: unitAr,
      cost_price: cost,
      sell_price: sell,
      tax_rate: taxRate,
      tax_category: taxCategory,
    });
  }
  return seeded;
}

/** The demo categories, from the products' category names (R1.11c), in first-seen order. */
async function linkDemoCategories(trx: Executor): Promise<void> {
  const rows = await trx.selectFrom('products').select(['id', 'category_ar', 'category_en']).orderBy('id', 'asc').execute();
  for (const row of rows) {
    const { category } = await categories.findOrCreate(trx, row.category_ar, row.category_en);
    await trx
      .updateTable('products')
      .set({ category_id: category.id })
      .where('id', '=', row.id)
      .execute();
  }
}

interface SeededCustomer {
  id: number;
  name_ar: string;
  vat_number: string;
}

async function seedDemoCustomers(trx: Executor): Promise<SeededCustomer[]> {
  const now = new Date().toISOString();
  const list = [
    ['شركة الضيافة التجريبية', 'Demo Hospitality Co.', '300000000000013', '1010554321', 'الرياض - حي الملقا', '0551234567'],
    ['مؤسسة تجارية تجريبية', 'Demo Trading Est.', '300000000000023', '4030228811', 'جدة - حي الروضة', '0509876543'],
    ['مخبز تجريبي', 'Demo Bakery', '300000000000033', '2050119933', 'الدمام - حي الشاطئ', '0543219876'],
  ] as const;
  const seeded: SeededCustomer[] = [];
  for (const [nameAr, nameEn, vat, cr, address, phone] of list) {
    const result = await trx
      .insertInto('customers')
      .values({ name_ar: nameAr, name_en: nameEn, vat_number: vat, cr_number: cr, address_ar: address, phone, created_at: now })
      .executeTakeFirstOrThrow();
    seeded.push({ id: Number(result.insertId), name_ar: nameAr, vat_number: vat });
  }
  return seeded;
}

async function seedInitialVouchers(trx: Executor): Promise<void> {
  const now = new Date();
  const today = riyadhDate(now);
  const yesterday = riyadhDate(new Date(now.getTime() - 86_400_000));
  const created = now.toISOString();
  const list = [
    ['RCV', 'receipt', 'cash', 'عهدة الصندوق الافتتاحية', 'تغذية درج الكاشير', 1000, 'رصيد افتتاحي نقدي لدرج نقطة البيع', yesterday],
    ['PAY', 'payment', 'cash', 'مزوّد خدمات الكهرباء', 'مصروفات تشغيلية', 280, 'فاتورة خدمات ومستلزمات تغليف', today],
    ['PAY', 'payment', 'bank', 'خدمة توصيل تجريبية', 'نقل وشحن', 150, 'تكلفة توصيل طلبات عملاء', today],
  ] as const;
  for (const [type, voucherType, channel, party, category, amount, notes, date] of list) {
    await trx
      .insertInto('vouchers')
      .values({
        voucher_number: await nextDocumentNumber(trx, type),
        voucher_type: voucherType,
        payment_channel: channel,
        party_name: party,
        category,
        amount,
        notes,
        voucher_date: date,
        created_at: created,
      })
      .execute();
  }
}

async function seedInitialInvoices(trx: Executor, products: SeededProduct[], customers: SeededCustomer[]): Promise<void> {
  const samples = [
    {
      offsetMinutes: 145,
      subtype: '0200000',
      payment: 'card',
      customer: null,
      lines: [
        { product: products[0], qty: 2 },
        { product: products[5], qty: 1 },
        { product: products[6], qty: 2 },
      ],
    },
    {
      offsetMinutes: 65,
      subtype: '0100000',
      payment: 'card',
      customer: customers[0],
      lines: [
        { product: products[1], qty: 4 },
        { product: products[2], qty: 3 },
        { product: products[10], qty: 5 },
      ],
    },
    {
      offsetMinutes: 18,
      subtype: '0200000',
      payment: 'cash',
      customer: null,
      lines: [
        { product: products[3], qty: 1 },
        { product: products[4], qty: 1 },
        { product: products[12], qty: 2 },
      ],
    },
  ] as const;

  for (const s of samples) {
    const createdAtDate = new Date(Date.now() - s.offsetMinutes * 60_000);
    const invoiceNumber = await nextDocumentNumber(trx, 'INV');
    // As the checkout computes it: prices include VAT (D5).
    const items = s.lines.map((l) => {
      const amounts = saleLineAmounts(l.product.sell_price, l.qty, l.product.tax_rate);
      return { product: l.product, qty: l.qty, lineSub: amounts.subtotal, lineVat: amounts.vat, lineTotal: amounts.total };
    });
    const totals = saleTotals(items.map((i) => ({ subtotal: i.lineSub, vat: i.lineVat, total: i.lineTotal })), 0);
    const subtotal = totals.subtotal;
    const vatTotal = totals.vat;
    const grandTotal = totals.total;

    const result = await trx
      .insertInto('invoices')
      .values({
        uuid: crypto.randomUUID(),
        invoice_number: invoiceNumber,
        invoice_type_code: '388',
        invoice_subtype: s.subtype,
        payment_method: s.payment,
        cash_amount: s.payment === 'cash' ? grandTotal : 0,
        card_amount: s.payment === 'card' ? grandTotal : 0,
        customer_id: s.customer?.id ?? null,
        customer_name: s.customer ? s.customer.name_ar : 'عميل نقدي / Cash Customer',
        customer_vat: s.customer ? s.customer.vat_number : '',
        subtotal,
        discount_total: 0,
        vat_total: vatTotal,
        grand_total: grandTotal,
        related_invoice_number: null,
        created_at: createdAtDate.toISOString(),
        business_date: riyadhDate(createdAtDate),
        // No user made the demo data: created_by stays NULL (R3.4).
        ...(await settings.seller(trx)),
      })
      .executeTakeFirstOrThrow();
    const invoiceId = Number(result.insertId);
    for (const item of items) {
      await trx
        .insertInto('invoice_items')
        .values({
          invoice_id: invoiceId,
          product_id: item.product.id,
          sku: item.product.sku,
          name_ar: item.product.name_ar,
          name_en: item.product.name_en,
          unit_ar: item.product.unit_ar,
          qty: item.qty,
          unit_price: item.product.sell_price,
          discount: 0,
          tax_rate: item.product.tax_rate,
          tax_category: item.product.tax_category,
          line_subtotal: item.lineSub,
          line_vat: item.lineVat,
          line_total: item.lineTotal,
          unit_cost: item.product.cost_price,
        })
        .execute();
    }
  }
}

async function seedInitialSuppliersAndPurchases(trx: Executor, products: SeededProduct[]): Promise<void> {
  const now = new Date().toISOString();
  const suppliers = [
    ['مورّد الألبان التجريبي', 'Demo Dairy Supplier', '300000000000103', '1010084221', '0114700005', 'dairy@supplier.example', 'الرياض - المدينة الصناعية الثانية'],
    ['مورّد المواد الغذائية التجريبي', 'Demo Grocery Supplier', '300000000000203', '4030118944', '0503349911', 'grocery@supplier.example', 'جدة - طريق الملك عبدالعزيز'],
    ['مورّد المنتجات الزراعية التجريبي', 'Demo Farm Produce Supplier', '300000000000303', '3400005112', '0558812200', 'farm@supplier.example', 'سكاكا'],
  ] as const;
  const supplierIds: number[] = [];
  for (const [nameAr, nameEn, vat, cr, phone, email, address] of suppliers) {
    const result = await trx
      .insertInto('suppliers')
      .values({ name_ar: nameAr, name_en: nameEn, vat_number: vat, cr_number: cr, phone, email, address_ar: address, created_at: now })
      .executeTakeFirstOrThrow();
    supplierIds.push(Number(result.insertId));
  }

  const purchases = [
    {
      supplierId: supplierIds[0],
      supplier: suppliers[0],
      invoiceNo: 'SUP-INV-9921',
      status: 'paid',
      notes: 'توريد ألبان أسبوعي',
      daysAgo: 2,
      items: [
        { prod: products[0], qty: 24 },
        { prod: products[7], qty: 18 },
      ],
    },
    {
      supplierId: supplierIds[1],
      supplier: suppliers[1],
      invoiceNo: 'DEMO-441',
      status: 'credit',
      notes: 'فاتورة مشتريات آجلة لمدة 30 يوماً',
      daysAgo: 1,
      items: [
        { prod: products[1], qty: 20 },
        { prod: products[10], qty: 30 },
      ],
    },
  ] as const;

  for (const p of purchases) {
    const at = new Date(Date.now() - 86_400_000 * p.daysAgo);
    const lines = p.items.map((i) => {
      const lineSub = roundMoney(i.qty * i.prod.cost_price);
      const lineVat = roundMoney(lineSub * 0.15);
      return { ...i, lineSub, lineVat, lineTotal: roundMoney(lineSub + lineVat) };
    });
    const subtotal = roundMoney(p.items.reduce((s, i) => s + i.qty * i.prod.cost_price, 0));
    const vatTotal = roundMoney(subtotal * 0.15);
    const grandTotal = roundMoney(subtotal + vatTotal);
    const result = await trx
      .insertInto('purchases')
      .values({
        purchase_number: await nextDocumentNumber(trx, 'PO'),
        supplier_id: p.supplierId,
        supplier_name: p.supplier[0],
        supplier_vat: p.supplier[2],
        supplier_invoice_no: p.invoiceNo,
        payment_status: p.status,
        paid_amount: p.status === 'paid' ? grandTotal : 0,
        subtotal,
        vat_total: vatTotal,
        grand_total: grandTotal,
        notes: p.notes,
        received_at: at.toISOString(),
        created_at: at.toISOString(),
        business_date: riyadhDate(at),
      })
      .executeTakeFirstOrThrow();
    const purchaseId = Number(result.insertId);
    for (const line of lines) {
      await trx
        .insertInto('purchase_items')
        .values({
          purchase_id: purchaseId,
          product_id: line.prod.id,
          sku: line.prod.sku,
          name_ar: line.prod.name_ar,
          name_en: line.prod.name_en,
          qty: line.qty,
          unit_cost: line.prod.cost_price,
          tax_rate: 15,
          line_subtotal: line.lineSub,
          line_vat: line.lineVat,
          line_total: line.lineTotal,
        })
        .execute();
    }
  }
}
