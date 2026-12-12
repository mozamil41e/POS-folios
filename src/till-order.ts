import type { Product } from '../shared/types';

/**
 * The till's order of the products (owner, 2026-12-12): by place, 1 first;
 * ties, and products sent without a place, by id (oldest first, as before).
 */
export function byTillOrder(a: Pick<Product, 'id' | 'sort_order'>, b: Pick<Product, 'id' | 'sort_order'>): number {
  return (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.id - b.id;
}

/**
 * `full` in its current order and `subset`, some of its items, in their new
 * order: each item of the subset takes one of the places the subset held, and
 * every other item stays where it was. The arrange mode moves a category's
 * products (or the tabs the till shows) inside the whole list this way.
 */
export function mergeOrder<T>(full: readonly T[], subset: readonly T[]): T[] {
  const moved = new Set(subset);
  let next = 0;
  return full.map((item) => (moved.has(item) ? (subset[next++] ?? item) : item));
}

/** `list` with the item at `from` moved to `to` (the others shift to make room). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const copy = [...list];
  if (from < 0 || from >= copy.length || to < 0 || to >= copy.length) return copy;
  copy.splice(to, 0, ...copy.splice(from, 1));
  return copy;
}

/** Whether two orders differ. */
export function orderChanged(a: readonly number[], b: readonly number[]): boolean {
  return a.length !== b.length || a.some((id, i) => id !== b[i]);
}
