import { Component, type ErrorInfo, type ReactNode } from 'react';
import type { Language } from '../../shared/types';
import { isMissingBuildFile, page } from '../stale-build';

interface ErrorBoundaryProps {
  lang: Language;
  /** Where "back to the till" goes; left out when there is no till to go back to. */
  onGoHome?: () => void;
  children: ReactNode;
}

interface ErrorBoundaryState {
  failed: boolean;
  /** The screen's file is gone after a deploy: "Try again" reloads into the new build. */
  staleBuild: boolean;
}

const TEXT = {
  title: { ar: 'حدث خطأ في هذه الشاشة', en: 'Something went wrong on this screen' },
  hint: {
    ar: 'بقية النظام يعمل. أعد المحاولة، وإن تكرر الخطأ فأبلغ المسؤول عن النظام.',
    en: 'The rest of the system works. Try again; if it happens again, tell the system administrator.',
  },
  retry: { ar: 'إعادة المحاولة', en: 'Try again' },
  home: { ar: 'العودة لشاشة البيع', en: 'Back to the till' },
} as const satisfies Record<string, Record<Language, string>>;

/**
 * A screen that throws while rendering shows this message instead of taking
 * the whole page down to a blank one (R4.5). Wrapped around each screen in
 * App.tsx, keyed by the link, so moving to another screen starts afresh; the
 * side navigation and the receipt stay outside it.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { failed: false, staleBuild: false };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { failed: true, staleBuild: isMissingBuildFile(error) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // The browser console of the till: what support asks for.
    console.error('Screen failed', error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const { lang, onGoHome } = this.props;
    return (
      <div role="alert" className="max-w-lg mx-auto my-12 p-6 rounded-2xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 text-center space-y-3">
        <h2 className="text-base font-bold text-red-700 dark:text-red-400">{TEXT.title[lang]}</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{TEXT.hint[lang]}</p>
        <div className="flex flex-wrap justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => (this.state.staleBuild ? page.reload() : this.setState({ failed: false, staleBuild: false }))}
            className="min-h-11 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white text-sm font-semibold"
          >
            {TEXT.retry[lang]}
          </button>
          {onGoHome && (
            <button
              type="button"
              onClick={() => {
                this.setState({ failed: false, staleBuild: false });
                onGoHome();
              }}
              className="min-h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 text-sm font-semibold"
            >
              {TEXT.home[lang]}
            </button>
          )}
        </div>
      </div>
    );
  }
}
