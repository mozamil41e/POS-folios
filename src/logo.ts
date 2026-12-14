import { LOGO_MAX_BYTES, LOGO_MAX_WIDTH_PX } from '../shared/constants';
import { dataUrlBytes as sizeOf, imageOf } from './images';

/**
 * The restaurant's logo in the browser (owner, 2026-11-30). The server keeps
 * it apart from the settings; the settings only say when it last changed
 * (logo_updated_at), and that time stamp is part of its link, so a browser
 * keeps one copy per logo and a new logo is fetched once.
 */
export const logoUrl = (version: string): string => `/api/public/logo?v=${encodeURIComponent(version)}`;

export type PreparedLogo = { ok: true; dataUrl: string } | { ok: false; reason: 'NOT_AN_IMAGE' | 'TOO_LARGE' };

/**
 * Reduces a picked file to the receipt's width (576 px for 80mm) and encodes
 * it as PNG, which keeps a logo's sharp edges; a photo too large as PNG is
 * tried as JPEG. Transparent areas become white, as on paper.
 */
export async function prepareLogo(file: File): Promise<PreparedLogo> {
  const image = await imageOf(file);
  if (!image || image.naturalWidth === 0) return { ok: false, reason: 'NOT_AN_IMAGE' };
  const scale = Math.min(1, LOGO_MAX_WIDTH_PX / image.naturalWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) return { ok: false, reason: 'NOT_AN_IMAGE' };
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  for (const [type, quality] of [['image/png', undefined], ['image/jpeg', 0.85], ['image/jpeg', 0.7]] as const) {
    const dataUrl = canvas.toDataURL(type, quality);
    if (sizeOf(dataUrl) <= LOGO_MAX_BYTES) return { ok: true, dataUrl };
  }
  return { ok: false, reason: 'TOO_LARGE' };
}
