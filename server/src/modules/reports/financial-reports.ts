import { DOCUMENT_TYPES, VOUCHER_TYPES } from '../../../../shared/constants.ts';
import { roundMoney, sumMoney } from '../../../../shared/money.ts';
import { REPORT_ROW_LIMIT, type ReportPeriod } from '../../../../shared/schemas/reports.ts';
import type { DrawerRow, FinancialReportName, FinancialReports, TrialAccountCode } from '../../../../shared/types.ts';
import { kysely } from '../../db/kysely.ts';
import { ForbiddenError } from '../../shared/errors.ts';
import { bounds } from './period.ts';
import { reports } from './repository.ts';

/**
 * The reports screen's financial statements (R6.1e, owner 2026-12-05),
 * computed from every document of the period with the rules the screen always
 * used: moved as they are, for the accountant to review (R6.2,
 * docs/ACCOUNTING_RULES.md). Two changes come with the move: the cost of what
 * was sold is each line's cost when sold (as the gross profit report since
 * R6.1b), and the balance sheet covers every document to date, as its words
 * say (it shows no period). Money is rounded once, here.
 */

const SALE = DOCUMENT_TYPES.SALES_INVOICE;
const CREDIT = DOCUMENT_TYPES.CREDIT_NOTE;

/**
 * The period's sums every statement is built from. `withCostOfSales`: read
 * the lines' cost too, the slowest sum (every line of the period); the trial
 * balance and the financial position do without it (over a million invoices,
 * every period: 10.7 s with it, measured 2026-12-05).
 */
async function figures(period: ReportPeriod, withCostOfSales: boolean) {
  const { from, to } = bounds(period);
  const [days, costs, purchases, vouchers, products] = await Promise.all([
    reports.invoiceDays(kysely, from, to),
    withCostOfSales ? reports.costs(kysely, from, to) : Promise.resolve(new Map<string, number>()),
    reports.purchases(kysely, from, to),
    reports.voucherSums(kysely, from, to),
    reports.stockedProducts(kysely),
  ]);
  const ofType = (type: string, pick: (d: (typeof days)[number]) => number) => sumMoney(days.filter((d) => d.type === type).map(pick));
  const voucher = (type: string, channel?: string) =>
    sumMoney(vouchers.filter((v) => v.status === 'active' && v.type === type && (channel === undefined || v.channel === channel)).map((v) => v.amount));
  const f = {
    grossSales: ofType(SALE, (d) => d.net),
    salesVat: ofType(SALE, (d) => d.vat),
    salesCash: ofType(SALE, (d) => d.cash),
    salesCard: ofType(SALE, (d) => d.card),
    returns: ofType(CREDIT, (d) => d.net),
    returnsVat: ofType(CREDIT, (d) => d.vat),
    returnsCash: ofType(CREDIT, (d) => d.cash),
    returnsCard: ofType(CREDIT, (d) => d.card),
    // Each line's cost when sold (R6.1b); a credit note takes its cost back.
    cost: roundMoney((costs.get(SALE) ?? 0) - (costs.get(CREDIT) ?? 0)),
    purchasesNet: roundMoney(purchases.net),
    purchasesVat: roundMoney(purchases.vat),
    purchasesTotal: roundMoney(purchases.total),
    purchasesPaid: roundMoney(purchases.total - purchases.unpaid),
    receipts: voucher(VOUCHER_TYPES.RECEIPT),
    payments: voucher(VOUCHER_TYPES.PAYMENT),
    receiptsCash: voucher(VOUCHER_TYPES.RECEIPT, 'cash'),
    receiptsBank: voucher(VOUCHER_TYPES.RECEIPT, 'bank'),
    paymentsCash: voucher(VOUCHER_TYPES.PAYMENT, 'cash'),
    paymentsBank: voucher(VOUCHER_TYPES.PAYMENT, 'bank'),
    // Stock today, at today's cost, whatever the period (a rule for the accountant).
    inventory: sumMoney(products.map((p) => p.cost_price * Math.max(0, p.stock_qty))),
  };
  const netSales = roundMoney(f.grossSales - f.returns);
  const grossProfit = roundMoney(netSales - f.cost);
  return {
    ...f,
    netSales,
    netOutputVat: roundMoney(f.salesVat - f.returnsVat),
    grossProfit,
    netProfit: roundMoney(grossProfit + f.receipts - f.payments),
    // The period's movements only, from zero (no opening balance).
    cash: roundMoney(f.salesCash - f.returnsCash + f.receiptsCash - f.paymentsCash),
    // Every payment to a supplier counted as from the bank (a rule for the accountant).
    bank: roundMoney(f.salesCard - f.returnsCard + f.receiptsBank - f.paymentsBank - f.purchasesPaid),
    payables: roundMoney(f.purchasesTotal - f.purchasesPaid),
  };
}

