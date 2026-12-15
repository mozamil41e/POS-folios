import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { InvoiceFilter } from '../../../shared/schemas/invoice-list';
import type { CustomerSalesTotals, InvoiceAnalytics, InvoiceSummary } from '../../../shared/types';

/**
 * The sales screen's figures, analytics and customers from the server (owner,
 * 2026-12-15, options 3a 4a): every document the ledger's filters keep, not
 * the latest 100 the workspace holds. The figures are always asked; the
 * analytics and the customers only once their tab is open. `version` is the
 * ledger's: a sale or a credit note made here or at the till asks them again.
 * While the next answer comes, the last one stays on screen.
 */
export function useSalesFigures(options: {
  filter: InvoiceFilter;
  version: number;
  showAnalytics: boolean;
  showCustomers: boolean;
  onLoadSummary: (filter: InvoiceFilter) => Promise<InvoiceSummary | null>;
  onLoadAnalytics: (filter: InvoiceFilter) => Promise<InvoiceAnalytics | null>;
  onLoadCustomerTotals: () => Promise<CustomerSalesTotals[] | null>;
}) {
  const { filter, version, showAnalytics, showCustomers, onLoadSummary, onLoadAnalytics, onLoadCustomerTotals } = options;
  const summary = useQuery({
    queryKey: ['invoices', 'summary', filter, version],
    queryFn: () => onLoadSummary(filter),
    placeholderData: keepPreviousData,
  });
  const analytics = useQuery({
    queryKey: ['invoices', 'analytics', filter, version],
    queryFn: () => onLoadAnalytics(filter),
    placeholderData: keepPreviousData,
    enabled: showAnalytics,
  });
  const customers = useQuery({
    queryKey: ['invoices', 'by-customer', version],
    queryFn: () => onLoadCustomerTotals(),
    placeholderData: keepPreviousData,
    enabled: showCustomers,
  });
  const customerTotals = useMemo(() => (customers.data ? new Map(customers.data.map((c) => [c.customer_id, c])) : null), [customers.data]);
  return {
    /** The figures, or null until they come (or when they failed). */
    summary: summary.data ?? null,
    /** The last answer was a failure (already said by the API client's message). */
    summaryFailed: summary.isError || summary.data === null,
    analytics: analytics.data ?? null,
    analyticsFailed: analytics.isError || analytics.data === null,
    /** Each customer that bought, by id; null until they come (or when they failed). */
    customerTotals,
  };
}
