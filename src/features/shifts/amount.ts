import { INPUT_LIMITS } from '../../../shared/schemas/common';

const ARABIC_DIGIT = /[٠-٩]/g;

/**
 * An amount typed in a shift form: null when left empty, NaN when it is not
 * one the server takes (not a number, below 0, above 1,000,000). The server
 * checks the same; this only says so before sending.
 */
export function amountOf(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed.replace(ARABIC_DIGIT, (d) => String(d.charCodeAt(0) - 0x0660)).replace('٫', '.'));
  return Number.isFinite(n) && n >= 0 && n <= INPUT_LIMITS.maxAmount ? n : Number.NaN;
}
