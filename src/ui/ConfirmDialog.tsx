import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import type { Language } from '../../shared/types';
import { translations } from '../i18n';
import { Modal } from './Modal';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** danger: the action removes or reverses something (red button). */
  tone?: 'danger' | 'primary';
}

/** Resolves to true when the user confirms. */
export type Confirm = (options: ConfirmOptions) => Promise<boolean>;

/** Outside the app (a screen shown alone): the browser's own question, as before R4.4. */
const browserConfirm: Confirm = async ({ title, message }) => window.confirm([title, message].filter(Boolean).join('\n\n'));

const ConfirmContext = createContext<Confirm>(browserConfirm);

/** Asks before something that cannot be undone: `if (!(await confirm({...}))) return;` */
export const useConfirm = (): Confirm => useContext(ConfirmContext);

/**
 * The dictionary isolates a code or a typed label inside a sentence (FSI …
 * PDI, e.g. an invoice number in Arabic); here it also stays on one line, so
 * "INV-2026-00003" never breaks after "INV-".
 */
function Sentence({ text }: { text: string }) {
  const parts = text.split(/⁨([^⁩]*)⁩/);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <bdi key={i} className="whitespace-nowrap">
            {part}
          </bdi>
        ) : (
          part
        )
      )}
    </>
  );
}

interface Pending {
  options: ConfirmOptions;
  resolve: (answer: boolean) => void;
}

/**
 * The app's own confirmation (R4.4, owner's option): Arabic, large buttons
 * for touch, the destructive one red, instead of the browser's window that
 * shows the site's address in English on the till. Escape or "Cancel" says
 * no; the answer is given once.
 */
export function ConfirmProvider({ lang, children }: { lang: Language; children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const answered = useRef(false);

  const confirm = useCallback<Confirm>(
    (options) =>
      new Promise<boolean>((resolve) => {
        answered.current = false;
        setPending({ options, resolve });
      }),
    []
  );

  const settle = (answer: boolean) => {
    if (!pending || answered.current) return;
    answered.current = true;
    pending.resolve(answer);
    setPending(null);
  };

  const options = pending?.options;
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {options && (
        <Modal onClose={() => settle(false)} className="fixed inset-0 z-60 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-lg">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              <Sentence text={options.title} />
            </h2>
            {options.message && (
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed whitespace-pre-line">
                <Sentence text={options.message} />
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => settle(false)}
                className="min-h-12 px-5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 dark:active:bg-slate-700"
              >
                {options.cancelLabel ?? translations[lang].confirmCancel}
              </button>
              <button
                type="button"
                onClick={() => settle(true)}
                className={`min-h-12 px-5 rounded-xl text-sm font-semibold text-white ${
                  options.tone === 'danger'
                    ? 'bg-red-600 hover:bg-red-700 active:bg-red-800'
                    : 'bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900'
                }`}
              >
                {options.confirmLabel}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}
