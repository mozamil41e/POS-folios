import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { ADMIN, bearer, createTestApp, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// The latest invoices (sent with every sale and every workspace load) are read
// one page at a time, never the whole table (2026-12-04). With the cashier's
// name joined first, MySQL 8+ hash-joined every invoice before keeping the
// latest 100: 3.9 s per sale with a million invoices, 2 ms with the page read
// first. The rows the database reads (its Handler_read_* counters, on MySQL
// and MariaDB alike) show which way the query went.
const BULK = 5000;
let t: TestApp;
let firstSale: number;

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  const token = await registerFirstAdmin(t.app);
  const product = (await request(t.app).post('/api/products').set(bearer(token)).send({ sku: 'DISH', name_ar: 'طبق', kind: 'dish', sell_price: 20, tax_rate: 15 })).body.product.id;
  const sell = () =>
    request(t.app).post('/api/invoices').set(bearer(token)).send({ items: [{ product_id: product, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 });
  firstSale = (await sell()).body.invoice.id;
  // Many older invoices, copies of the first (without lines), then one more real sale on top.
  const digit = '(SELECT 0 AS d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
  const columns =
    'invoice_type_code, invoice_subtype, payment_method, cash_amount, card_amount, customer_name, subtotal, discount_total, vat_total, grand_total, created_at, business_date, created_by, seller_name_ar, seller_name_en, seller_vat_number, seller_cr_number, seller_street_ar, seller_building_no, seller_city_ar, seller_postal_code, seller_country_code';
  await t.run(
    `INSERT INTO invoices (uuid, invoice_number, ${columns})
     SELECT UUID(), CONCAT('BULK-', s.n), ${columns}
     FROM invoices
     CROSS JOIN (SELECT a.d + b.d * 10 + c.d * 100 + e.d * 1000 AS n FROM ${digit} a CROSS JOIN ${digit} b CROSS JOIN ${digit} c CROSS JOIN ${digit} e) s
     WHERE invoices.id = ? AND s.n < ?`,
    [firstSale, BULK]
  );
  await sell();
});
afterAll(() => t.cleanup());

describe('the latest invoices', () => {
  it('reads one page, not the whole table', async () => {
    const { kysely } = await import('../../server/src/db/kysely.ts');
    const { invoices } = await import('../../server/src/modules/sales/repository.ts');
    const { sql } = await import('kysely');
    // One connection, so the counters are this query's own.
    const { page, read } = await kysely.connection().execute(async (db) => {
      const rowsRead = async () => {
        const { rows } = await sql<{ Variable_name: string; Value: string }>`SHOW SESSION STATUS LIKE 'Handler_read%'`.execute(db);
        return rows.reduce((sum, row) => sum + Number(row.Value), 0);
      };
      const before = await rowsRead();
      const latest = await invoices.list(db);
      return { page: latest, read: (await rowsRead()) - before };
    });
    expect(page).toHaveLength(100);
    // Far below the table's 5,002 invoices: the page, the cashiers, the lines.
    expect(read).toBeLessThan(BULK / 5);
  });

  it('still lists them newest first, with their cashier and lines, page by page', async () => {
    const { kysely } = await import('../../server/src/db/kysely.ts');
    const { invoices } = await import('../../server/src/modules/sales/repository.ts');
    const total = BULK + 2;
    const first = await invoices.list(kysely, 10, 0);
    const second = await invoices.list(kysely, 10, 10);
    const ids = [...first, ...second].map((i) => i.id);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    expect(new Set(ids).size).toBe(20);
    expect(first[0]).toMatchObject({ cashier_name: ADMIN.full_name, grand_total: 20 });
    expect(first[0].items).toHaveLength(1);
    const oldest = await invoices.list(kysely, 10, total - 1);
    expect(oldest.map((i) => i.id)).toEqual([firstSale]);
    expect(oldest[0].items).toHaveLength(1);
  });
});
