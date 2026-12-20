import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, createUserWithRole, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// R2.4b: the settings module (server/src/modules/settings). Same path, rules,
// messages and response as before, plus the owner's options (a)+(a): length
// limits on the text fields, and values outside the choices refused.
let t: TestApp;
let adminToken: string;

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  adminToken = await registerFirstAdmin(t.app);
});
afterAll(() => t.cleanup());

const VALID = { name_ar: 'مطعم الميزان', vat_number: '300000000000003' };
const put = (body: Record<string, unknown>, token = adminToken) =>
  request(t.app).put('/api/settings').set(bearer(token)).send(body);
const stored = async () =>
  (await t.one('SELECT * FROM organization_settings WHERE id = 1')) as Record<string, string | number>;

describe('saving settings', () => {
  it('saves every field and answers with the settings', async () => {
    const res = await put({
      ...VALID,
      name_en: ' Mizan Restaurant ',
      cr_number: '1010101010',
      street_ar: 'طريق الملك فهد',
      building_no: '1234',
      city_ar: 'الرياض',
      postal_code: '12345',
      public_base_url: ' https://pos.example.com/receipts/// ',
      thermal_width_mm: 58,
      auto_print_receipt: 1,
      font_size: 'large',
      table_page_size: 20,
    });
    expect(res.status).toBe(200);
    expect(res.body.settings).toMatchObject({
      name_ar: 'مطعم الميزان',
      name_en: 'Mizan Restaurant',
      vat_number: '300000000000003',
      public_base_url: 'https://pos.example.com/receipts',
      thermal_width_mm: 58,
      auto_print_receipt: 1,
      font_size: 'large',
      table_page_size: 20,
    });
    expect(await stored()).toMatchObject({ street_ar: 'طريق الملك فهد', postal_code: '12345', city_ar: 'الرياض' });
  });

  it('keeps every field that is not sent', async () => {
    const before = await stored();
    const res = await put({ table_page_size: 50 });
    expect(res.status).toBe(200);
    expect(await stored()).toEqual({ ...before, table_page_size: 50 });
  });

  it('reads the choices as before: strings for numbers, true/false or 0/1 for auto print', async () => {
    expect((await put({ thermal_width_mm: '80', table_page_size: '10', auto_print_receipt: false })).status).toBe(200);
    expect(await stored()).toMatchObject({ thermal_width_mm: 80, table_page_size: 10, auto_print_receipt: 0 });
    expect((await put({ auto_print_receipt: true, font_size: 'small' })).status).toBe(200);
    expect(await stored()).toMatchObject({ auto_print_receipt: 1, font_size: 'small' });
  });

  it('clears the public link with an empty value, and drops query and fragment', async () => {
    expect((await put({ public_base_url: 'http://192.168.1.5:3000/?x=1#top' })).body.settings.public_base_url).toBe(
      'http://192.168.1.5:3000'
    );
    expect((await put({ public_base_url: '' })).body.settings.public_base_url).toBe('');
  });

  it('sends only the known settings columns', async () => {
    const res = await put({});
    expect(Object.keys(res.body.settings).sort()).toEqual(
      [
        'auto_print_receipt',
        'building_no',
        'city_ar',
        'country_code',
        'cr_number',
        'font_size',
        'id',
        'name_ar',
        'name_en',
        'postal_code',
        'public_base_url',
        'street_ar',
        'table_page_size',
        // When the logo changed (owner, 2026-11-30); the image itself is never in the settings.
        'logo_updated_at',
        'thermal_width_mm',
        'vat_number',
        // What the receipt shows (owner, 2026-12-12).
        'print_vat_number',
        'print_cr_number',
        'print_address',
        'print_name_en',
        'print_cashier',
        'public_link_enabled',
        // The shift's midnight close (owner, 2026-12-20).
        'shift_midnight_close',
      ].sort()
    );
  });
});

describe('the old checks, messages and order', () => {
  it('checks the public link first, then the store name and VAT number', async () => {
    const badScheme = await put({ public_base_url: 'ftp://example.com', name_ar: '' });
    expect(badScheme.status).toBe(400);
    expect(badScheme.body).toEqual({
      error: 'Public Base URL must use http:// or https://',
      code: 'VALIDATION_FAILED',
      field: 'public_base_url',
      reason: 'INVALID_URL',
    });

    const badFormat = await put({ public_base_url: 'not a url' });
    expect(badFormat.body).toMatchObject({ error: 'Invalid Public Base URL format.', reason: 'INVALID_URL' });

    const noName = await put({ name_ar: '  ' });
    expect(noName.body).toEqual({
      error: 'Store name and VAT number are required.',
      code: 'VALIDATION_FAILED',
      field: 'name_ar',
      reason: 'REQUIRED',
    });

    const noVat = await put({ vat_number: '' });
    expect(noVat.body).toMatchObject({ error: 'Store name and VAT number are required.', field: 'vat_number', reason: 'REQUIRED' });

    const badVat = await put({ vat_number: '123' });
    expect(badVat.body).toEqual({
      error: 'VAT number must be 15 digits starting and ending with 3.',
      code: 'VALIDATION_FAILED',
      field: 'vat_number',
      reason: 'INVALID_VAT',
    });
  });

  it('changes nothing when a request is refused', async () => {
    const before = await stored();
    await put({ name_en: 'Changed', vat_number: '123' });
    expect(await stored()).toEqual(before);
  });

  it('needs settings.manage', async () => {
    const { token } = await createUserWithRole(t.app, adminToken, 'manager', 'manager@test.local', 'manager-pass-1');
    expect((await put(VALID, token)).status).toBe(403);
    expect((await request(t.app).put('/api/settings').send(VALID)).status).toBe(401);
  });
});

