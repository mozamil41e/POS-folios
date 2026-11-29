import { kysely } from '../../db/kysely.ts';
import { AppError, NotFoundError } from '../../shared/errors.ts';
import { getSettings } from '../settings/service.ts';
import * as repo from './repository.ts';

/**
 * The public view of one invoice or credit note (R2.4b), opened from the
 * receipt QR (D1, D8). Same answer as before (R1.9): the invoice, its lines
 * and the restaurant's details, nothing more.
 *
 * The restaurant's details are the copy taken when the invoice was issued
 * (R3.4): a later change of name, VAT number or address does not rewrite it.
 * Only the link's base address is today's, so a reprinted QR still opens.
 */
const MAX_ID_LENGTH = 80;

export async function publicInvoice(rawUuid: unknown) {
  const uuid = String(rawUuid ?? '').trim();
  if (!uuid || uuid.length > MAX_ID_LENGTH) {
    throw new AppError(400, 'INVALID_INVOICE_ID', 'Invalid invoice identifier.');
  }
  const found = await repo.findByUuid(kysely, uuid);
  if (!found) throw new NotFoundError('INVOICE_NOT_FOUND', 'Invoice not found.');

  const settings = await getSettings();
  return {
    invoice: found.invoice,
    // The logo is today's (owner, 2026-11-30): a brand, not part of the tax record.
    store: { ...found.seller, public_base_url: settings.public_base_url, logo_updated_at: settings.logo_updated_at },
  };
}
