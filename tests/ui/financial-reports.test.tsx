// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReportsCenterView } from '../../src/features/reports/ReportsCenterView.tsx';
import type { ServerReports } from '../../shared/types.ts';
import { parseCsv } from '../../shared/csv.ts';
import { datasetCsv, type ReportDataset } from '../../src/features/reports/dataset.ts';
import { SETTINGS, admin, callback, catchFiles, fakeReports, resolves, withQueries } from './fixtures.ts';

// The reports screen's financial statements, computed by the server with the
// rules they always had (R6.1e, 2026-12-05): the screen gives each line its
// words. Figures of tests/api/financial-reports.test.ts.
const REPORTS: Partial<ServerReports> = {
  'trial-balance': {
    accounts: [
      { code: '1101', debit: 2438, credit: 73, debit_balance: 2365, credit_balance: 0 },
      { code: '1102', debit: 48, credit: 246, debit_balance: 0, credit_balance: 198 },
      { code: '4101', debit: 0, credit: 2074.78, debit_balance: 0, credit_balance: 2074.78 },
    ],
    totals: { debit: 2874, credit: 2874, debit_balance: 2704, credit_balance: 2704 },
  },
  'financial-position': {
    items: [
      { code: 'cash', amount: 2365, share: 83.9 },
      { code: 'bank', amount: -198, share: 0 },
      { code: 'payables', amount: -23, share: 4.3 },
    ],
    totals: { current_assets: 2818, liabilities: 529.22, net_position: 2288.78, current_ratio: 5.32 },
  },
  'net-profit': { gross_sales: 2074.78, returns: 20, net_sales: 2054.78, cost: 925, gross_profit: 1129.78, receipts: 100, payments: 250, net_profit: 979.78 },
  'cash-drawer': {
    rows: [
      { kind: 'payment', id: 4, at: '2026-11-21T10:00:00.000Z', reference: 'PAY-2026-00001', party: 'جهة', inflow: 0, outflow: 50, balance: 2365 },
      { kind: 'return', id: 105, at: '2026-11-21T09:00:00.000Z', reference: 'CN-2026-00001', party: 'عميل نقدي', inflow: 0, outflow: 23, balance: 2415 },
    ],
    row_count: 105,
    totals: { inflow: 2438, outflow: 73, balance: 2365 },
  },
  'balance-sheet': {
    rows: [
      { code: 'cash', section: 'assets', amount: 2388 },
      { code: 'payables', section: 'liabilities', amount: 23 },
      { code: 'capital', section: 'equity', amount: 1318 },
      { code: 'net_profit', section: 'equity', amount: 1989.78 },
    ],
    totals: { assets: 3642, liabilities: 334.22, equity: 3307.78 },
  },
};

function renderReports(onNotify = callback()) {
  render(
    withQueries()(
      <ReportsCenterView
        lang="ar"
        currentUser={admin()}
        settings={SETTINGS}
        products={[]}
        onCreateVoucher={resolves(true)}
        onVoidVoucher={resolves(true)}
        onRecordWaste={resolves(true)}
        onNotify={onNotify}
        onLoadReport={fakeReports(REPORTS)}
      />
    )
  );
  for (const header of screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false')) fireEvent.click(header);
  return onNotify;
}

const openReport = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const kpi = (label: string) => screen.getAllByText(label)[0].parentElement?.textContent ?? '';
const row = (text: string) => screen.getByText(text).closest('tr')?.textContent ?? '';
const totalsRow = () => [...document.querySelectorAll('tr')].pop()?.textContent ?? '';

describe('the CSV file of a report (R6.4)', () => {
  const exportReport = async (name: string, shown: string): Promise<string[][]> => {
    const files = catchFiles();
    const onNotify = renderReports();
    openReport(name);
    await screen.findByText(shown);
    fireEvent.click(screen.getByRole('button', { name: 'تصدير CSV' }));
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('تم تصدير التقرير بصيغة CSV'));
    return parseCsv(await files[0].text()).filter((r) => r.length > 1);
  };

  it('writes the amounts the screen shows with their currency as plain numbers, the totals too', async () => {
    const rows = await exportReport('الموقف المالي', 'النقدية في الصندوق (الدرج)');
    expect(rows[0]).toEqual(['التصنيف', 'البند المالي', 'النسبة من الفئة', 'القيمة']);
    expect(rows.find((r) => r[1] === 'النقدية في الصندوق (الدرج)')).toEqual(['الأصول المتداولة', 'النقدية في الصندوق (الدرج)', '83.9%', '2365.00']);
    // A negative amount stays a number, never text.
    expect(rows.find((r) => r[1] === 'مستحقات وذمم الموردين')?.[3]).toBe('-23.00');
    expect(rows.at(-1)).toEqual(['', 'صافي رأس المال العامل والموقف المالي', '', '2288.78']);
  });

  it("writes each time as Riyadh's date and time, whatever the digits on screen", async () => {
    const rows = await exportReport('تقرير عمليات درج خلال فترة زمنية', 'PAY-2026-00001');
    expect(rows.find((r) => r[1] === 'PAY-2026-00001')?.slice(0, 2)).toEqual(['2026-11-21 13:00', 'PAY-2026-00001']);
    expect(rows.find((r) => r[1] === 'CN-2026-00001')?.[0]).toBe('2026-11-21 12:00');
  });

  it('keeps every cell a spreadsheet would run as text', () => {
    const dataset: ReportDataset = {
      title: '', subtitle: '', supportsDateFilter: false, supportsSearch: false, supportsVoucherCreate: false, kpis: [],
      columns: [{ key: 'party', label: 'الجهة' }, { key: 'amount', label: 'المبلغ' }],
      rows: [{ id: '1', searchBlob: '', cells: { party: '=HYPERLINK("http://x","y")', amount: '-46.00' } }],
      totals: { party: '@SUM(A1)', amount: '1,234.00 ر.س' },
      rawTotals: { amount: '1234.00' },
    };
    expect(parseCsv(datasetCsv(dataset, dataset.rows))).toEqual([
      ['الجهة', 'المبلغ'],
      [`'=HYPERLINK("http://x","y")`, '-46.00'],
      ["'@SUM(A1)", '1234.00'],
    ]);
  });
});

