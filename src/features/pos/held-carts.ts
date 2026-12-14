/** A line of a held cart, as stored. */
export type HeldCartItem = { product_id: number; qty: number };

/** Held carts are stored as JSON text; a damaged one must not crash the POS screen. */
export function parseHeldCartItems(itemsJson: string): HeldCartItem[] | null {
  try {
    const parsed: unknown = JSON.parse(itemsJson);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(
      (item): item is HeldCartItem =>
        typeof item === 'object' &&
        item !== null &&
        Number.isInteger((item as HeldCartItem).product_id) &&
        Number.isFinite((item as HeldCartItem).qty) &&
        (item as HeldCartItem).qty > 0
    );
  } catch {
    return null;
  }
}
