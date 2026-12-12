import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, getBootstrap, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

describe('GET /api/public/invoices/:uuid', () => {
  let t: TestApp;
  let uuid: string;
  let adminToken: string;

  beforeAll(async () => {
    t = await createTestApp();
    adminToken = await registerFirstAdmin(t.app);
    const body = await getBootstrap(t.app, adminToken);
    uuid = body.invoices[0].uuid;
  });
  afterAll(() => t.cleanup());

  it('serves a limited public view of an invoice without authentication', async () => {
    const res = await request(t.app).get(`/api/public/invoices/${uuid}`);
    expect(res.status).toBe(200);

    const { invoice, store } = res.body;
    expect(invoice.uuid).toBe(uuid);
    expect(invoice.items.length).toBeGreaterThan(0);
    expect(invoice).not.toHaveProperty('id');
    expect(invoice).not.toHaveProperty('xml_content');
    expect(invoice).not.toHaveProperty('invoice_hash');
    expect(invoice).not.toHaveProperty('qr_tlv_base64');
    expect(store).toHaveProperty('name_ar');
    expect(store).toHaveProperty('vat_number');
    expect(store).not.toHaveProperty('private_key_pem');
    expect(store).not.toHaveProperty('pcsid_secret');

    // SEC-14 fixed in R1.9: the page never shows the buyer VAT number, so it is not sent.
    expect(invoice).not.toHaveProperty('customer_vat');
    // Lines carry no internal ids either.
    for (const item of invoice.items) {
      expect(Object.keys(item).sort()).toEqual(
        ['discount', 'line_subtotal', 'line_total', 'line_vat', 'name_ar', 'name_en', 'qty', 'sku',
          'tax_category', 'tax_rate', 'unit_ar', 'unit_price'].sort()
      );
    }
  });

  it('asks search engines not to index it (R1.9)', async () => {
    const res = await request(t.app).get(`/api/public/invoices/${uuid}`);
    expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
  });

  it('returns 404 for an unknown uuid and 400 for an oversized identifier', async () => {
    expect((await request(t.app).get('/api/public/invoices/00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await request(t.app).get(`/api/public/invoices/${'x'.repeat(81)}`)).status).toBe(400);
  });
  // The settings' switches (owner, 2026-12-12, options 3 and 4a).
  it('leaves out the lines the receipt hides', async () => {
    const before = (await request(t.app).get(`/api/public/invoices/${uuid}`)).body.store;
    expect(before.vat_number).not.toBe('');
    const off = { print_vat_number: 0, print_cr_number: 0, print_address: 0, print_name_en: 0, print_cashier: 0 };
    expect((await request(t.app).put('/api/settings').set(bearer(adminToken)).send(off)).status).toBe(200);

    const res = await request(t.app).get(`/api/public/invoices/${uuid}`);
    expect(res.status).toBe(200);
    expect(res.body.store).toMatchObject({ name_ar: before.name_ar, name_en: '', vat_number: '', cr_number: '', street_ar: '', building_no: '', city_ar: '', postal_code: '' });
    expect(res.body.invoice).not.toHaveProperty('cashier_name');

    const on = Object.fromEntries(Object.keys(off).map((key) => [key, 1]));
    expect((await request(t.app).put('/api/settings').set(bearer(adminToken)).send(on)).status).toBe(200);
    expect((await request(t.app).get(`/api/public/invoices/${uuid}`)).body.store).toEqual(before);
  });

  it('answers that the link is off, for every invoice, until it is turned on again', async () => {
    expect((await request(t.app).put('/api/settings').set(bearer(adminToken)).send({ public_link_enabled: 0 })).status).toBe(200);
    const res = await request(t.app).get(`/api/public/invoices/${uuid}`);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'PUBLIC_LINK_DISABLED' });
    expect(res.body).not.toHaveProperty('invoice');

    expect((await request(t.app).put('/api/settings').set(bearer(adminToken)).send({ public_link_enabled: 1 })).status).toBe(200);
    expect((await request(t.app).get(`/api/public/invoices/${uuid}`)).status).toBe(200);
  });
});
