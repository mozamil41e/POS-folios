import { LOGO_MAX_BYTES, LOGO_MAX_WIDTH_PX } from '../shared/constants';

/**
 * The restaurant's logo in the browser (owner, 2026-11-30). The server keeps
 * it apart from the settings; the settings only say when it last changed
 * (logo_updated_at), and that time stamp is part of its link, so a browser
 * keeps one copy per logo and a new logo is fetched once.
 */
export const logoUrl = (version: string): string => `/api/public/logo?v=${encodeURIComponent(version)}`;

const loaded = new Map<string, Promise<string | null>>();

function asDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

/**
 * The logo as a data URL, for the printed receipt: the print frame then has
 * it at once instead of loading it while printing. Null when there is no logo
 * or it cannot be read (the receipt prints without it).
 */
export function loadLogo(version: string | null | undefined): Promise<string | null> {
  if (!version) return Promise.resolve(null);
  let pending = loaded.get(version);
  if (!pending) {
    pending = fetch(logoUrl(version))
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => (blob ? asDataUrl(blob) : null))
      .catch(() => null);
    loaded.set(version, pending);
  }
  return pending;
}

export type PreparedLogo = { ok: true; dataUrl: string } | { ok: false; reason: 'NOT_AN_IMAGE' | 'TOO_LARGE' };

function imageOf(file: File): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    image.src = url;
  });
}

/** Bytes behind a base64 data URL. */
const sizeOf = (dataUrl: string) => Math.floor(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);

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
