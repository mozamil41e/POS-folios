import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { riyadhToday } from '../../../shared/dates';
import { PURCHASE_SEARCH_MAX, type PurchaseFilter } from '../../../shared/schemas/purchase-list';
import type { PurchaseSummary } from '../../../shared/types';
import { useSettled } from '../../app/useSettled';
import { periodRange } from '../../periods';
import type { PurchaseListFilters, PurchaseListPage, PurchaseListQuery } from './types';

/** The purchases screen's server reads; a save from the screen asks them all again (PURCHASE_KEYS.all). */
export const PURCHASE_KEYS = {
  all: ['purchases'] as const,
  list: ['purchases', 'list'] as const,
  summary: ['purchases', 'summary'] as const,
  bySupplier: ['purchases', 'by-supplier'] as const,
};

/** The list's choices as the server's filters: the search trimmed, the period as business days. */
export function purchaseFilter(filters: PurchaseListFilters, search: string, today: string): PurchaseFilter {
  const q = search.trim();
  return {
    ...(q ? { q } : {}),
    ...periodRange(filters.period, today),
    ...(filters.status !== 'all' ? { status: filters.status } : {}),
  };
}

/**
 * A page of the purchase invoices from the server, and the figures of all
 * the invoices the same filters keep (owner, 2026-12-15, options 1a 2a): any
 * invoice, however old, can be found, paid or voided, and what is owed to
 * the suppliers is what is owed now, not what the latest 100 owe. The search
 * is sent once the typing stops. While the next page comes, the last one stays.
 */
export function usePurchaseList(options: {
  filters: PurchaseListFilters;
  page: number;
  pageSize: number;
  onLoad: (query: PurchaseListQuery) => Promise<PurchaseListPage | null>;
  onLoadSummary: (filter: PurchaseFilter) => Promise<PurchaseSummary | null>;
}) {
  const { filters, page, pageSize, onLoad, onLoadSummary } = options;
  const search = useSettled(filters.search.slice(0, PURCHASE_SEARCH_MAX));
  const filter = purchaseFilter(filters, search, riyadhToday());
  const query: PurchaseListQuery = { page, pageSize, ...filter };
  const list = useQuery({
    queryKey: [...PURCHASE_KEYS.list, query],
    queryFn: () => onLoad(query),
    placeholderData: keepPreviousData,
  });
  const summary = useQuery({
    queryKey: [...PURCHASE_KEYS.summary, filter],
    queryFn: () => onLoadSummary(filter),
    placeholderData: keepPreviousData,
  });
  return {
    rows: list.data?.rows ?? [],
    total: list.data?.total ?? 0,
    loading: list.isPending,
    /** The last answer was a failure (already said by the API client's message). */
    failed: list.isError || list.data === null,
    /** The figures, or null until they come (or when they failed). */
    summary: summary.data ?? null,
  };
}
