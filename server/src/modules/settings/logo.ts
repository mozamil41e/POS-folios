import { LOGO_MAX_BYTES } from '../../../../shared/constants.ts';
import type { Raw } from '../../../../shared/schemas/common.ts';
import { parseImage, type Image } from '../../shared/images.ts';

/**
 * The logo as the settings screen sends it (owner, 2026-11-30): a data URL,
 * already reduced by the browser to the receipt's width, checked as every
 * picture is (server/src/shared/images.ts), at most LOGO_MAX_BYTES.
 */
export type Logo = Image;

export const parseLogo = (raw: Raw): Logo => parseImage(raw, LOGO_MAX_BYTES);
