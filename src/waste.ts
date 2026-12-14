import type { Language, WasteReason } from '../shared/types';

/**
 * The words for why stock was thrown away (owner, 2026-12-13, decision 5a;
 * stage C 2026-12-14): one list for the waste window, the movements ledger,
 * the wastage report and the audit log.
 */
export const WASTE_REASON_WORDS: Record<WasteReason, Record<Language, string>> = {
  expired: { ar: 'منتهي الصلاحية', en: 'Expired' },
  spoiled: { ar: 'فاسد / تالف', en: 'Spoiled' },
  leftover: { ar: 'متبقٍّ غير صالح للبيع', en: 'Leftover, unfit to sell' },
  broken: { ar: 'كسر / انسكاب', en: 'Broken or spilt' },
  other: { ar: 'أخرى', en: 'Other' },
};

/** A waste reason's words; null (an adjustment that took stock out, decision C3a) is a shortage. */
export const wasteReasonName = (reason: WasteReason | null | undefined, lang: Language): string =>
  reason ? WASTE_REASON_WORDS[reason][lang] : lang === 'ar' ? 'تسوية عجز' : 'Shortage adjustment';
