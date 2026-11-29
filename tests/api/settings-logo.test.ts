import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { LOGO_MAX_BYTES } from '../../shared/constants.ts';
import { ADMIN, bearer, createTestApp, createUserWithRole, registerFirstAdmin, SEED, type TestApp } from '../helpers/app.ts';

// The restaurant's logo and the cashier's name on the receipt (owner,
// 2026-11-30). The logo lives in the database (Hostinger replaces the app's
// folder on every deploy) and never travels with the settings.
let t: TestApp;
let admin: string;
let cashier: { token: string; userId: number };

beforeAll(async () => {
  t = await createTestApp();
  admin = await registerFirstAdmin(t.app);
  cashier = await createUserWithRole(t.app, admin, 'cashier', 'cashier@logo.test');
});
afterAll(() => t.cleanup());

const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);
const dataUrl = (type: string, bytes: Buffer) => `data:${type};base64,${bytes.toString('base64')}`;
const putLogo = (image: unknown, token = admin) => request(t.app).put('/api/v1/settings/logo').set(bearer(token)).send({ image });

describe('the restaurant logo', () => {
  it('is saved, served as an image for a year under its versioned link, and never sent with the settings', async () => {
    const res = await putLogo(dataUrl('image/png', PNG_BYTES));
    expect(res.status).toBe(200);
    const version = res.body.data.logo_updated_at as string;
    expect(version).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(res.body.data).not.toHaveProperty('logo');

    const image = await request(t.app).get(`/api/public/logo?v=${encodeURIComponent(version)}`).buffer(true);
    expect(image.status).toBe(200);
    expect(image.headers['content-type']).toBe('image/png');
    expect(image.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(Buffer.compare(image.body as Buffer, PNG_BYTES)).toBe(0);

    const boot = await request(t.app).get('/api/bootstrap').set(bearer(cashier.token));
    expect(boot.body.settings.logo_updated_at).toBe(version);
    expect(JSON.stringify(boot.body)).not.toContain(PNG_BYTES.toString('base64'));
  });

  it('logs the change and its size, never the image', async () => {
    const log = await t.one<{ action: string; details: string }>('SELECT action, details FROM audit_logs ORDER BY id DESC LIMIT 1');
    expect(log?.action).toBe('settings.update');
    expect(JSON.parse(log?.details ?? '{}')).toEqual({ logo: 'updated', bytes: PNG_BYTES.length });
  });

  it('is shown on the public invoice page by its version', async () => {
    const sale = await request(t.app)
      .post('/api/invoices')
      .set(bearer(cashier.token))
      .send({ items: [{ product_id: SEED.water.id, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 });
    const page = await request(t.app).get(`/api/public/invoices/${sale.body.invoice.uuid}`);
    expect(page.body.store.logo_updated_at).toMatch(/^\d{4}-/);
  });

  it('refuses what is not a PNG, JPEG or WebP image, or is too large', async () => {
    const expectInvalid = async (image: unknown, reason: string) => {
      const res = await putLogo(image);
      expect({ status: res.status, details: res.body.error?.details }).toEqual({ status: 400, details: { field: 'image', reason } });
    };
    await expectInvalid(undefined, 'REQUIRED');
    await expectInvalid(dataUrl('image/gif', Buffer.from('GIF89a')), 'INVALID_CHOICE');
    await expectInvalid(dataUrl('image/svg+xml', Buffer.from('<svg/>')), 'INVALID_CHOICE');
    // Says PNG, is not one.
    await expectInvalid(dataUrl('image/png', Buffer.from('not an image at all')), 'INVALID_CHOICE');
    await expectInvalid(dataUrl('image/png', Buffer.concat([PNG_BYTES, Buffer.alloc(LOGO_MAX_BYTES)])), 'TOO_LARGE');
  });

  it('is changed only with settings.manage', async () => {
    expect((await putLogo(dataUrl('image/png', PNG_BYTES), cashier.token)).status).toBe(403);
    expect((await request(t.app).delete('/api/v1/settings/logo').set(bearer(cashier.token))).status).toBe(403);
  });

  it('can be removed, and then there is none to serve', async () => {
    const res = await request(t.app).delete('/api/v1/settings/logo').set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data.logo_updated_at).toBeNull();
    expect((await request(t.app).get('/api/public/logo')).status).toBe(404);
    const log = await t.one<{ details: string }>('SELECT details FROM audit_logs ORDER BY id DESC LIMIT 1');
    expect(JSON.parse(log?.details ?? '{}')).toEqual({ logo: 'removed' });
  });
});

describe("the cashier's name on the receipt", () => {
  it('comes with the invoice in the till answer, the lists and the v1 read', async () => {
    const sale = await request(t.app)
      .post('/api/invoices')
      .set(bearer(cashier.token))
      .send({ items: [{ product_id: SEED.water.id, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 });
    expect(sale.body.invoice.cashier_name).toBe('cashier user');
    const v1 = await request(t.app).get(`/api/v1/invoices/${sale.body.invoice.id}`).set(bearer(admin));
    expect(v1.body.data.cashier_name).toBe('cashier user');
    const list = await request(t.app).get('/api/v1/invoices').set(bearer(admin));
    expect((list.body.data as Array<{ id: number; cashier_name: string | null }>).find((i) => i.id === sale.body.invoice.id)?.cashier_name).toBe('cashier user');
  });

  it('is empty on invoices from before the audit trail, and never on the public page', async () => {
    const demo = await request(t.app).get('/api/v1/invoices/1').set(bearer(admin));
    expect(demo.body.data.cashier_name).toBeNull();
    const page = await request(t.app).get(`/api/public/invoices/${demo.body.data.uuid}`);
    expect(page.body.invoice).not.toHaveProperty('cashier_name');
    expect(JSON.stringify(page.body)).not.toContain(ADMIN.full_name);
  });

  it('names who issued a credit note on it', async () => {
    const note = await request(t.app).post('/api/v1/invoices/1/credit-note').set(bearer(admin));
    expect(note.status).toBe(201);
    expect(note.body.data.cashier_name).toBe(ADMIN.full_name);
  });
});
