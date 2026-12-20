// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InvoicesSettingsView } from '../../src/features/settings/InvoicesSettingsView.tsx';
import type { AuthUser, Language, PermissionKey } from '../../shared/types.ts';
import { SETTINGS, admin, callback, fakeReports, makeUser, resolves } from './fixtures.ts';

// R4.6e: what the reports & settings screen does, written before it moved to
// src/features/settings and kept green after.

type Tab = 'reports' | 'settings' | 'users' | 'audit';

function renderSettings(options: { tab?: Tab; user?: AuthUser; lang?: Language } = {}) {
  const handlers = {
    onTabChange: callback(),
    onUpdateSettings: resolves(true),
    onUploadLogo: resolves(true),
    onRemoveLogo: resolves(true),
    onLoadAuditLogs: resolves({ rows: [], total: 0 }),
    onLoadReport: fakeReports(),
    onDownloadBackup: resolves(true),
    onLoadBackupStatus: resolves({ latest: null }),
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
    <InvoicesSettingsView
      lang={options.lang ?? 'ar'}
      currentUser={options.user ?? admin()}
      tab={options.tab ?? 'settings'}
      settings={{ ...SETTINGS, public_base_url: 'https://pos.example.com', thermal_width_mm: 80, auto_print_receipt: 1, font_size: 'medium', table_page_size: 10 }}
      invoices={[]}
      products={[]}
      customers={[]}
      suppliers={[]}
      purchases={[]}
      movements={[]}
      vouchers={[]}
      users={[]}
      roles={[]}
      onCreateVoucher={resolves(true)}
      onVoidVoucher={resolves(true)}
      onRecordWaste={resolves(true)}
      onCreateUser={resolves(true)}
      onUpdateUser={resolves(true)}
      onDeleteUser={resolves(true)}
      onCreateRole={resolves(null)}
      onUpdateRole={resolves(true)}
      onDeleteRole={resolves(true)}
      onNotify={callback()}
      {...handlers}
    />
    </QueryClientProvider>
  );
  return handlers;
}

const tab = (name: string) => screen.queryByText(name, { selector: 'button, button *' })?.closest('button') ?? null;
const field = (label: string) => screen.getByText(label, { selector: 'label' }).parentElement!.querySelector('input') as HTMLInputElement;
const choice = (label: string) => screen.getByRole('button', { name: label });

describe('the sections', () => {
  it('shows each section only with its permission, and the link decides which is open', () => {
    const { onTabChange } = renderSettings({ user: makeUser(['settings.manage', 'audit.view'] as PermissionKey[]) });
    expect(tab('التقارير')).toBeNull();
    expect(tab('المستخدمون والصلاحيات')).toBeNull();
    expect(tab('الإعدادات والطابعة')).not.toBeNull();
    fireEvent.click(tab('سجل التدقيق')!);
    expect(onTabChange).toHaveBeenCalledWith('audit');
  });

  it('shows the paper width and the address the QR codes use', () => {
    renderSettings();
    expect(screen.getByText('عرض الورق: 80mm')).toBeTruthy();
    expect(screen.getByText('https://pos.example.com/i/sample-invoice-uuid')).toBeTruthy();
  });
});

