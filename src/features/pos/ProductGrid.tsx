import type { Language, Product } from '../../../shared/types';
import { holdsStock } from '../../../shared/constants';
import { formatMoney, translations } from '../../i18n';
import { productImageUrl } from '../../images';
import { posMessages } from './messages';
import { initialOf } from './till-look';
import { availableOf } from './useCart';

interface ProductGridProps {
  lang: Language;
  /** The products on sale that the search and the category tab keep, in the till's order. */
  products: Product[];
  colourOf: (category: string) => string;
  onAdd: (product: Product) => void;
}

/**
 * The product cards. The only part of the catalog that scrolls: `contain`
 * keeps a swipe at its top from reaching the page, where Android Chrome would
 * take it as pull-to-refresh and reload mid-sale.
 */
export function ProductGrid({ lang, products, colourOf, onAdd }: ProductGridProps) {
  const t = translations[lang];
  const words = posMessages[lang];
  const isAr = lang === 'ar';

  return (
    <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto overscroll-contain">
      {products.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center">
          <p className="text-base text-slate-500">
            {words.noMatches}
          </p>
        </div>
      ) : (
        // As many columns as fit (about 7 beside the cart at 1920px).
        <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3">
          {products.map((product) => {
            const priceInclVat = product.sell_price; // the sell price includes VAT (D5)
            const isOut = availableOf(product) <= 0;
            const isLow =
              holdsStock(product) &&
              product.stock_qty > 0 &&
              product.stock_qty <= product.min_stock_alert;
            const name = isAr ? product.name_ar : product.name_en;
            const picture = productImageUrl(product);

            return (
              <button
                key={product.id}
                type="button"
                disabled={isOut}
                onClick={() => onAdd(product)}
                className={`group text-start bg-white dark:bg-slate-900 border rounded-2xl p-2.5 transition-colors flex flex-col gap-2 ${
                  isOut
                    ? 'border-slate-200 dark:border-slate-800 opacity-55 cursor-not-allowed'
                    : 'border-slate-200 dark:border-slate-800 hover:border-emerald-600 dark:hover:border-emerald-500 active:border-emerald-600 active:bg-emerald-50 dark:active:bg-emerald-950/40 active:scale-[0.99]'
                }`}
              >
                {picture ? (
                  // Its picture beside the name (owner, 2026-12-12, option b): the card keeps its size.
                  <div className="flex items-start gap-2">
                    <img
                      src={picture}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="w-16 h-16 shrink-0 rounded-xl object-cover bg-slate-100 dark:bg-slate-800"
                    />
                    <h3 className="min-w-0 text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-3">{name}</h3>
                  </div>
                ) : (
                  <>
                    <div
                      aria-hidden="true"
                      className={`h-20 rounded-xl flex items-center justify-center text-3xl font-bold text-white ${colourOf(product.category_ar)}`}
                    >
                      {initialOf(name)}
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 min-h-10">{name}</h3>
                  </>
                )}
                <div
                  className={`text-xs font-medium tabular-nums truncate ${
                    isOut
                      ? 'text-red-600 dark:text-red-400'
                      : isLow
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {isOut
                    ? t.outOfStock
                    : holdsStock(product)
                    ? `${words.stockLabel} ${product.stock_qty} ${isAr ? product.unit_ar : product.unit_en}${isLow ? ` (${t.lowStock})` : ''}`
                    : // A dish holds no stock: the line stays, empty, so the cards keep one height.
                      ' '}
                </div>
                <div className="mt-auto text-lg font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                  {formatMoney(priceInclVat, lang)}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