describe("owner's option (a): length limits on the text fields", () => {
  it.each([
    ['name_ar', 121],
    ['name_en', 121],
    ['cr_number', 31],
    ['street_ar', 121],
    ['building_no', 21],
    ['city_ar', 61],
    ['postal_code', 21],
  ])('refuses %s longer than the limit', async (field, length) => {
    const res = await put({ [field]: 'ب'.repeat(length) });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', field, reason: 'TOO_LONG' });
  });

  it('accepts the limits exactly', async () => {
    const res = await put({ name_ar: 'ب'.repeat(120) });
    expect(res.status).toBe(200);
  });

  it('refuses a public link longer than 300 characters', async () => {
    const res = await put({ public_base_url: `https://example.com/${'a'.repeat(300)}` });
    expect(res.body).toMatchObject({ field: 'public_base_url', reason: 'TOO_LONG' });
  });
});

// Owner, 2026-12-06 (options 1a and 3a): the national address and CR numbers
// are digits of a fixed length; the names follow their language. A value kept
// as stored is never judged again, so an older restaurant stays editable.
describe("the owner's formats (2026-12-06)", () => {
  it.each([
    ['cr_number', 'CR-ABC-1', 'INVALID_CR'],
    ['cr_number', '101010101', 'INVALID_CR'],
    ['building_no', '7', 'INVALID_BUILDING_NO'],
    ['building_no', '12a4', 'INVALID_BUILDING_NO'],
    ['postal_code', 'P.O. 1', 'INVALID_POSTAL_CODE'],
    ['postal_code', '123456', 'INVALID_POSTAL_CODE'],
    ['name_ar', 'Mizan', 'ARABIC_REQUIRED'],
    ['name_en', 'مطعم الميزان', 'ARABIC_NOT_ALLOWED'],
  ])('refuses %s = %j (%s)', async (field, value, reason) => {
    const res = await put({ [field]: value });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', field, reason });
  });

  it('accepts them typed with Arabic digits, and stores Latin ones', async () => {
    const res = await put({ cr_number: '١٠١٠١٠١٠١٠', building_no: '١٢٣٤', postal_code: '١٢٣٤٥' });
    expect(res.status).toBe(200);
    expect(await stored()).toMatchObject({ cr_number: '1010101010', building_no: '1234', postal_code: '12345' });
  });

  it('keeps older values editable: only a changed value must suit', async () => {
    await t.run("UPDATE organization_settings SET cr_number = 'CR-OLD-1', postal_code = 'P.O. 1', name_en = 'مطعم' WHERE id = 1");
    expect((await put({ table_page_size: 20 })).status).toBe(200);
    const sentAsStored = await put({ cr_number: 'CR-OLD-1', postal_code: 'P.O. 1', name_en: 'مطعم', city_ar: 'جدة' });
    expect(sentAsStored.status).toBe(200);
    expect((await put({ cr_number: 'CR-NEW-2' })).body).toMatchObject({ field: 'cr_number', reason: 'INVALID_CR' });
  });
});

describe("owner's option (a): values outside the choices are refused", () => {
  it.each([
    ['thermal_width_mm', 70],
    ['thermal_width_mm', 'wide'],
    ['table_page_size', 15],
    ['font_size', 'huge'],
    ['auto_print_receipt', 'yes'],
  ])('refuses %s = %s', async (field, value) => {
    const before = await stored();
    const res = await put({ [field]: value });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', field, reason: 'INVALID_CHOICE' });
    expect(await stored()).toEqual(before);
  });
});

describe('what the receipt shows (owner, 2026-12-12)', () => {
  const SWITCHES = ['print_vat_number', 'print_cr_number', 'print_address', 'print_name_en', 'print_cashier', 'public_link_enabled'];
  const allOn = Object.fromEntries(SWITCHES.map((key) => [key, 1]));

  it('starts with every line shown and the public link on', async () => {
    await put({ print_vat_number: 1, print_cr_number: 1, print_address: 1, print_name_en: 1, print_cashier: 1, public_link_enabled: 1 });
    expect(await stored()).toMatchObject(allOn);
  });

  it('turns lines off and on from 0/1, true/false or strings, and logs what changed', async () => {
    const off = await put({ print_vat_number: 0, print_cr_number: false, print_address: '0', public_link_enabled: 0 });
    expect(off.status).toBe(200);
    expect(off.body.settings).toMatchObject({ print_vat_number: 0, public_link_enabled: 0 });
    expect(await stored()).toMatchObject({ ...allOn, print_vat_number: 0, print_cr_number: 0, print_address: 0, public_link_enabled: 0 });
    const log = await t.one<{ details: string }>("SELECT details FROM audit_logs WHERE action = 'settings.update' ORDER BY id DESC LIMIT 1");
    expect((JSON.parse(log?.details ?? '{}') as { changes: unknown }).changes).toEqual({
      print_vat_number: { from: 1, to: 0 },
      print_cr_number: { from: 1, to: 0 },
      print_address: { from: 1, to: 0 },
      public_link_enabled: { from: 1, to: 0 },
    });

    // A save that does not send them keeps them.
    expect((await put({ table_page_size: 10 })).status).toBe(200);
    expect(await stored()).toMatchObject({ print_vat_number: 0, public_link_enabled: 0 });

    expect((await put({ print_vat_number: true, print_cr_number: 1, print_address: '1', public_link_enabled: 1 })).status).toBe(200);
    expect(await stored()).toMatchObject(allOn);
  });

  it.each(SWITCHES)('refuses %s = "yes"', async (field) => {
    const before = await stored();
    const res = await put({ [field]: 'yes' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', field, reason: 'INVALID_CHOICE' });
    expect(await stored()).toEqual(before);
  });
});
