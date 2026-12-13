import { useId, type InputHTMLAttributes, type ReactElement, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { numberKeys } from './formats';

/**
 * Small shared controls (R4.4), in the look the screens already use. The
 * screens move to them as they are split in R4.6.
 */

// ------------------------------------------------------------------ Tabs

export interface TabItem<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

/** The segmented tab bar of the screens (sales, reports & settings, users...). */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: ReadonlyArray<TabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  /** What the tabs choose, for screen readers. */
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start">
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(item.value)}
            className={`inline-flex items-center gap-1.5 min-h-9 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              selected
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white active:bg-white/60 dark:active:bg-slate-950/60'
            }`}
          >
            {item.icon}
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ fields

/** The look of a text field or a select (44px high for touch); `FormField` gives it its label. */
export const FIELD_CLASS =
  'w-full h-11 px-3 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700/30 focus:border-emerald-700 disabled:opacity-60';
const FIELD = FIELD_CLASS;

/** A search box with its magnifier; the placeholder doubles as its name. */
export function SearchInput({
  value,
  onChange,
  placeholder,
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={`relative ${className}`}>
      <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" aria-hidden="true" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className={`${FIELD} ps-9`}
      />
    </div>
  );
}

/**
 * A labelled field with its hint or its error under it; the control gets the
 * id, and the error is announced with it (aria-describedby, aria-invalid).
 */
export function FormField({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactElement;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
        {label}
      </label>
      {children({ id, ...(note ? { 'aria-describedby': noteId } : {}), ...(error ? { 'aria-invalid': true } : {}) })}
      {note && (
        <p id={noteId} className={`text-xs ${error ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}>
          {note}
        </p>
      )}
    </div>
  );
}

/** An amount in riyals: a decimal keypad on touch screens, never below zero. */
export function MoneyInput({
  value,
  onChange,
  currency,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: string;
  onChange: (value: string) => void;
  /** ر.س or SAR. */
  currency: string;
}) {
  return (
    <div className="relative">
      <input
        {...rest}
        type="number"
        inputMode="decimal"
        min={rest.min ?? 0}
        step={rest.step ?? '0.01'}
        onKeyDown={rest.onKeyDown ?? numberKeys()}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${FIELD} pe-12 font-mono tabular-nums text-end`}
      />
      <span aria-hidden="true" className="absolute top-1/2 -translate-y-1/2 end-3 text-xs text-slate-400">
        {currency}
      </span>
    </div>
  );
}

// ------------------------------------------------------------------ figures

const STRIP_COLUMNS = { 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4' } as const;

/**
 * A screen's summary strip: one card, its figures side by side (two per row on
 * a narrow screen). Tailwind 4's divide-x already follows the reading
 * direction (inline-start/end): never add rtl:divide-x-reverse, which put the
 * lines on the wrong side in Arabic.
 */
export function KpiStrip({ columns = 4, children }: { columns?: keyof typeof STRIP_COLUMNS; children: ReactNode }) {
  return (
    <div
      className={`grid grid-cols-2 ${STRIP_COLUMNS[columns]} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800`}
    >
      {children}
    </div>
  );
}

const KPI_TONES = {
  default: 'text-slate-900 dark:text-white',
  good: 'text-emerald-700 dark:text-emerald-400',
  warn: 'text-amber-600 dark:text-amber-400',
  bad: 'text-red-600 dark:text-red-400',
  muted: 'text-slate-700 dark:text-slate-300',
} as const;

/** One figure of a screen's summary strip (sales today, profit...). */
export function KpiCard({ label, value, sub, tone = 'default' }: { label: string; value: string; sub?: string; tone?: keyof typeof KPI_TONES }) {
  const toneClass = KPI_TONES[tone];
  return (
    <div className="p-4 space-y-1">
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
      <div className={`text-2xl font-bold font-mono tabular-nums ${toneClass}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500 dark:text-slate-400">{sub}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ toast

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'error';
}

/**
 * The short message after a save. Taps pass through it: on the till its
 * corner is the checkout button. The live region stays on the page, so screen
 * readers read each new message; an error interrupts.
 */
export function Toast({ toast }: { toast: ToastMessage | null }) {
  return (
    <div aria-live="polite" className="fixed bottom-5 end-5 z-50 max-w-sm pointer-events-none">
      {toast && (
        <div
          key={toast.id}
          role={toast.tone === 'error' ? 'alert' : undefined}
          className={`px-4 py-3 rounded-xl border text-xs font-medium shadow-md whitespace-pre-line ${
            toast.tone === 'error'
              ? 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
              : 'bg-slate-900 dark:bg-white border-slate-800 dark:border-slate-200 text-white dark:text-slate-900'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
