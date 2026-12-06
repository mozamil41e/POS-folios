import { riyadhDateTime } from '../../../shared/dates';
import type { BalanceLineCode, FinancialReports, Language, PositionItemCode } from '../../../shared/types';
import { formatDateTime, formatMoney } from '../../i18n';
import type { ReportDataset, ReportRow } from './dataset';
import { financialReportsMessages } from './financial-reports-messages';

/**
 * The financial statements (R6.1e, 2026-12-05): the server's figures in the
 * tables, indicators and totals the reports screen always showed, with their
 * words (the same as when the screen computed them). The rules are the
 * server's; only percentages of what it sends are worked out here. A figure
 * not there yet shows as a dash.
 */

export function financialReportTables(lang: Language) {
  const w = financialReportsMessages[lang];
  const money = (n: number) => formatMoney(n, lang);
  const num = (n: number) => n.toFixed(2);
  const opt = (n: number | undefined, as: (n: number) => string) => (n === undefined ? w.dash : as(n));
  const base = (title: string, subtitle: string, options: { search?: boolean; dates?: boolean; vouchers?: boolean } = {}) => ({
    title,
    subtitle,
    supportsDateFilter: options.dates ?? true,
    supportsSearch: options.search ?? true,
    supportsVoucherCreate: options.vouchers ?? false,
  });

  return {
    trialBalance(d: FinancialReports['trial-balance'] | undefined): ReportDataset {
      const t = d?.totals;
      const diff = t ? Math.abs(t.debit_balance - t.credit_balance) : undefined;
      return {
        ...base(w.trialTitle, w.trialSubtitle),
        kpis: [
          { label: w.totalDebitBalance, value: opt(t?.debit_balance, money), tone: 'emerald' },
          { label: w.totalCreditBalance, value: opt(t?.credit_balance, money), tone: 'slate' },
          { label: w.periodMovement, value: opt(t?.debit, money), tone: 'slate' },
          { label: w.balanceState, value: diff === undefined ? w.dash : diff < 0.05 ? w.balanced : money(diff), tone: diff === undefined || diff < 0.05 ? 'emerald' : 'red' },
        ],
        columns: [
          { key: 'code', label: w.accountCode, align: 'start', mono: true },
          { key: 'account', label: w.accountName, align: 'start' },
          { key: 'debitMove', label: w.debitMove, align: 'end', mono: true },
          { key: 'creditMove', label: w.creditMove, align: 'end', mono: true },
          { key: 'debitBal', label: w.debitBalance, align: 'end', mono: true },
          { key: 'creditBal', label: w.creditBalance, align: 'end', mono: true },
        ],
        rows: (d?.accounts ?? []).map((a) => ({
          id: a.code,
          searchBlob: `${a.code} ${w.accounts[a.code]}`,
          cells: { code: a.code, account: w.accounts[a.code], debitMove: num(a.debit), creditMove: num(a.credit), debitBal: num(a.debit_balance), creditBal: num(a.credit_balance) },
        })),
        ...(t
          ? { totals: { code: '', account: w.trialTotals, debitMove: num(t.debit), creditMove: num(t.credit), debitBal: num(t.debit_balance), creditBal: num(t.credit_balance) } }
          : {}),
      };
    },

    financialPosition(d: FinancialReports['financial-position'] | undefined): ReportDataset {
      const t = d?.totals;
      const liability = (code: PositionItemCode) => code === 'payables' || code === 'output_vat';
      const tone = (code: PositionItemCode, amount: number): ReportRow['tone'] => {
        if (code === 'cash') return amount >= 0 ? 'positive' : 'negative';
        if (code === 'bank') return amount >= 0 ? 'positive' : 'warning';
        if (liability(code)) return amount < 0 ? 'warning' : undefined;
        return 'positive';
      };
      return {
        ...base(w.positionTitle, w.positionSubtitle),
        kpis: [
          { label: w.currentAssets, value: opt(t?.current_assets, money), tone: 'emerald' },
          { label: w.totalLiabilities, value: opt(t?.liabilities, money), tone: 'amber' },
          { label: w.netPosition, value: opt(t?.net_position, money), tone: (t?.net_position ?? 0) >= 0 ? 'emerald' : 'red' },
          { label: w.currentRatio, value: t ? `${t.current_ratio === null ? '∞' : t.current_ratio.toFixed(2)}x` : w.dash, tone: 'slate' },
        ],
        columns: [
          { key: 'group', label: w.category, align: 'start' },
          { key: 'item', label: w.financialItem, align: 'start' },
          { key: 'share', label: w.categoryShare, align: 'center', mono: true },
          { key: 'amount', label: w.value, align: 'end', mono: true },
        ],
        rows: (d?.items ?? []).map((p, idx) => {
          const group = liability(p.code) ? w.liabilitiesGroup : w.assetsGroup;
          const rowTone = tone(p.code, p.amount);
          return {
            id: `pos-${idx}`,
            searchBlob: `${group} ${w.positionItems[p.code]}`,
            ...(rowTone ? { tone: rowTone } : {}),
            cells: { group, item: w.positionItems[p.code], share: `${p.share.toFixed(1)}%`, amount: money(p.amount) },
            raw: { amount: num(p.amount) },
          };
        }),
        ...(t ? { totals: { group: '', item: w.positionTotals, share: '', amount: money(t.net_position) }, rawTotals: { amount: num(t.net_position) } } : {}),
      };
    },

    netProfit(d: FinancialReports['net-profit'] | undefined): ReportDataset {
      const net = d?.net_sales ?? 0;
      const pct = (n: number, whole: number, sign = '') => `${sign}${((n / whole) * 100).toFixed(1)}%`;
      const lines: Array<{ amount: number; percent: string; tone?: ReportRow['tone'] }> = d
        ? [
            { amount: d.gross_sales, percent: '100.0%', tone: 'positive' },
            { amount: -d.returns, percent: d.gross_sales > 0 ? pct(d.returns, d.gross_sales, '-') : '0.0%', tone: 'warning' },
            { amount: d.net_sales, percent: net > 0 ? '100.0%' : '0.0%', tone: 'positive' },
            { amount: -d.cost, percent: net > 0 ? pct(d.cost, net, '-') : '0.0%', tone: 'negative' },
            { amount: d.gross_profit, percent: net > 0 ? pct(d.gross_profit, net) : '0.0%', tone: d.gross_profit >= 0 ? 'positive' : 'negative' },
            { amount: d.receipts, percent: net > 0 ? pct(d.receipts, net, '+') : w.dash, tone: 'positive' },
            { amount: -d.payments, percent: net > 0 ? pct(d.payments, net, '-') : w.dash, ...(d.payments > 0 ? { tone: 'negative' as const } : {}) },
            { amount: d.net_profit, percent: net > 0 ? pct(d.net_profit, net) : w.dash, tone: d.net_profit >= 0 ? 'positive' : 'negative' },
          ]
        : [];
      const margin = d && net > 0 ? (d.net_profit / net) * 100 : 0;
      return {
        ...base(w.profitTitle, w.profitSubtitle, { search: false }),
        kpis: [
          { label: w.netSales, value: opt(d?.net_sales, money), tone: 'slate' },
          { label: w.grossProfit, value: opt(d?.gross_profit, money), tone: 'emerald' },
          { label: w.operatingExpenses, value: opt(d?.payments, money), tone: 'amber' },
          { label: w.netProfit, value: d ? `${money(d.net_profit)} (${margin.toFixed(1)}%)` : w.dash, tone: (d?.net_profit ?? 0) >= 0 ? 'emerald' : 'red' },
        ],
        columns: [
          { key: 'code', label: '#', align: 'center', mono: true },
          { key: 'label', label: w.statementLine, align: 'start' },
          { key: 'percent', label: w.percent, align: 'center', mono: true },
          { key: 'amount', label: w.amount, align: 'end', mono: true },
        ],
        rows: lines.map((l, i) => {
          const code = String(i + 1).padStart(2, '0');
          return {
            id: code,
            searchBlob: w.profitLines[i],
            ...(l.tone ? { tone: l.tone } : {}),
            cells: { code, label: w.profitLines[i], percent: l.percent, amount: money(l.amount) },
          };
        }),
      };
    },

    cashDrawer(d: FinancialReports['cash-drawer'] | undefined): ReportDataset {
      const t = d?.totals;
      return {
        ...base(w.drawerTitle, w.drawerSubtitle, { vouchers: true }),
        kpis: [
          { label: w.cashIn, value: opt(t?.inflow, money), tone: 'emerald' },
          { label: w.cashOut, value: opt(t?.outflow, money), tone: 'amber' },
          { label: w.closingBalance, value: opt(t?.balance, money), tone: (t?.balance ?? 0) >= 0 ? 'emerald' : 'red' },
          { label: w.drawerCount, value: d ? String(d.row_count) : w.dash, tone: 'slate' },
        ],
        columns: [
          { key: 'date', label: w.timestamp, align: 'start', mono: true },
          { key: 'ref', label: w.reference, align: 'start', mono: true },
          { key: 'opType', label: w.operation, align: 'start' },
          { key: 'party', label: w.party, align: 'start' },
          { key: 'inflow', label: w.inflow, align: 'end', mono: true },
          { key: 'outflow', label: w.outflow, align: 'end', mono: true },
          { key: 'balance', label: w.runningBalance, align: 'end', mono: true },
        ],
        rows: (d?.rows ?? []).map((ev) => ({
          id: `${ev.kind === 'sale' || ev.kind === 'return' ? 'inv' : 'vch'}-${ev.id}`,
          searchBlob: `${ev.reference} ${w.drawerKinds[ev.kind]} ${ev.party}`,
          tone: ev.inflow > 0 ? 'positive' : 'warning',
          raw: { date: riyadhDateTime(ev.at) },
          cells: {
            date: formatDateTime(ev.at, lang),
            ref: ev.reference,
            opType: w.drawerKinds[ev.kind],
            party: ev.party,
            inflow: ev.inflow > 0 ? num(ev.inflow) : w.dash,
            outflow: ev.outflow > 0 ? num(ev.outflow) : w.dash,
            balance: num(ev.balance),
          },
        })),
        ...(t ? { totals: { date: '', ref: '', opType: w.drawerTotals, party: '', inflow: num(t.inflow), outflow: num(t.outflow), balance: num(t.balance) } } : {}),
      };
    },

    balanceSheet(d: FinancialReports['balance-sheet'] | undefined): ReportDataset {
      const t = d?.totals;
      const tone = (code: BalanceLineCode, amount: number): ReportRow['tone'] => {
        if (code === 'payables' || code === 'output_vat') return amount > 0 ? 'warning' : undefined;
        if (code === 'overdraft') return 'warning';
        if (code === 'capital') return undefined;
        if (code === 'net_profit') return amount >= 0 ? 'positive' : 'negative';
        return 'positive';
      };
      return {
        // The balance sheet shows no period: it covers every document to date.
        ...base(w.sheetTitle, w.sheetSubtitle, { dates: false }),
        kpis: [
          { label: w.totalAssets, value: opt(t?.assets, money), tone: 'emerald' },
          { label: w.totalLiabilities, value: opt(t?.liabilities, money), tone: 'amber' },
          { label: w.totalEquity, value: opt(t?.equity, money), tone: 'slate' },
          { label: w.equation, value: t ? money(t.liabilities + t.equity) : w.dash, tone: 'emerald' },
        ],
        columns: [
          { key: 'section', label: w.section, align: 'start' },
          { key: 'account', label: w.lineItem, align: 'start' },
          { key: 'amount', label: w.balance, align: 'end', mono: true },
        ],
        rows: (d?.rows ?? []).map((r, i) => {
          const rowTone = tone(r.code, r.amount);
          return {
            id: `bs-${i}`,
            searchBlob: `${w.sections[r.section]} ${w.sheetLines[r.code]}`,
            ...(rowTone ? { tone: rowTone } : {}),
            cells: { section: w.sections[r.section], account: w.sheetLines[r.code], amount: money(r.amount) },
            raw: { amount: num(r.amount) },
          };
        }),
        ...(t ? { totals: { section: '', account: w.sheetTotals, amount: money(t.assets) }, rawTotals: { amount: num(t.assets) } } : {}),
      };
    },
  };
}
