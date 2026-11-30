/** The buttons of the screens (R4.6): at least 40px high, with a pressed state for touch. */
export const PRIMARY_BUTTON =
  'inline-flex items-center justify-center gap-1.5 min-h-10 px-5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 rounded-lg transition-colors disabled:opacity-50';

export const SECONDARY_BUTTON =
  'inline-flex items-center justify-center gap-1.5 min-h-10 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 dark:active:bg-slate-700';

export const DANGER_BUTTON =
  'inline-flex items-center justify-center gap-1.5 min-h-10 px-3.5 text-xs font-semibold rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-40 transition-colors';

/** A small square button holding an icon (row actions). Give it an aria-label. */
export const ICON_BUTTON = 'inline-flex items-center justify-center min-w-9 min-h-9 rounded-lg border transition-colors disabled:opacity-40';

/** The white window inside a Modal. */
export const MODAL_PANEL = 'w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto';
