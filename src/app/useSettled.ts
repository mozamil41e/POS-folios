import { useEffect, useState } from 'react';

/** How long the typing must stop before a search is sent: one request per search, not per letter. */
export const SEARCH_DELAY_MS = 350;

/**
 * The value once it has stayed the same for `delay` ms (the sales ledger,
 * 2026-12-05; the purchases list, 2026-12-15).
 */
export function useSettled(value: string, delay = SEARCH_DELAY_MS): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
