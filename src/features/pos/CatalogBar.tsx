import { useState, type FormEvent, type RefObject } from 'react';
import { ArrowUpDown, Barcode, LayoutGrid, Maximize2, Minimize2, Search } from 'lucide-react';
import type { Language } from '../../../shared/types';
import { translations } from '../../i18n';
import { posMessages } from './messages';
import { CHOICE_BASE, CHOICE_OFF, CHOICE_ON } from './till-look';

/** A category tab: its Arabic name as the key, its name in the screen language as the label. */
export interface CategoryTab {
  key: string;
  label: string;
}

interface CatalogBarProps {
  lang: Language;
  /** F2 puts the cursor here. */
  barcodeRef: RefObject<HTMLInputElement | null>;
  /** A scanned or typed code; true once its product went into the cart (the field then empties). */
  onScan: (code: string) => boolean;
  search: string;
  onSearch: (value: string) => void;
  canArrange: boolean;
  onArrange: () => void;
  isFullscreen: boolean;
  onToggleFullscreen?: () => void;
  categories: CategoryTab[];
  selectedCategory: string;
  onSelectCategory: (key: string) => void;
  colourOf: (category: string) => string;
}

/** The top of the till: the barcode field, the search, the arrange and fullscreen buttons, and the category tabs. */
export function CatalogBar({
  lang,
  barcodeRef,
  onScan,
  search,
  onSearch,
  canArrange,
  onArrange,
  isFullscreen,
  onToggleFullscreen,
  categories,
  selectedCategory,
  onSelectCategory,
  colourOf,
}: CatalogBarProps) {
  const t = translations[lang];
  const words = posMessages[lang];
  const [barcodeInput, setBarcodeInput] = useState('');

  const handleBarcodeSubmit = (e: FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    if (onScan(code)) setBarcodeInput('');
  };

  return (
    // Scanner & Search Bar
    <div className="shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 space-y-3">
      <div className="flex flex-col md:flex-row gap-3">
        <form onSubmit={handleBarcodeSubmit} className="flex-3 min-w-0 flex gap-2">
          <div className="relative flex-1">
            <Barcode className="w-5 h-5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              ref={barcodeRef}
              type="text"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder={words.barcodePlaceholder}
              className="w-full h-12 ps-10 pe-3 text-base font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700/30 focus:border-emerald-700"
            />
          </div>
          <button
            type="submit"
            className="h-12 px-5 text-sm font-semibold bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            {words.addByBarcode}
          </button>
        </form>

        {/* Shares the row with the barcode field: a fixed width left the
            barcode field a few letters wide beside the side navigation. */}
        <div className="relative md:flex-2 md:min-w-0">
          <Search className="w-5 h-5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={t.searchProducts}
            className="w-full h-12 ps-10 pe-3 text-base bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700/30 focus:border-emerald-700"
          />
        </div>

        {canArrange && (
          <button
            type="button"
            onClick={onArrange}
            title={words.arrangeProducts}
            aria-label={words.arrangeProducts}
            className="inline-flex items-center justify-center gap-2 h-12 min-w-12 px-3 2xl:px-4 text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 active:bg-emerald-100 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-300 dark:hover:border-emerald-800"
          >
            <ArrowUpDown className="w-5 h-5 shrink-0" aria-hidden="true" />
            {/* Icon only beside the side navigation, as the fullscreen button. */}
            <span className="hidden 2xl:inline">{words.arrangeProducts}</span>
          </button>
        )}

        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? words.exitFullscreenTitle : words.enterFullscreenTitle}
            aria-label={isFullscreen ? words.exitFullscreen : words.enterFullscreen}
            className={`inline-flex items-center justify-center gap-2 h-12 min-w-12 px-3 2xl:px-4 text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
              isFullscreen
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white hover:opacity-90'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-300 dark:hover:border-emerald-800'
            }`}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-5 h-5 shrink-0" />
                <span>{words.exitFullscreen}</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                {/* Icon only beside the side navigation on the till, so the
                    barcode field keeps its width (owner, 2026-11-29); the
                    name stays in the tooltip and for screen readers. The
                    way back ("إظهار القوائم") always shows its text. */}
                <span className="hidden 2xl:inline">{words.enterFullscreen}</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => onSelectCategory('all')}
          className={`${CHOICE_BASE} gap-2 min-h-12 px-4 ${selectedCategory === 'all' ? CHOICE_ON : CHOICE_OFF}`}
        >
          <LayoutGrid className="w-5 h-5 shrink-0" aria-hidden="true" />
          {words.allCategories}
        </button>
        {categories.map((cat) => (
          <button
            key={cat.key}
            type="button"
            onClick={() => onSelectCategory(cat.key)}
            className={`${CHOICE_BASE} gap-2 min-h-12 px-4 ${selectedCategory === cat.key ? CHOICE_ON : CHOICE_OFF}`}
          >
            <span aria-hidden="true" className={`w-3 h-3 rounded-full shrink-0 ${colourOf(cat.key)}`} />
            {cat.label}
          </button>
        ))}
      </div>
    </div>
  );
}
