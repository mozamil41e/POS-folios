// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BackupSettings } from '../../src/features/settings/BackupSettings.tsx';
import type { BackupRecord, BackupStatus } from '../../shared/types.ts';
import { withQueries } from './fixtures.ts';

// R8.6 (owner 2026-12-06): the backup card of the settings. Nothing makes a
// copy by itself, so the card says when the latest was taken and turns red
// when there is none or it is 7 days old.

const DAY = 86_400_000;

function record(daysAgo: number): BackupRecord {
  return {
    at: new Date(Date.now() - daysAgo * DAY).toISOString(),
    user_name: 'المدير',
    file: 'mizan-backup-2026-12-01-2215.sql.gz',
    bytes: 12 * 1024,
    tables: 21,
    rows: 340,
  };
}

function renderCard(status: BackupStatus | null, onDownload = vi.fn<() => Promise<boolean>>(async () => true)) {
  const onLoadStatus = vi.fn<() => Promise<BackupStatus | null>>(async () => status);
  render(withQueries()(<BackupSettings onDownload={onDownload} onLoadStatus={onLoadStatus} />));
  return { onDownload, onLoadStatus };
}

const status = () => screen.getByRole('status');
const isRed = () => status().className.includes('bg-red-50');

describe('the backup card', () => {
  it('asks for the first backup, in red, when none was ever downloaded', async () => {
    renderCard({ latest: null });
    await screen.findByText('لم تُنزَّل أي نسخة احتياطية بعد. نزّل أول نسخة الآن.');
    expect(isRed()).toBe(true);
    expect(screen.getByRole('button', { name: 'تنزيل نسخة احتياطية' })).toBeTruthy();
    expect(screen.getByText(/احفظه في مكان آمن ولا ترسله لأحد/)).toBeTruthy();
  });

  it('says when the latest one was taken, how long ago, by whom and its size', async () => {
    renderCard({ latest: record(2) });
    await screen.findByText(/^آخر نسخة: .* \(قبل يومين\)، بواسطة المدير\.$/);
    expect(screen.getByText('حجم الملف: 12 KB')).toBeTruthy();
    expect(isRed()).toBe(false);
  });

  it('turns red once the latest one is 7 days old', async () => {
    renderCard({ latest: record(8) });
    await screen.findByText(/\(قبل 8 أيام\)/);
    expect(screen.getByText('مرّت 7 أيام أو أكثر على آخر نسخة. نزّل نسخة جديدة الآن.')).toBeTruthy();
    expect(isRed()).toBe(true);
  });

  it('is not red the day before', async () => {
    renderCard({ latest: record(6) });
    await screen.findByText(/\(قبل 6 أيام\)/);
    expect(isRed()).toBe(false);
  });

  it('says so when the status could not be read, without claiming there is no backup', async () => {
    renderCard(null);
    await screen.findByText('تعذّر معرفة تاريخ آخر نسخة.');
    expect(isRed()).toBe(false);
  });

  it('downloads one, waits for it, then reads the status again', async () => {
    let finish: (ok: boolean) => void = () => {};
    const onDownload = vi.fn<() => Promise<boolean>>(() => new Promise<boolean>((resolve) => (finish = resolve)));
    const { onLoadStatus } = renderCard({ latest: null }, onDownload);
    await screen.findByText(/لم تُنزَّل أي نسخة/);
    fireEvent.click(screen.getByRole('button', { name: 'تنزيل نسخة احتياطية' }));
    const working = await screen.findByRole('button', { name: 'جاري تجهيز النسخة...' });
    expect((working as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(working);
    expect(onDownload).toHaveBeenCalledTimes(1);
    await act(async () => finish(true));
    await waitFor(() => expect(onLoadStatus).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: 'تنزيل نسخة احتياطية' })).toBeTruthy();
  });

  it('does not read the status again after a failed download', async () => {
    const { onLoadStatus } = renderCard({ latest: null }, vi.fn<() => Promise<boolean>>(async () => false));
    await screen.findByText(/لم تُنزَّل أي نسخة/);
    fireEvent.click(screen.getByRole('button', { name: 'تنزيل نسخة احتياطية' }));
    await screen.findByRole('button', { name: 'تنزيل نسخة احتياطية' });
    expect(onLoadStatus).toHaveBeenCalledTimes(1);
  });
});
