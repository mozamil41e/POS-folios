// The till's product cards and touch choices, shared by the till and its
// arrange mode (owner, 2026-12-12) so both look the same.

// A product without a picture starts with a coloured tile and its first
// letter. Each category has its own colour, taken from this palette in tab
// order (so neighbouring tabs never share one), which lets the cashier tell
// sections apart at a glance on the till's touch screen.
const TILE_COLOURS = [
  'bg-emerald-600',
  'bg-sky-600',
  'bg-amber-500',
  'bg-rose-500',
  'bg-violet-600',
  'bg-teal-600',
  'bg-indigo-600',
  'bg-orange-500',
];

export function tileColourAt(index: number): string {
  return TILE_COLOURS[index % TILE_COLOURS.length] ?? 'bg-slate-500';
}

export const initialOf = (name: string) => Array.from(name.trim())[0] ?? '•';

// Touch choices (categories, invoice type, payment method): one look, at least
// 48px high; `active:` gives the press feedback hover cannot give on touch.
export const CHOICE_BASE =
  'inline-flex items-center justify-center rounded-xl border text-sm font-semibold transition-colors whitespace-nowrap shrink-0';
export const CHOICE_ON = 'bg-emerald-600 border-emerald-600 text-white';
export const CHOICE_OFF =
  'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500 active:bg-emerald-50 dark:active:bg-emerald-950/40';
