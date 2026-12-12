import { PRODUCT_IMAGE_MAX_BYTES, PRODUCT_IMAGE_SIZE_PX, PRODUCT_IMAGE_TARGET_BYTES } from '../shared/constants';
import type { Product } from '../shared/types';

/** A picked file as an image, or null when the browser cannot read it as one. */
export function imageOf(file: File): Promise<HTMLImageElement | null> {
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
export const dataUrlBytes = (dataUrl: string) => Math.floor(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);

/**
 * A product's picture (owner, 2026-12-12): its link carries the time it last
 * changed, so the browser keeps each picture a year and fetches a new one
 * once. Null without a picture (the till shows the category's coloured tile).
 */
export function productImageUrl(product: Pick<Product, 'id' | 'image_updated_at'>): string | null {
  return product.image_updated_at ? `/api/v1/products/${product.id}/image?v=${encodeURIComponent(product.image_updated_at)}` : null;
}

export type PreparedImage = { ok: true; dataUrl: string } | { ok: false; reason: 'NOT_AN_IMAGE' | 'TOO_LARGE' };

/**
 * Crops a picked photo to its middle square and shrinks it to
 * PRODUCT_IMAGE_SIZE_PX, as JPEG on white, at the best quality that stays
 * near PRODUCT_IMAGE_TARGET_BYTES (about 30 KB): the till loads every
 * product's picture, often on the restaurant's own connection.
 */
export async function prepareProductImage(file: File): Promise<PreparedImage> {
  const image = await imageOf(file);
  if (!image || image.naturalWidth === 0 || image.naturalHeight === 0) return { ok: false, reason: 'NOT_AN_IMAGE' };
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const size = Math.min(PRODUCT_IMAGE_SIZE_PX, side);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return { ok: false, reason: 'NOT_AN_IMAGE' };
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size, size);
  context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
  let smallest: string | null = null;
  for (const quality of [0.82, 0.7, 0.55, 0.4]) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrlBytes(dataUrl) <= PRODUCT_IMAGE_TARGET_BYTES) return { ok: true, dataUrl };
    if (!smallest || dataUrlBytes(dataUrl) < dataUrlBytes(smallest)) smallest = dataUrl;
  }
  // Above the target but under the server's limit: still taken.
  return smallest && dataUrlBytes(smallest) <= PRODUCT_IMAGE_MAX_BYTES ? { ok: true, dataUrl: smallest } : { ok: false, reason: 'TOO_LARGE' };
}
