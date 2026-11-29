import { useEffect, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { AUDIT_ACTION_LIST, type AuditAction } from '../../shared/constants';
import type { AuditLogEntry, Language, ManagedUser } from '../../shared/types';
import { formatDateTime } from '../i18n';
import { TablePagination } from './TablePagination';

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

const ACTION_LABELS: Record<AuditAction, Record<Language, string>> = {
  'invoice.create': { ar: 'فاتورة بيع', en: 'Sale' },
  'credit_note.create': { ar: 'إشعار دائن (مرتجع)', en: 'Credit note' },
  'purchase.create': { ar: 'فاتورة مشتريات', en: 'Purchase' },
  'purchase.pay': { ar: 'سداد للمورد', en: 'Supplier payment' },
  'voucher.create': { ar: 'سند جديد', en: 'Voucher' },
  'voucher.void': { ar: 'إلغاء سند', en: 'Voucher voided' },
  'stock_movement.create': { ar: 'حركة مخزون يدوية', en: 'Stock movement' },
  'product.create': { ar: 'إضافة صنف', en: 'Product added' },
  'product.update': { ar: 'تعديل صنف', en: 'Product changed' },
  'product.delete': { ar: 'إيقاف صنف', en: 'Product removed' },
  'product.import': { ar: 'استيراد أصناف', en: 'Products imported' },
  'category.create': { ar: 'إضافة تصنيف', en: 'Category added' },
  'category.update': { ar: 'تعديل تصنيف', en: 'Category changed' },
  'category.delete': { ar: 'حذف تصنيف', en: 'Category deleted' },
  'category.reorder': { ar: 'ترتيب التصنيفات', en: 'Categories reordered' },
  'customer.create': { ar: 'إضافة عميل', en: 'Customer added' },
  'customer.update': { ar: 'تعديل عميل', en: 'Customer changed' },
  'supplier.create': { ar: 'إضافة مورد', en: 'Supplier added' },
  'supplier.update': { ar: 'تعديل مورد', en: 'Supplier changed' },
  'settings.update': { ar: 'تعديل الإعدادات', en: 'Settings changed' },
  'user.create': { ar: 'إضافة مستخدم', en: 'User added' },
  'user.update': { ar: 'تعديل مستخدم', en: 'User changed' },
  'user.delete': { ar: 'حذف مستخدم', en: 'User deleted' },
  'role.create': { ar: 'إضافة دور', en: 'Role added' },
  'role.update': { ar: 'تعديل دور', en: 'Role changed' },
  'role.delete': { ar: 'حذف دور', en: 'Role deleted' },
  'system.setup': { ar: 'الإعداد الأول للنظام', en: 'First-run setup' },
};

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

/** One line per fact: "field: before → after" for changes, "field: value" otherwise. */
export function describeDetails(details: Record<string, unknown>, lang: Language): string[] {
  const lines: string[] = [];
  for (const [key, value] of Object.entries(details)) {
    if (key === 'changes' && value && typeof value === 'object') {
      for (const [field, change] of Object.entries(value)) {
        const known = change !== null && typeof change === 'object';
        const from = known && 'from' in change ? change.from : undefined;
        const to = known && 'to' in change ? change.to : undefined;
        lines.push(`${field}: ${isolated(showValue(from))} → ${isolated(showValue(to))}`);
      }
    } else if (key === 'password_changed') {
      if (value === true) lines.push(TEXT.passwordChanged[lang]);
    } else if (!(Array.isArray(value) && value.length === 0)) {
      lines.push(`${key}: ${isolated(showValue(value))}`);
    }
  }
  return lines;
}

/**
 * The audit log, read only (R3.4): who did what and when, newest first,
 * filtered by dates (Riyadh days), user and action. Needs audit.view.
 */
export function AuditLogView({ lang, users, pageSize, onLoad }: AuditLogViewProps) {
  const size = pageSize > 0 ? pageSize : 10;
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [userId, setUserId] = useState(0);
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<AuditLogPage | null>(null);
  const [loadedKey, setLoadedKey] = useState('');

  const key = JSON.stringify({ from, to, userId, action, page, size });

  useEffect(() => {
    let active = true;
    void onLoad({
      page,
      pageSize: size,
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(userId ? { userId } : {}),
      ...(isAction(action) ? { action } : {}),
    }).then((loaded) => {
      if (!active) return;
      setResult(loaded ?? { rows: [], total: 0 });
      setLoadedKey(key);
    });
    return () => {
      active = false;
    };
  }, [key, onLoad, page, size, from, to, userId, action]);

  // A new filter starts again at page 1.
  const filter = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setPage(1);
  };

  const loading = loadedKey !== key;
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
                    // Each line takes the direction of its first word (an English field name).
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
