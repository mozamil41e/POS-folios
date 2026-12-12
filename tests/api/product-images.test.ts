import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, createUserWithRole, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// Owner, 2026-12-12 (option 3b): a picture per product, kept in the database
// (product_images, migration 007) and served with a long cache.
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PNG = `data:image/png;base64,${PNG_BASE64}`;
// The first bytes of a JPEG are enough for the check; the server does not decode pictures.
const JPEG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 1)]);
const JPEG = `data:image/jpeg;base64,${JPEG_BYTES.toString('base64')}`;

describe("a product's picture", () => {
  let t: TestApp;
  let adminToken: string;
  let cashierToken: string;
  const create = async (body: Record<string, unknown>) =>
    (await request(t.app).post('/api/products').set(bearer(adminToken)).send({ sell_price: 5, tax_rate: 15, ...body })).body.product.id as number;
  const put = (id: number, body: unknown, token = adminToken) => request(t.app).put(`/api/v1/products/${id}/image`).set(bearer(token)).send(body as object);
  const remove = (id: number) => request(t.app).delete(`/api/v1/products/${id}/image`).set(bearer(adminToken));
  const image = (id: number, token = adminToken) => request(t.app).get(`/api/v1/products/${id}/image?v=1`).set(bearer(token));
  const audits = async (id: number) =>
    ((await t.all("SELECT details FROM audit_logs WHERE entity_id = ? AND action = 'product.update' ORDER BY id", [id])) as Array<{ details: unknown }>).map((r) =>
      typeof r.details === 'string' ? JSON.parse(r.details) : r.details
    );

  beforeAll(async () => {
    t = await createTestApp({ demoData: false });
    adminToken = await registerFirstAdmin(t.app);
    cashierToken = (await createUserWithRole(t.app, adminToken, 'cashier', 'cashier-pic@test.local')).token;
  });
  afterAll(() => t.cleanup());

  it('stores a picture, versions it on the product, and serves it to the till with a year-long private cache', async () => {
    const id = await create({ sku: 'PIC-1', name_ar: 'برجر', kind: 'dish' });
    const res = await put(id, { image: PNG });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id, sku: 'PIC-1' });
    const stamp = res.body.data.image_updated_at as string;
    expect(stamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

    // The cashier sees products on the till, so the picture too.
    const served = await image(id, cashierToken);
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect(Buffer.compare(served.body as Buffer, Buffer.from(PNG_BASE64, 'base64'))).toBe(0);

    // The lists carry its time, never its bytes.
    const listed = (await request(t.app).get('/api/bootstrap').set(bearer(cashierToken))).body.products.find((p: { id: number }) => p.id === id);
    expect(listed.image_updated_at).toBe(stamp);
    expect(Object.keys(listed)).not.toContain('data');
    const v1 = (await request(t.app).get(`/api/v1/products/${id}`).set(bearer(adminToken))).body.data;
    expect(v1.image_updated_at).toBe(stamp);

    // The audit says it changed and how big it is, never the image.
    expect(await audits(id)).toEqual([{ image: 'updated', bytes: 70 }]);
  });

  it('replaces a picture with another of another type', async () => {
    const id = await create({ sku: 'PIC-2', name_ar: 'شاورما', kind: 'dish' });
    await put(id, { image: PNG });
    const res = await put(id, { image: JPEG });
    expect(res.status).toBe(200);
    const served = await image(id);
    expect(served.headers['content-type']).toBe('image/jpeg');
    expect(Buffer.compare(served.body as Buffer, JPEG_BYTES)).toBe(0);
    expect(await t.all('SELECT product_id FROM product_images WHERE product_id = ?', [id])).toHaveLength(1);
  });

  it('refuses what is not a picture of the type it says, or too large, and keeps the picture it had', async () => {
    const id = await create({ sku: 'PIC-3', name_ar: 'فلافل', kind: 'dish' });
    await put(id, { image: PNG });
    const tooLarge = `data:image/png;base64,${Buffer.concat([Buffer.from(PNG_BASE64, 'base64'), Buffer.alloc(200 * 1024)]).toString('base64')}`;
    const cases: Array<[unknown, string]> = [
      [{}, 'REQUIRED'],
      [{ image: 'not a data url' }, 'INVALID_CHOICE'],
      [{ image: `data:image/gif;base64,${PNG_BASE64}` }, 'INVALID_CHOICE'],
      // Declared PNG, but JPEG bytes.
      [{ image: `data:image/png;base64,${JPEG_BYTES.toString('base64')}` }, 'INVALID_CHOICE'],
      [{ image: tooLarge }, 'TOO_LARGE'],
    ];
    for (const [body, reason] of cases) {
      const res = await put(id, body);
      expect({ status: res.status, code: res.body.error?.code, field: res.body.error?.details?.field, reason: res.body.error?.details?.reason }).toEqual({
        status: 400,
        code: 'VALIDATION_FAILED',
        field: 'image',
        reason,
      });
    }
    expect((await image(id)).headers['content-type']).toBe('image/png');
    expect(await audits(id)).toHaveLength(1);
  });

  it('removes a picture: the product loses its time and the link answers 404; removing again changes nothing', async () => {
    const id = await create({ sku: 'PIC-4', name_ar: 'سلطة', kind: 'dish' });
    await put(id, { image: PNG });
    const res = await remove(id);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id, image_updated_at: null });
    const gone = await image(id);
    expect(gone.status).toBe(404);
    expect(gone.body.error.code).toBe('IMAGE_NOT_FOUND');
    expect((await remove(id)).status).toBe(200);
    expect(await audits(id)).toEqual([{ image: 'updated', bytes: 70 }, { image: 'removed' }]);
  });

  it('goes with a product deleted for good', async () => {
    const id = await create({ sku: 'PIC-5', name_ar: 'عصير', kind: 'dish' });
    await put(id, { image: PNG });
    expect((await request(t.app).delete(`/api/v1/products/${id}`).set(bearer(adminToken))).status).toBe(204);
    expect(await t.all('SELECT product_id FROM product_images WHERE product_id = ?', [id])).toEqual([]);
  });

  it('is changed only with inventory.manage, and only on a product that exists', async () => {
    const id = await create({ sku: 'PIC-6', name_ar: 'كنافة', kind: 'dish' });
    expect((await put(id, { image: PNG }, cashierToken)).status).toBe(403);
    expect((await request(t.app).delete(`/api/v1/products/${id}/image`).set(bearer(cashierToken))).status).toBe(403);
    expect((await request(t.app).get(`/api/v1/products/${id}/image`)).status).toBe(401);
    const unknown = await put(999_999, { image: PNG });
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('PRODUCT_NOT_FOUND');
    expect((await remove(999_999)).status).toBe(404);
  });
});
