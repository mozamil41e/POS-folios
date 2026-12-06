import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { riyadhToday } from '../../../shared/dates';
import { INVOICE_SEARCH_MAX } from '../../../shared/schemas/invoice-list';
import { ledgerFilter, type LedgerFilters } from './figures';
import type { LedgerPage, LedgerQuery } from './types';

/** How long the typing must stop before the search is sent: one request per search, not per letter. */
export const SEARCH_DELAY_MS = 350;

function useSettled(value: string, delay: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/**
 * A page of the ledger from the server (owner, 2026-12-05): any document,
 * however old, not only the latest the workspace holds. `version` changes when
 * a sale or a credit note is made from this screen or the till (the latest
 * invoice of the workspace), and the page is asked again. While the next page
 * comes, the last one stays on screen.
 */
export function useLedger(options: {
  filters: LedgerFilters;
  page: number;
  pageSize: number;
  version: number;
  onLoad: (query: LedgerQuery) => Promise<LedgerPage | null>;
}) {
  const { filters, page, pageSize, version, onLoad } = options;
  const search = useSettled(filters.search.slice(0, INVOICE_SEARCH_MAX), SEARCH_DELAY_MS);
  const filter = ledgerFilter(filters, search, riyadhToday());
  const query: LedgerQuery = { page, pageSize, ...filter };
  const result = useQuery({
    queryKey: ['invoices', 'ledger', query, version],
    queryFn: () => onLoad(query),
    placeholderData: keepPreviousData,
  });
  return {
    rows: result.data?.rows ?? [],
    total: result.data?.total ?? 0,
    /** What the page on screen was asked with: the CSV file takes every document it keeps (R6.4). */
    filter,
    loading: result.isPending,
    /** The last answer was a failure (already said by the API client's message). */
    failed: result.isError || result.data === null,
  };
}