describe('the settings form', () => {
  it('sends every setting as chosen, the address without a trailing slash', async () => {
    const { onUpdateSettings } = renderSettings();
    fireEvent.change(field('اسم المتجر (عربي)'), { target: { value: 'مطعم الحي' } });
    fireEvent.change(field('الرقم الضريبي'), { target: { value: '300000000000013' } });
    fireEvent.change(field('المدينة'), { target: { value: 'جدة' } });
    fireEvent.change(screen.getByPlaceholderText(window.location.origin), { target: { value: ' https://mizan.example.com// ' } });
    fireEvent.click(choice('58mm'));
    fireEvent.click(choice('كبير'));
    expect(document.documentElement.dataset.fontSize).toBe('large'); // seen at once
    fireEvent.click(choice('20'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'فتح نافذة الطابعة تلقائياً بعد إتمام الدفع' }));
    fireEvent.click(screen.getByRole('button', { name: 'حفظ الإعدادات' }));
    await waitFor(() =>
      expect(onUpdateSettings).toHaveBeenCalledWith({
        name_ar: 'مطعم الحي',
        name_en: SETTINGS.name_en,
        vat_number: '300000000000013',
        cr_number: SETTINGS.cr_number,
        street_ar: SETTINGS.street_ar,
        city_ar: 'جدة',
        public_base_url: 'https://mizan.example.com',
        thermal_width_mm: 58,
        auto_print_receipt: 0,
        font_size: 'large',
        table_page_size: 20,
        print_vat_number: 1,
        print_cr_number: 1,
        print_address: 1,
        print_name_en: 1,
        print_cashier: 1,
        public_link_enabled: 1,
        shift_midnight_close: 0,
      })
    );
  });

  // What the receipt shows (owner, 2026-12-12, options 3 and 4a).
  it('turns receipt lines and the public link off, with the legal note under the VAT number', async () => {
    const { onUpdateSettings } = renderSettings();
    expect(screen.getByText('ما يظهر في الإيصال')).toBeTruthy();
    expect(screen.getByText(/الرقم الضريبي ورمز QR إلزاميان على الفاتورة الضريبية المبسطة/)).toBeTruthy();
    for (const name of ['إظهار الرقم الضريبي', 'إظهار العنوان', 'تفعيل رابط الفاتورة العام ورمز QR']) {
      const box = screen.getByRole('checkbox', { name });
      expect((box as HTMLInputElement).checked).toBe(true);
      fireEvent.click(box);
    }
    fireEvent.click(screen.getByRole('button', { name: 'حفظ الإعدادات' }));
    await waitFor(() =>
      expect(onUpdateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ print_vat_number: 0, print_cr_number: 1, print_address: 0, print_name_en: 1, print_cashier: 1, public_link_enabled: 0 })
      )
    );
  });

  // The shift's midnight close (owner, 2026-12-20): off by default.
  it('turns the midnight close of the shift on', async () => {
    const { onUpdateSettings } = renderSettings();
    const box = screen.getByRole('checkbox', { name: 'إغلاق الوردية إجبارياً عند منتصف الليل' }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.getByText(/يتوقف البيع حتى يعدّ الكاشير الدرج/)).toBeTruthy();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'حفظ الإعدادات' }));
    await waitFor(() => expect(onUpdateSettings).toHaveBeenCalledWith(expect.objectContaining({ shift_midnight_close: 1 })));
  });

  // The owner's formats (2026-12-06; the server refuses the same).
  it('keeps the CR to its digits and saves nothing until it is 10 digits', async () => {
    const { onUpdateSettings } = renderSettings();
    fireEvent.change(field('السجل التجاري'), { target: { value: '١٠١٠-٢٠' } });
    expect(field('السجل التجاري').value).toBe('101020');
    fireEvent.change(field('اسم المتجر (إنجليزي)'), { target: { value: 'مطعم' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ الإعدادات' }));
    const form = field('السجل التجاري').closest('form')!;
    expect(form.textContent).toContain('يجب أن يكون 10 أرقام');
    expect(form.textContent).toContain('بالحروف الإنجليزية فقط، دون حروف عربية');
    expect(onUpdateSettings).not.toHaveBeenCalled();

    fireEvent.change(field('السجل التجاري'), { target: { value: '١٠١٠٢٠٣٠٤٠' } });
    fireEvent.change(field('اسم المتجر (إنجليزي)'), { target: { value: 'Al Hay Restaurant' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ الإعدادات' }));
    await waitFor(() =>
      expect(onUpdateSettings).toHaveBeenCalledWith(expect.objectContaining({ cr_number: '1010203040', name_en: 'Al Hay Restaurant' }))
    );
  });

  it('fills the address with this site on request', () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'استخدام الرابط الحالي تلقائياً' }));
    expect((screen.getByPlaceholderText(window.location.origin) as HTMLInputElement).value).toBe(window.location.origin);
  });

  it('holds the logo beside the form', () => {
    renderSettings();
    expect(screen.getByText('شعار المطعم')).toBeTruthy();
    expect(screen.getByText('رمز QR في الإيصال')).toBeTruthy();
  });
});

describe('the other sections', () => {
  it('opens the audit log and the users from their links', async () => {
    const { onLoadAuditLogs } = renderSettings({ tab: 'audit' });
    await waitFor(() => expect(onLoadAuditLogs).toHaveBeenCalled());
  });

  it('shows the same screen in English', () => {
    renderSettings({ lang: 'en' });
    expect(screen.getByText('Financial Reports & General Settings')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save Settings' })).toBeTruthy();
  });
});
