import type { SettingsInput } from '../../../../shared/schemas/settings.ts';
import type { FontSizeLevel, InvoiceSeller, OrganizationSettings } from '../../../../shared/types.ts';
import type { Executor } from '../../db/kysely.ts';

/**
 * Restaurant settings data access (R2.4b). One row (id = 1), created by
 * initDatabase(). Reads name every column (no SELECT *), so a column added
 * later never reaches the client by accident.
 */
const SETTINGS_ID = 1;

const COLUMNS = [
  'id',
  'name_ar',
  'name_en',
  'vat_number',
  'cr_number',
  'street_ar',
  'building_no',
  'city_ar',
  'postal_code',
  'country_code',
  'public_base_url',
  'thermal_width_mm',
  'auto_print_receipt',
  'font_size',
  'table_page_size',
  'logo_updated_at',
  'print_vat_number',
  'print_cr_number',
  'print_address',
  'print_name_en',
  'print_cashier',
  'public_link_enabled',
  'shift_midnight_close',
] as const;

const fontSize = (value: string): FontSizeLevel => (value === 'small' || value === 'large' ? value : 'medium');

export const settings = {
  async get(q: Executor): Promise<OrganizationSettings | undefined> {
    const row = await q.selectFrom('organization_settings').select(COLUMNS).where('id', '=', SETTINGS_ID).executeTakeFirst();
    return row ? { ...row, font_size: fontSize(row.font_size) } : undefined;
  },

  /** The restaurant as it is now, in the invoice's seller fields (R3.4). */
  async seller(q: Executor): Promise<InvoiceSeller> {
    const s = await this.get(q);
    if (!s) throw new Error('organization_settings row 1 is missing');
    return {
      seller_name_ar: s.name_ar,
      seller_name_en: s.name_en,
      seller_vat_number: s.vat_number,
      seller_cr_number: s.cr_number,
      seller_street_ar: s.street_ar,
      seller_building_no: s.building_no,
      seller_city_ar: s.city_ar,
      seller_postal_code: s.postal_code,
      seller_country_code: s.country_code,
    };
  },

  async update(q: Executor, values: SettingsInput): Promise<void> {
    await q.updateTable('organization_settings').set(values).where('id', '=', SETTINGS_ID).execute();
  },

  /** The logo's bytes and type, or undefined when there is none. */
  async logo(q: Executor): Promise<{ data: Buffer; type: string } | undefined> {
    const row = await q.selectFrom('organization_settings').select(['logo', 'logo_type']).where('id', '=', SETTINGS_ID).executeTakeFirst();
    return row?.logo && row.logo_type ? { data: row.logo, type: row.logo_type } : undefined;
  },

  /** A new logo, or none (null). */
  async setLogo(q: Executor, logo: { data: Buffer; type: string } | null, at: string): Promise<void> {
    await q
      .updateTable('organization_settings')
      .set(logo ? { logo: logo.data, logo_type: logo.type, logo_updated_at: at } : { logo: null, logo_type: null, logo_updated_at: null })
      .where('id', '=', SETTINGS_ID)
      .execute();
  },
};
