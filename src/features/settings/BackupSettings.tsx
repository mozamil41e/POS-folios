import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DatabaseBackup, ShieldCheck, TriangleAlert } from 'lucide-react';
import { BACKUP_REMINDER_DAYS } from '../../../shared/constants';
import { riyadhDayOf, riyadhToday } from '../../../shared/dates';
import type { BackupStatus } from '../../../shared/types';
import { formatDateTime } from '../../i18n';
import { useLang } from '../../i18n-context';
import { PRIMARY_BUTTON } from '../../ui';
import { useSettingsWords } from './messages';

interface BackupSettingsProps {
  /** Downloads one (settingsActions.downloadBackup); false after a failure, already reported. */
  onDownload: () => Promise<boolean>;
  /** The latest one downloaded; null after a failure, already reported. */
  onLoadStatus: () => Promise<BackupStatus | null>;
}

export const BACKUP_STATUS_KEY = ['backup-status'] as const;

/** Whole Riyadh days between the backup's day and today. */
function daysSince(at: string): number {
  return Math.round((Date.parse(riyadhToday()) - Date.parse(riyadhDayOf(at))) / 86_400_000);
}

function sizeText(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * The backup card of the settings (R8.6, owner 2026-12-06): one button that
 * saves the whole database to this device, and when the latest copy was
 * taken. Red when there is none, or when it is BACKUP_REMINDER_DAYS days old:
 * nothing makes a copy by itself, so the card is the reminder.
 */
export function BackupSettings({ onDownload, onLoadStatus }: BackupSettingsProps) {
  const t = useSettingsWords();
  const lang = useLang();
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: BACKUP_STATUS_KEY, queryFn: onLoadStatus });
  const [busy, setBusy] = useState(false);

  const download = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (await onDownload()) await queryClient.invalidateQueries({ queryKey: BACKUP_STATUS_KEY });
    } finally {
      setBusy(false);
    }
  };

  const latest = status.data?.latest ?? null;
  const days = latest ? daysSince(latest.at) : null;
  const overdue = status.data != null && (days === null || days >= BACKUP_REMINDER_DAYS);

  let line: string;
  if (status.isPending) line = t.backupLoading;
  else if (!status.data) line = t.backupUnknown;
  else if (!latest || days === null) line = t.backupNone;
  else line = t.backupLast(formatDateTime(latest.at, lang), t.backupAgo(days), latest.user_name);

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
      <div className="flex items-start gap-3">
        <DatabaseBackup className="w-5 h-5 mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t.backupTitle}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{t.backupHint}</p>
        </div>
      </div>

      <div
        role="status"
        className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs leading-relaxed ${
          overdue
            ? 'bg-red-50 border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-900 dark:text-red-300'
            : 'bg-slate-50 border-slate-200 text-slate-700 dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-300'
        }`}
      >
        {overdue ? (
          <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
        ) : (
          <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        )}
        <div className="space-y-0.5">
          <p>{line}</p>
          {latest && <p>{t.backupSize(sizeText(latest.bytes))}</p>}
          {latest && days !== null && days >= BACKUP_REMINDER_DAYS && <p className="font-semibold">{t.backupOverdue(BACKUP_REMINDER_DAYS)}</p>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void download()} disabled={busy} className={PRIMARY_BUTTON}>
          <DatabaseBackup className="w-4 h-4" aria-hidden="true" />
          {busy ? t.backupWorking : t.backupDownload}
        </button>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed flex-1 min-w-48">{t.backupPrivate}</p>
      </div>
    </section>
  );
}
