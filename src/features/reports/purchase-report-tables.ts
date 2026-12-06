import { roundMoney } from '../../../shared/money';
import type { Language, PurchaseReports, RevenueExpenseRow } from '../../../shared/types';
import { formatMoney } from '../../i18n';
import type { ReportDataset, ReportRow } from './dataset';
import { purchaseReportsMessages } from './purchase-reports-messages';

/**
 * The tables of the purchases, suppliers and vouchers reports (R6.1c,
 * 2026-12-05): the server's figures in the columns, indicators and totals the
 * reports screen always showed. A figure not there yet shows as a dash. The
 * voucher rows keep their void button (voucherId) where the screen had it.
 */
export function purchaseReportTables(lang: Language) {
  const w = purchaseReportsMessages[lang];
  const money = (n: number) => formatMoney(n, lang);
  const num = (n: number) => n.toFixed(2);
  const opt = (n: number | undefined, as: (n: number) => string) => (n === undefined ? w.dash : as(n));
  const count = (n: number | undefined) => (n === undefined ? w.dash : String(n));
  const base = (title: string, subtitle: string, supportsVoucherCreate = false) => ({ title, subtitle, supportsDateFilter: true, supportsSearch: true, supportsVoucherCreate });
  const nameIn = (row: { name_ar: string; name_en: string }) => (lang === 'ar' ? row.name_ar : row.name_en || row.name_ar);

  return {
    purchases(d: PurchaseReports['purchases'] | undefined): ReportDataset {
      const t = d?.totals;
      return {
        ...base(w.purchasesTitle, w.purchasesSubtitle),
        kpis: [
          { label: w.purchaseCount, value: count(t?.count), tone: 'slate' },
          { label: w.purchasesSubtotal, value: opt(t?.subtotal, money), tone: 'slate' },
          { label: w.inputVat, value: opt(t?.vat, money), tone: 'emerald' },
          { label: w.purchasesGrand, value: opt(t?.total, money), tone: 'slate' },
        ],
        columns: [
          { key: 'no', label: w.poNumber, align: 'start', mono: true },
          { key: 'date', label: w.date, align: 'start', mono: true },
          { key: 'supplier', label: w.supplier, align: 'start' },
          { key: 'sub', label: w.beforeVat, align: 'end', mono: true },
          { key: 'vat', label: w.inputVatColumn, align: 'end', mono: true },
          { key: 'grand', label: w.grandTotal, align: 'end', mono: true },
          { key: 'due', label: w.due, align: 'end', mono: true },
        ],
        rows: (d?.rows ?? []).map((p) => ({
          id: `po-${p.id}`,
          searchBlob: `${p.purchase_number} ${p.supplier_name} ${p.supplier_invoice_no}`,
          tone: p.due > 0 ? 'warning' : 'positive',
          cells: { no: p.purchase_number, date: p.business_date, supplier: p.supplier_name, sub: num(p.subtotal), vat: num(p.vat_total), grand: num(p.grand_total), due: num(p.due) },
        })),
        ...(t ? { totals: { no: '', date: '', supplier: w.totals, sub: num(t.subtotal), vat: num(t.vat), grand: num(t.total), due: num(t.due) } } : {}),
      };
    },

    purchasesBySupplier(d: PurchaseReports['purchases-by-supplier'] | undefined): ReportDataset {
      const t = d?.totals;
      return {
        ...base(w.bySupplierTitle, w.bySupplierSubtitle),
        kpis: [
          { label: w.activeSuppliers, value: count(d?.row_count), tone: 'slate' },
          { label: w.totalProcured, value: opt(t?.total, money), tone: 'slate' },
          { label: w.settled, value: opt(t?.paid, money), tone: 'emerald' },
          { label: w.outstanding, value: opt(t?.due, money), tone: (t?.due ?? 0) > 0 ? 'amber' : 'emerald' },
        ],
        columns: [
          { key: 'name', label: w.supplier, align: 'start' },
          { key: 'count', label: w.invoiceCount, align: 'center', mono: true },
          { key: 'sub', label: w.netPurchases, align: 'end', mono: true },
          { key: 'vat', label: w.vat, align: 'end', mono: true },
          { key: 'grand', label: w.grandTotal, align: 'end', mono: true },
          { key: 'due', label: w.due, align: 'end', mono: true },
        ],
        rows: (d?.rows ?? []).map((s) => ({
          id: `pbs-${s.supplier_id}`,
          searchBlob: s.name,
          cells: { name: s.name, count: String(s.invoices), sub: num(s.subtotal), vat: num(s.vat), grand: num(s.total), due: num(s.due) },
        })),
      };
    },

    supplierPayables(d: PurchaseReports['supplier-payables'] | undefined): ReportDataset {
      const t = d?.totals;
      return {
        ...base(w.payablesTitle, w.payablesSubtitle),
        kpis: [
          { label: w.supplierCount, value: count(t?.suppliers), tone: 'slate' },
          { label: w.totalPurchases, value: opt(t?.total, money), tone: 'slate' },
          { label: w.paidToSuppliers, value: opt(t?.paid, money), tone: 'emerald' },
          { label: w.accountsPayable, value: opt(t?.due, money), tone: (t?.due ?? 0) > 0 ? 'amber' : 'emerald' },
        ],
        columns: [
          { key: 'name', label: w.supplier, align: 'start' },
          { key: 'vat', label: w.vatNumber, align: 'start', mono: true },
          { key: 'count', label: w.invoices, align: 'center', mono: true },
          { key: 'total', label: w.grandTotal, align: 'end', mono: true },
          { key: 'paid', label: w.paid, align: 'end', mono: true },
          { key: 'due', label: w.due, align: 'end', mono: true },
        ],
        rows: (d?.rows ?? []).map((s) => ({
          id: `sup-${s.id}`,
          searchBlob: `${s.name_ar} ${s.name_en} ${s.vat_number}`,
          tone: s.due > 0 ? 'warning' : 'positive',
          cells: { name: nameIn(s), vat: s.vat_number || w.dash, count: String(s.invoices), total: num(s.total), paid: num(s.paid), due: num(s.due) },
        })),
        ...(t ? { totals: { name: w.totals, vat: '', count: String(t.invoices), total: num(t.total), paid: num(t.paid), due: num(t.due) } } : {}),
      };
    },

    vouchers(d: PurchaseReports['vouchers'] | undefined): ReportDataset {
      const t = d?.totals;
      const net = t && roundMoney(t.receipts - t.payments);
      return {
        ...base(w.vouchersTitle, w.vouchersSubtitle, true),
        kpis: [
          { label: w.totalReceipts, value: opt(t?.receipts, money), tone: 'emerald' },
          { label: w.totalPayments, value: opt(t?.payments, money), tone: 'amber' },
          { label: w.netVouchers, value: opt(net, money), tone: (net ?? 0) >= 0 ? 'emerald' : 'red' },
          { label: w.voucherCount, value: count(t?.active), tone: 'slate' },
        ],
        columns: [
          { key: 'no', label: w.voucherNo, align: 'start', mono: true },
          { key: 'date', label: w.date, align: 'start', mono: true },
          { key: 'type', label: w.type, align: 'start' },
          { key: 'channel', label: w.channel, align: 'center' },
          { key: 'party', label: w.party, align: 'start' },
          { key: 'category', label: w.category, align: 'start' },
          { key: 'amount', label: w.amount, align: 'end', mono: true },
        ],
        rows: (d?.rows ?? []).map((v): ReportRow => {
          const isVoid = v.status === 'void';
          return {
            id: `v-${v.id}`,
            // A void voucher stays listed, without the void button.
            ...(isVoid ? {} : { voucherId: v.id }),
            searchBlob: `${v.voucher_number} ${v.party_name} ${v.category} ${v.notes}${isVoid ? ` ${w.voidSearch} ${v.void_reason}` : ''}`,
            tone: v.voucher_type === 'receipt' ? 'positive' : 'negative',
            cells: {
              no: v.voucher_number,
              date: v.voucher_date,
              type: isVoid ? w.voided(v.void_reason) : v.voucher_type === 'receipt' ? w.receipt : w.payment,
              channel: v.payment_channel === 'bank' ? w.bankTransfer : w.cashDrawer,
              party: v.party_name,
              category: v.category,
              amount: num(v.amount),
            },
          };
        }),
        ...(net !== undefined ? { totals: { no: '', date: '', type: w.netVouchers, channel: '', party: '', category: '', amount: money(net) }, rawTotals: { amount: num(net) } } : {}),
      };
    },

    operatingExpenses(d: PurchaseReports['operating-expenses'] | undefined): ReportDataset {
      const t = d?.totals;
      return {
        ...base(w.expensesTitle, w.expensesSubtitle, true),
        kpis: [
          { label: w.totalExpenses, value: opt(t?.total, money), tone: 'red' },
          { label: w.cashExpenses, value: opt(t?.cash, money), tone: 'amber' },
          { label: w.bankExpenses, value: opt(t?.bank, money), tone: 'slate' },
          { label: w.expenseVouchers, value: count(d?.row_count), tone: 'slate' },
        ],
        columns: [
          { key: 'no', label: w.voucherNo, align: 'start', mono: true },
          { key: 'date', label: w.date, align: 'start', mono: true },
          { key: 'category', label: w.expenseCategory, align: 'start' },
          { key: 'party', label: w.beneficiary, align: 'start' },
          { key: 'channel', label: w.paymentChannel, align: 'center' },
          { key: 'amount', label: w.amount, align: 'end', mono: true },
        ],
        rows: (d?.rows ?? []).map((v) => ({
          id: `opexp-${v.id}`,
          voucherId: v.id,
          searchBlob: `${v.voucher_number} ${v.category} ${v.party_name} ${v.notes}`,
          tone: 'negative',
          cells: { no: v.voucher_number, date: v.voucher_date, category: v.category, party: v.party_name, channel: v.payment_channel === 'bank' ? w.bank : w.cash, amount: num(v.amount) },
        })),
        ...(t ? { totals: { no: '', date: '', category: w.totalOperatingExpenses, party: '', channel: '', amount: money(t.total) }, rawTotals: { amount: num(t.total) } } : {}),
      };
    },

    revenuesExpenses(d: PurchaseReports['revenues-expenses'] | undefined): ReportDataset {
      const t = d?.totals;
      const net = t && roundMoney(t.revenue - t.expense);
      const line: Record<RevenueExpenseRow['kind'], { prefix: string; kind: (r: RevenueExpenseRow) => string; tone: ReportRow['tone']; revenue: boolean }> = {
        sale: { prefix: 'rev-sale', kind: () => w.salesRevenue, tone: 'positive', revenue: true },
        credit_note: { prefix: 'rev-cn', kind: () => w.salesReturn, tone: 'warning', revenue: true },
        receipt: { prefix: 'rev-vch', kind: () => w.receiptRevenue, tone: 'positive', revenue: true },
        purchase: { prefix: 'exp-po', kind: () => w.inventoryPurchase, tone: 'warning', revenue: false },
        payment: { prefix: 'exp-vch', kind: (r) => w.expenseOf(r.category), tone: 'negative', revenue: false },
      };
      return {
        ...base(w.revExpTitle, w.revExpSubtitle, true),
        kpis: [
          { label: w.totalRevenues, value: opt(t?.revenue, money), tone: 'emerald' },
          { label: w.purchasesAndExpenses, value: opt(t?.expense, money), tone: 'amber' },
          { label: w.netOperating, value: opt(net, money), tone: (net ?? 0) >= 0 ? 'emerald' : 'red' },
          { label: w.entries, value: count(d?.row_count), tone: 'slate' },
        ],
        columns: [
          { key: 'date', label: w.date, align: 'start', mono: true },
          { key: 'ref', label: w.reference, align: 'start', mono: true },
          { key: 'kind', label: w.item, align: 'start' },
          { key: 'party', label: w.party, align: 'start' },
          { key: 'revenue', label: w.revenue, align: 'end', mono: true },
          { key: 'expense', label: w.expense, align: 'end', mono: true },
        ],
        rows: (d?.rows ?? []).map((r) => {
          const l = line[r.kind];
          return {
            id: `${l.prefix}-${r.id}`,
            searchBlob: `${r.reference} ${r.party} ${r.category}`,
            ...(l.tone ? { tone: l.tone } : {}),
            cells: {
              date: r.date,
              ref: r.reference,
              kind: l.kind(r),
              party: r.party,
              revenue: l.revenue ? num(r.amount) : w.dash,
              expense: l.revenue ? w.dash : num(r.amount),
            },
          };
        }),
        ...(t ? { totals: { date: '', ref: '', kind: w.totals, party: '', revenue: num(t.revenue), expense: num(t.expense) } } : {}),
      };
    },
  };
}