/** Stock value and profit show costs: refused to a user who may not see them (today every reports.view user may, D11). */
function needsCost(withCost: boolean): void {
  if (!withCost) throw new ForbiddenError('FORBIDDEN', 'You do not have permission to perform this action.');
}

const percentOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

async function trialBalance(period: ReportPeriod): Promise<FinancialReports['trial-balance']> {
  const f = await figures(period, false);
  const moves: Array<[TrialAccountCode, number, number]> = [
    ['1101', f.salesCash + f.receiptsCash, f.returnsCash + f.paymentsCash],
    ['1102', f.salesCard + f.receiptsBank, f.returnsCard + f.paymentsBank + f.purchasesPaid],
    ['1201', f.purchasesVat, 0],
    ['2101', f.purchasesPaid, f.purchasesTotal],
    ['2201', f.returnsVat, f.salesVat],
    ['4101', 0, f.grossSales],
    ['4102', f.returns, 0],
    ['4201', 0, f.receipts],
    ['5101', f.purchasesNet, 0],
    ['5201', f.payments, 0],
  ];
  const accounts = moves.map(([code, debitMove, creditMove]) => {
    const debit = roundMoney(debitMove);
    const credit = roundMoney(creditMove);
    const net = roundMoney(debit - credit);
    return { code, debit, credit, debit_balance: net > 0 ? net : 0, credit_balance: net < 0 ? -net : 0 };
  });
  return {
    accounts,
    totals: {
      debit: sumMoney(accounts.map((a) => a.debit)),
      credit: sumMoney(accounts.map((a) => a.credit)),
      debit_balance: sumMoney(accounts.map((a) => a.debit_balance)),
      credit_balance: sumMoney(accounts.map((a) => a.credit_balance)),
    },
  };
}

/** Current assets and liabilities; an overdrawn drawer or bank counts as a liability. */
function position(f: Awaited<ReturnType<typeof figures>>) {
  const outputVat = Math.max(0, f.netOutputVat);
  const assets = roundMoney(Math.max(0, f.cash) + Math.max(0, f.bank) + f.inventory + f.purchasesVat);
  const overdraft = roundMoney(Math.max(0, -f.bank) + Math.max(0, -f.cash));
  const liabilities = roundMoney(f.payables + outputVat + overdraft);
  return { outputVat, assets, overdraft, liabilities };
}

async function financialPosition(period: ReportPeriod, withCost: boolean): Promise<FinancialReports['financial-position']> {
  needsCost(withCost);
  const f = await figures(period, false);
  const p = position(f);
  return {
    items: [
      { code: 'cash', amount: f.cash, share: percentOf(Math.max(0, f.cash), p.assets) },
      { code: 'bank', amount: f.bank, share: percentOf(Math.max(0, f.bank), p.assets) },
      { code: 'inventory', amount: f.inventory, share: percentOf(f.inventory, p.assets) },
      { code: 'input_vat', amount: f.purchasesVat, share: percentOf(f.purchasesVat, p.assets) },
      { code: 'payables', amount: roundMoney(-f.payables), share: percentOf(f.payables, p.liabilities) },
      { code: 'output_vat', amount: roundMoney(-p.outputVat), share: percentOf(p.outputVat, p.liabilities) },
    ],
    totals: {
      current_assets: p.assets,
      liabilities: p.liabilities,
      net_position: roundMoney(p.assets - p.liabilities),
      current_ratio: p.liabilities > 0 ? Math.round((p.assets / p.liabilities) * 100) / 100 : null,
    },
  };
}

