import { LOGO_MAX_BYTES, LOGO_TYPES, type LogoType } from '../../../../shared/constants.ts';
import type { Raw } from '../../../../shared/schemas/common.ts';
import { ValidationError } from '../../shared/errors.ts';

/**
 * The logo as the settings screen sends it (owner, 2026-11-30): a data URL,
 * `data:image/png;base64,...`, already reduced by the browser to the receipt's
 * width. The server trusts neither the declared type nor the size: the bytes
 * must start like that type of image, and decode to at most LOGO_MAX_BYTES.
 */
export interface Logo {
  data: Buffer;
  type: LogoType;
}

const DATA_URL = /^data:([a-z/]+);base64,([A-Za-z0-9+/]+={0,2})$/;
// Base64 is four characters for every three bytes.
const MAX_BASE64_LENGTH = Math.ceil(LOGO_MAX_BYTES / 3) * 4;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const looksLike: Record<LogoType, (bytes: Buffer) => boolean> = {
  'image/png': (b) => b.length > PNG_SIGNATURE.length && b.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE),
  'image/jpeg': (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': (b) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
};

const isLogoType = (value: string): value is LogoType => (LOGO_TYPES as readonly string[]).includes(value);

export function parseLogo(raw: Raw): Logo {
  const text = typeof raw.image === 'string' ? raw.image.trim() : '';
  if (!text) throw new ValidationError('image', 'REQUIRED', 'image is required (a data URL).');
  const match = DATA_URL.exec(text);
  if (!match || !isLogoType(match[1])) {
    throw new ValidationError('image', 'INVALID_CHOICE', 'image must be a PNG, JPEG or WebP data URL.');
  }
  if (match[2].length > MAX_BASE64_LENGTH) {
    throw new ValidationError('image', 'TOO_LARGE', `image must be at most ${LOGO_MAX_BYTES} bytes.`);
  }
  const type = match[1];
  const data = Buffer.from(match[2], 'base64');
  if (data.length > LOGO_MAX_BYTES) {
    throw new ValidationError('image', 'TOO_LARGE', `image must be at most ${LOGO_MAX_BYTES} bytes.`);
  }
  if (!looksLike[type](data)) {
    throw new ValidationError('image', 'INVALID_CHOICE', 'The file is not the image its type says.');
  }
  return { data, type };
}