describe('the financial statements come from the server', () => {
  it('shows the trial balance with its accounts, and says it balances', async () => {
    renderReports();
    openReport('تقرير ميزان المراجعة');
    await screen.findByText('الصندوق (درج النقدية)');
    expect(row('الصندوق (درج النقدية)')).toMatch(/1101.*2438\.00.*73\.00.*2365\.00.*0\.00/);
    expect(row('البنك وحساب مدى / الشبكة')).toMatch(/1102.*48\.00.*246\.00.*0\.00.*198\.00/);
    expect(kpi('حالة التوازن')).toContain('متزن (0.00)');
    expect(totalsRow()).toMatch(/الإجمالي العام لميزان المراجعة.*2874\.00.*2874\.00.*2704\.00.*2704\.00/);
  });

  it('shows the financial position, its groups, shares and ratio', async () => {
    renderReports();
    openReport('الموقف المالي');
    await screen.findByText('النقدية في الصندوق (الدرج)');
    expect(row('النقدية في الصندوق (الدرج)')).toMatch(/الأصول المتداولة.*83\.9%.*2,365\.00/);
    expect(row('مستحقات وذمم الموردين')).toMatch(/الالتزامات المتداولة.*4\.3%.*-23\.00/);
    expect(kpi('نسبة التغطية والسيولة')).toContain('5.32x');
    expect(kpi('صافي الموقف المالي')).toMatch(/2,288\.78/);
  });

  it('shows the net profit line by line, each as a share of net sales', async () => {
    renderReports();
    openReport('تقرير صافي الربح عن مدة زمنية');
    await screen.findByText('= صافي الربح النهائي للفترة');
    expect(row('(-) تكلفة البضاعة المباعة (COGS)')).toMatch(/04.*-45\.0%.*-925\.00/);
    expect(row('= مجمل الربح التشغيلي')).toMatch(/05.*55\.0%.*1,129\.78/);
    expect(row('= صافي الربح النهائي للفترة')).toMatch(/08.*47\.7%.*979\.78/);
    expect(kpi('صافي الربح للفترة')).toMatch(/979\.78.*\(47\.7%\)/);
  });

  it('shows the cash drawer, the latest first, with its running balance', async () => {
    renderReports();
    openReport('تقرير عمليات درج خلال فترة زمنية');
    await screen.findByText('PAY-2026-00001');
    expect(row('PAY-2026-00001')).toMatch(/سند صرف \(نقدي من الدرج\).*—.*50\.00.*2365\.00/);
    expect(row('CN-2026-00001')).toMatch(/استرداد مرتجع نقدي.*23\.00.*2415\.00/);
    expect(kpi('عدد حركات الدرج')).toContain('105');
    expect(totalsRow()).toMatch(/إجمالي حركات الدرج.*2438\.00.*73\.00.*2365\.00/);
  });

  it('shows the balance sheet without a period: it covers every document to date', async () => {
    renderReports();
    openReport('تقرير الميزانية');
    await screen.findByText('رأس المال والأرصدة الافتتاحية للمخزون');
    expect(document.querySelectorAll('input[type=date]')).toHaveLength(0);
    expect(row('النقدية بالصندوق (درج الكاشير)')).toMatch(/أولاً: الأصول.*2,388\.00/);
    expect(row('صافي ربح / (خسارة) الفترة')).toMatch(/ثالثاً: حقوق الملكية.*1,989\.78/);
    expect(kpi('توازن المعادلة المحاسبية')).toMatch(/3,642\.00/);
  });
});