/** Every document to date, whatever period the screen holds: the balance sheet shows no period. */
async function balanceSheet(_period: ReportPeriod, withCost: boolean): Promise<FinancialReports['balance-sheet']> {
  needsCost(withCost);
  const f = await figures({}, true);
  const p = position(f);
  // Equity is what makes the sheet balance (a rule for the accountant): the net profit and the rest.
  const equity = roundMoney(p.assets - p.liabilities);
  return {
    rows: [
      { code: 'cash', section: 'assets', amount: Math.max(0, f.cash) },
      { code: 'bank', section: 'assets', amount: Math.max(0, f.bank) },
      { code: 'inventory', section: 'assets', amount: f.inventory },
      { code: 'input_vat', section: 'assets', amount: f.purchasesVat },
      { code: 'payables', section: 'liabilities', amount: f.payables },
      { code: 'output_vat', section: 'liabilities', amount: p.outputVat },
      ...(p.overdraft > 0 ? [{ code: 'overdraft' as const, section: 'liabilities' as const, amount: p.overdraft }] : []),
      { code: 'capital', section: 'equity', amount: roundMoney(equity - f.netProfit) },
      { code: 'net_profit', section: 'equity', amount: f.netProfit },
    ],
    totals: { assets: p.assets, liabilities: p.liabilities, equity },
  };
}

async function netProfit(period: ReportPeriod, withCost: boolean): Promise<FinancialReports['net-profit']> {
  needsCost(withCost);
  const f = await figures(period, true);
  return {
    gross_sales: f.grossSales,
    returns: f.returns,
    net_sales: f.netSales,
    cost: f.cost,
    gross_profit: f.grossProfit,
    receipts: f.receipts,
    payments: f.payments,
    net_profit: f.netProfit,
  };
}

function drawerKind(source: string, type: string): DrawerRow['kind'] {
  if (source === 'invoice') return type === CREDIT ? 'return' : 'sale';
  return type === VOUCHER_TYPES.RECEIPT ? 'receipt' : 'payment';
}

async function cashDrawer(period: ReportPeriod): Promise<FinancialReports['cash-drawer']> {
  const { from, to } = bounds(period);
  const [movements, totals] = await Promise.all([reports.drawerMovements(kysely, from, to, REPORT_ROW_LIMIT), reports.drawerTotals(kysely, from, to)]);
  const inflow = roundMoney(totals.inflow);
  const outflow = roundMoney(totals.outflow);
  return {
    rows: movements.map((m) => ({
      kind: drawerKind(m.source, m.type),
      id: m.id,
      at: m.at,
      reference: m.reference,
      party: m.party,
      inflow: roundMoney(m.inflow),
      outflow: roundMoney(m.outflow),
      balance: roundMoney(m.balance),
    })),
    row_count: totals.count,
    totals: { inflow, outflow, balance: roundMoney(inflow - outflow) },
  };
}

/** Each statement by the name in its path (GET /api/v1/reports/<name>). */
export const financialReports: { [K in FinancialReportName]: (period: ReportPeriod, withCost: boolean) => Promise<FinancialReports[K]> } = {
  'trial-balance': trialBalance,
  'financial-position': financialPosition,
  'balance-sheet': balanceSheet,
  'net-profit': netProfit,
  'cash-drawer': cashDrawer,
};

/** The paths, in the screen's order. */
export const FINANCIAL_REPORT_NAMES: readonly FinancialReportName[] = ['trial-balance', 'financial-position', 'net-profit', 'cash-drawer', 'balance-sheet'];
