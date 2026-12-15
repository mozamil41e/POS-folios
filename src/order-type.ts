import { ORDER_TYPES } from '../shared/constants';
import type { Language, OrderType } from '../shared/types';

/**
 * The words for dine-in and takeaway (owner, 2026-12-15): one list for the
 * till's choice, the receipt, the ledger, its CSV file and the sale form.
 */
export const ORDER_TYPE_WORDS: Record<OrderType, Record<Language, string>> = {
  dine_in: { ar: 'محلي', en: 'Dine-in' },
  takeaway: { ar: 'سفري', en: 'Takeaway' },
};

/** The two types in the order the till and the form show them. */
export const ORDER_TYPE_LIST: readonly OrderType[] = [ORDER_TYPES.DINE_IN, ORDER_TYPES.TAKEAWAY];

export const isOrderType = (value: string): value is OrderType => ORDER_TYPE_LIST.some((type) => type === value);

/** Dine-in and takeaway in one language (the ledger's CSV file). */
export const orderTypeWords = (lang: Language): Record<OrderType, string> => ({
  dine_in: ORDER_TYPE_WORDS.dine_in[lang],
  takeaway: ORDER_TYPE_WORDS.takeaway[lang],
});

/** Dine-in or takeaway, in the user's language; a document from before the choice (null) says so. */
export const orderTypeName = (type: OrderType | null | undefined, lang: Language): string =>
  type ? ORDER_TYPE_WORDS[type][lang] : lang === 'ar' ? 'غير محدد' : 'Not stated';
