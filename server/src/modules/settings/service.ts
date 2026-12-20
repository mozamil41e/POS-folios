import { AUDIT_ACTIONS } from '../../../../shared/constants.ts';
import type { Raw } from '../../../../shared/schemas/common.ts';
import { parseSettings } from '../../../../shared/schemas/settings.ts';
import type { InvoiceSeller, OrganizationSettings } from '../../../../shared/types.ts';
import { kysely, type Executor } from '../../db/kysely.ts';
import { withTransaction } from '../../db/transaction.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import { changesBetween, recordAudit, type Actor } from '../audit/service.ts';
import { parseLogo } from './logo.ts';
import * as repo from './repository.ts';

/**
 * Restaurant and printing settings (R2.4b). Same rules and messages as the
 * legacy route, with the owner's options (a)+(a): length limits on the text
 * fields, and values outside the allowed choices refused.
 */

/** The settings row; initDatabase() always creates it, so a missing row is a bug (500). */
export async function getSettings(): Promise<OrganizationSettings> {
  const current = await repo.settings.get(kysely);
  if (!current) throw new Error('organization_settings row 1 is missing');
  return current;
}

/**
 * The restaurant as it is now, copied onto every invoice and credit note when
 * it is issued (R3.4): a later change of name, VAT number or address leaves
 * the documents already issued as they were. Pass the document's transaction.
 */
export const currentSeller = (q: Executor): Promise<InvoiceSeller> => repo.settings.seller(q);

/** Fields not sent keep their value. Returns the saved settings. */
export async function updateSettings(raw: Raw, actor: Actor): Promise<OrganizationSettings> {
  const before = await getSettings();
  const input = valueOrThrow(parseSettings(raw, before));
  await withTransaction(async (trx) => {
    await repo.settings.update(trx, input);
    const changes = changesBetween(before, input, SETTINGS_FIELDS);
    if (Object.keys(changes).length > 0) {
      await recordAudit(trx, actor, { action: AUDIT_ACTIONS.SETTINGS_UPDATE, entityId: null, details: { changes } });
    }
  });
  return getSettings();
}

/** A new logo (owner, 2026-11-30): checked, then saved with the time that versions its link. */
export async function setLogo(raw: Raw, actor: Actor): Promise<OrganizationSettings> {
  const logo = parseLogo(raw);
  await withTransaction(async (trx) => {
    await repo.settings.setLogo(trx, logo, new Date().toISOString());
    // That it changed and how big it is, never the image.
    await recordAudit(trx, actor, { action: AUDIT_ACTIONS.SETTINGS_UPDATE, entityId: null, details: { logo: 'updated', bytes: logo.data.length } });
  });
  return getSettings();
}

export async function removeLogo(actor: Actor): Promise<OrganizationSettings> {
  await withTransaction(async (trx) => {
    if (!(await repo.settings.logo(trx))) return;
    await repo.settings.setLogo(trx, null, new Date().toISOString());
    await recordAudit(trx, actor, { action: AUDIT_ACTIONS.SETTINGS_UPDATE, entityId: null, details: { logo: 'removed' } });
  });
  return getSettings();
}

/** The logo for GET /api/public/logo. */
export const readLogo = () => repo.settings.logo(kysely);

const SETTINGS_FIELDS = [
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
  'print_vat_number',
  'print_cr_number',
  'print_address',
  'print_name_en',
  'print_cashier',
  'public_link_enabled',
  'shift_midnight_close',
] as const;
