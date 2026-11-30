import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { AUDIT_ACTION_LIST, type AuditAction } from '../../../shared/constants';
import type { AuditLogEntry, Language, ManagedUser } from '../../../shared/types';
import { ACTION_LABELS, fieldLabel, fieldValue } from '../../audit-labels';
import { formatDateTime } from '../../i18n';
import { TablePagination } from '../../components/TablePagination';

/** What the screen asks for: GET /api/v1/audit-logs (App.tsx does the request). */
export interface AuditLogQuery {
  page: number;
  pageSize: number;
  from?: string;
  to?: string;
  userId?: number;
  action?: AuditAction;
}

export interface AuditLogPage {
  rows: AuditLogEntry[];
  total: number;
}

interface AuditLogViewProps {
  lang: Language;
  /** For the user filter; only an administrator receives the list (users.manage). */
  users: ManagedUser[];
  pageSize: number;
  /** Resolves to null when the request failed (App has already shown why). */
  onLoad: (query: AuditLogQuery) => Promise<AuditLogPage | null>;
}

const TEXT = {
  title: { ar: 'سجل التدقيق', en: 'Audit log' },
  hint: {
    ar: 'كل عملية مالية أو إدارية: من قام بها، ومتى، وما الذي تغيّر. السجل للقراءة فقط.',
    en: 'Every financial or administrative change: who, when and what changed. Read only.',
  },
  from: { ar: 'من تاريخ', en: 'From' },
  to: { ar: 'إلى تاريخ', en: 'To' },
  user: { ar: 'المستخدم', en: 'User' },
  action: { ar: 'العملية', en: 'Action' },
  all: { ar: 'الكل', en: 'All' },
  time: { ar: 'الوقت', en: 'Time' },
  document: { ar: 'المستند', en: 'Document' },
  details: { ar: 'التفاصيل', en: 'Details' },
  empty: { ar: 'لا توجد عمليات مطابقة', en: 'No matching entries' },
  loading: { ar: 'جاري التحميل...', en: 'Loading...' },
  passwordChanged: { ar: 'تغيّرت كلمة المرور', en: 'password changed' },
} as const satisfies Record<string, Record<Language, string>>;

const isAction = (value: string): value is AuditAction => (AUDIT_ACTION_LIST as readonly string[]).includes(value);

function showValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) return value.map(showValue).join('، ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/**
 * A value in its own direction (Unicode FSI…PDI): an Arabic name next to the
 * arrow would otherwise pull the two values into one right-to-left run and
 * show the change backwards.
 */
const isolated = (text: string) => `\u2068${text}\u2069`;

/**
 * One line per fact, in the screen's language (owner, 2026-11-30): "field:
 * before ← after" for changes ("→" in English, read left to right), "field:
 * value" otherwise. Field names and stored codes become words
 * (src/audit-labels.ts); a field without a label keeps its own name.
 */
export function describeDetails(details: Record<string, unknown>, lang: Language): string[] {
  const shown = (field: string, value: unknown) => fieldValue(field, value, lang) ?? showValue(value);
  const arrow = lang === 'ar' ? '←' : '→';
  const lines: string[] = [];
  for (const [key, value] of Object.entries(details)) {
    if (key === 'changes' && value && typeof value === 'object') {
      for (const [field, change] of Object.entries(value)) {
        const known = change !== null && typeof change === 'object';
        const from = known && 'from' in change ? change.from : undefined;
        const to = known && 'to' in change ? change.to : undefined;
        lines.push(`${fieldLabel(field, lang)}: ${isolated(shown(field, from))} ${arrow} ${isolated(shown(field, to))}`);
      }
    } else if (key === 'password_changed') {
      if (value === true) lines.push(TEXT.passwordChanged[lang]);
    } else if (!(Array.isArray(value) && value.length === 0)) {
      lines.push(`${fieldLabel(key, lang)}: ${isolated(shown(key, value))}`);
    }
  }
  return lines;
}

/**
 * The audit log, read only (R3.4): who did what and when, newest first,
 * filtered by dates (Riyadh days), user and action. Needs audit.view.
 * Pages come through TanStack Query (R4.1): the page on screen stays while
 * the next one loads, and a page seen a moment ago shows at once.
 */
export function AuditLogView({ lang, users, pageSize, onLoad }: AuditLogViewProps) {
  const size = pageSize > 0 ? pageSize : 10;
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [userId, setUserId] = useState(0);
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);

  const query: AuditLogQuery = {
    page,
    pageSize: size,
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(userId ? { userId } : {}),
    ...(isAction(action) ? { action } : {}),
  };
  const pageQuery = useQuery({
    queryKey: ['audit-logs', query],
    // A failed load is reported by App and shows as an empty page.
    queryFn: async () => (await onLoad(query)) ?? { rows: [], total: 0 },
    placeholderData: keepPreviousData,
  });
  const result: AuditLogPage | undefined = pageQuery.data;

  // A new filter starts again at page 1.
  const filter = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setPage(1);
  };

  const loading = pageQuery.isPending || pageQuery.isPlaceholderData;
  const total = result?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / size));
  const inputClass =
    'h-10 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100';

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
      <div className="p-5 space-y-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-start gap-3">
          <ScrollText className="w-5 h-5 mt-0.5 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">{TEXT.title[lang]}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{TEXT.hint[lang]}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
            {TEXT.from[lang]}
            <input type="date" value={from} onChange={(e) => filter(setFrom)(e.target.value)} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
            {TEXT.to[lang]}
            <input type="date" value={to} onChange={(e) => filter(setTo)(e.target.value)} className={inputClass} />
          </label>
          {users.length > 0 && (
            <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
              {TEXT.user[lang]}
              <select value={userId} onChange={(e) => filter(setUserId)(Number(e.target.value))} className={inputClass}>
                <option value={0}>{TEXT.all[lang]}</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
            {TEXT.action[lang]}
            <select value={action} onChange={(e) => filter(setAction)(e.target.value)} className={inputClass}>
              <option value="">{TEXT.all[lang]}</option>
              {AUDIT_ACTION_LIST.map((a) => (
                <option key={a} value={a}>
                  {ACTION_LABELS[a][lang]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 dark:bg-slate-950/40 text-slate-500 dark:text-slate-400">
            <tr>
              <th className="px-4 py-2.5 text-start font-semibold">{TEXT.time[lang]}</th>
              <th className="px-4 py-2.5 text-start font-semibold">{TEXT.user[lang]}</th>
              <th className="px-4 py-2.5 text-start font-semibold">{TEXT.action[lang]}</th>
              <th className="px-4 py-2.5 text-start font-semibold">{TEXT.document[lang]}</th>
              <th className="px-4 py-2.5 text-start font-semibold">{TEXT.details[lang]}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(result?.rows ?? []).map((row) => (
              <tr key={row.id} className="align-top">
                <td className="px-4 py-2.5 whitespace-nowrap font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {formatDateTime(row.created_at, lang)}
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap font-medium text-slate-900 dark:text-slate-100">{row.user_name}</td>
                <td className="px-4 py-2.5 whitespace-nowrap text-slate-900 dark:text-slate-100">
                  {isAction(row.action) ? ACTION_LABELS[row.action][lang] : row.action}
                </td>
                <td dir="auto" className="px-4 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-300">
                  {row.entity_ref || '—'}
                </td>
                <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                  {describeDetails(row.details, lang).map((line, i) => (
                    // Each line takes the direction of its first word (the field's name).
                    <div key={i} dir="auto" className="break-words">
                      {line}
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {(loading || total === 0) && (
          <div className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            {loading ? TEXT.loading[lang] : TEXT.empty[lang]}
          </div>
        )}
      </div>

      <TablePagination
        lang={lang}
        currentPage={Math.min(page, totalPages)}
        totalPages={totalPages}
        totalItems={total}
        startItem={total === 0 ? 0 : (page - 1) * size + 1}
        endItem={Math.min(total, page * size)}
        onPageChange={setPage}
      />
    </div>
  );
}
