import { useMemo, useState } from 'react';
import { ArrowDownUp, Edit3, EyeOff, PackageX, RotateCcw, Trash2 } from 'lucide-react';
import { holdsStock } from '../../../shared/constants';
import type { Product } from '../../../shared/types';
import { useLang, useT } from '../../i18n-context';
import { productImageUrl } from '../../images';
import { DataTable, ICON_BUTTON, SearchInput, useConfirm, type Column } from '../../ui';
import { useInventoryWords } from './messages';

type StockFilter = 'all' | 'low' | 'out' | 'inactive';

// A dish holds no stock (owner, 2026-12-01): it is never low or out.
const isLowStock = (p: Product) => holdsStock(p) && p.stock_qty > 0 && p.stock_qty <= p.min_stock_alert;
const isOutOfStock = (p: Product) => holdsStock(p) && p.stock_qty <= 0;

interface ProductsTabProps {
  products: Product[];
  pageSize: number;
  canViewCost: boolean;
  canEdit: boolean;
  canAdjust: boolean;
  onEdit: (product: Product) => void;
  onAdjust: (product: Product) => void;
  /** Stock thrown away (owner, 2026-12-14): the button shows only when given, for a product with stock. */
  onWaste?: (product: Product) => void;
  /** Disable / enable and delete (owner, 2026-12-12): each button shows only when its handler is given. */
  onSetActive?: (product: Product, active: boolean) => Promise<boolean>;
  onDelete?: (product: Product) => Promise<boolean>;
  /** The disabled products, for the "disabled" filter (shown only when given). */
  onLoadInactive?: () => Promise<Product[] | null>;
}

/** The product list: search, the low / out of stock / disabled filter, and one row per product. */
export function ProductsTab({ products, pageSize, canViewCost, canEdit, canAdjust, onEdit, onAdjust, onWaste, onSetActive, onDelete, onLoadInactive }: ProductsTabProps) {
  const t = useInventoryWords();
  const common = useT();
  const lang = useLang();
  const isAr = lang === 'ar';
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  /** The disabled products, asked for each time their filter is chosen; null before. */
  const [inactive, setInactive] = useState<Product[] | null>(null);
  const confirm = useConfirm();
  const nameOf = (p: Product) => (isAr ? p.name_ar : p.name_en);

  const reloadInactive = async () => {
    const list = await onLoadInactive?.();
    if (list) setInactive(list);
  };
  const chooseFilter = (key: StockFilter) => {
    setStockFilter(key);
    if (key === 'inactive') void reloadInactive();
  };
  const disable = async (p: Product) => {
    const message = holdsStock(p) && p.stock_qty > 0 ? `${t.disableMessage} ${t.disableStock(p.stock_qty)}` : t.disableMessage;
    if (!(await confirm({ title: t.disableTitle(nameOf(p)), message, confirmLabel: t.disableAction }))) return;
    await onSetActive?.(p, false);
  };
  const enable = async (p: Product) => {
    if (await onSetActive?.(p, true)) await reloadInactive();
  };
  const remove = async (p: Product) => {
    if (!(await confirm({ title: t.deleteTitle(nameOf(p)), message: t.deleteMessage, confirmLabel: t.deleteAction, tone: 'danger' }))) return;
    if ((await onDelete?.(p)) && stockFilter === 'inactive') await reloadInactive();
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const source = stockFilter === 'inactive' ? (inactive ?? []) : products;
    return source.filter((p) => {
      if (stockFilter === 'low' && !isLowStock(p)) return false;
      if (stockFilter === 'out' && !isOutOfStock(p)) return false;
      if (!q) return true;
      return [p.name_ar, p.name_en, p.sku].some((text) => text.toLowerCase().includes(q));
    });
  }, [products, inactive, search, stockFilter]);

  const columns: Column<Product>[] = [
    { key: 'sku', header: common.skuCol, className: 'font-mono tabular-nums', cell: (p) => p.sku },
    {
      key: 'product',
      header: common.productCol,
      cell: (p) => {
        const picture = productImageUrl(p);
        return (
          <div className="flex items-center gap-2.5">
            {/* Its picture (owner, 2026-12-12), loaded when the row is shown. */}
            {picture && <img src={picture} alt="" loading="lazy" decoding="async" className="w-9 h-9 shrink-0 rounded-lg object-cover bg-slate-100 dark:bg-slate-800" />}
            <div className="min-w-0">
              <div className="font-semibold text-slate-900 dark:text-white">{isAr ? p.name_ar : p.name_en}</div>
              {p.kind !== 'stocked' && (
                <span
                  className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                    p.kind === 'dish'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                      : p.kind === 'prepared'
                        ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-400'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400'
                  }`}
                >
                  {p.kind === 'dish' ? t.kindBadgeDish : p.kind === 'prepared' ? t.kindBadgePrepared : t.kindBadgeRaw}
                </span>
              )}
              {p.expiry_date && (
                <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                  {t.expiryPrefix} {p.expiry_date}
                </div>
              )}
            </div>
          </div>
        );
      },
    },
    { key: 'category', header: t.categoryCol, cell: (p) => (isAr ? p.category_ar : p.category_en) },
    ...(canViewCost
      ? [{ key: 'cost', header: t.costCol, align: 'end' as const, className: 'font-mono tabular-nums', cell: (p: Product) => (p.cost_price ?? 0).toFixed(2) }]
      : []),
    // The price as entered: it includes VAT (D5).
    // A raw material is never sold: no price.
    { key: 'price', header: t.priceCol, align: 'end', className: 'font-mono font-semibold tabular-nums', cell: (p) => (p.kind === 'raw' ? t.noStock : p.sell_price.toFixed(2)) },
    { key: 'stock', header: t.stockCol, align: 'end', className: 'font-mono font-bold tabular-nums', cell: (p) => (holdsStock(p) ? p.stock_qty : t.noStock) },
    {
      key: 'status',
      header: t.statusCol,
      cell: (p) =>
        p.active === 0 ? (
          <span className="font-medium text-slate-500 dark:text-slate-400">{t.disabledStatus}</span>
        ) : !holdsStock(p) ? (
          <span className="font-medium text-slate-500 dark:text-slate-400">{t.madeToOrder}</span>
        ) : p.stock_qty <= 0 ? (
          <span className="font-medium text-red-600 dark:text-red-400">{common.outOfStock}</span>
        ) : isLowStock(p) ? (
          <span className="font-medium text-amber-600 dark:text-amber-400">{common.lowStock}</span>
        ) : (
          <span className="font-medium text-emerald-700 dark:text-emerald-400">{t.available}</span>
        ),
    },
    ...(canEdit || canAdjust
      ? [
          {
            key: 'actions',
            header: common.actionsCol,
            align: 'end' as const,
            cell: (p: Product) => (
              <div className="inline-flex items-center gap-2">
                {p.active === 0 && canEdit && onSetActive && (
                  <button
                    type="button"
                    onClick={() => void enable(p)}
                    className={`${ICON_BUTTON} gap-1 px-2.5 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-emerald-700 dark:text-emerald-400 whitespace-nowrap`}
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    {t.enableAction}
                  </button>
                )}
                {p.active !== 0 && canAdjust && holdsStock(p) && (
                  <button
                    type="button"
                    onClick={() => onAdjust(p)}
                    className={`${ICON_BUTTON} gap-1 px-2.5 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap`}
                  >
                    <ArrowDownUp className="w-3 h-3" aria-hidden="true" />
                    {t.restockAction}
                  </button>
                )}
                {p.active !== 0 && canAdjust && onWaste && holdsStock(p) && p.stock_qty > 0 && (
                  <button
                    type="button"
                    onClick={() => onWaste(p)}
                    aria-label={`${t.wasteTitle}: ${nameOf(p)}`}
                    className={`${ICON_BUTTON} gap-1 px-2.5 border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-700 dark:text-red-400 whitespace-nowrap`}
                  >
                    <PackageX className="w-3 h-3" aria-hidden="true" />
                    {t.wasteAction}
                  </button>
                )}
                {p.active !== 0 && canEdit && (
                  <button
                    type="button"
                    onClick={() => onEdit(p)}
                    title={common.editAction}
                    aria-label={common.editAction}
                    className={`${ICON_BUTTON} border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300`}
                  >
                    <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
                {p.active !== 0 && canEdit && onSetActive && (
                  <button
                    type="button"
                    onClick={() => void disable(p)}
                    title={t.disableAction}
                    aria-label={`${t.disableAction} ${nameOf(p)}`}
                    className={`${ICON_BUTTON} border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300`}
                  >
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
                {canEdit && onDelete && (
                  <button
                    type="button"
                    onClick={() => void remove(p)}
                    title={t.deleteAction}
                    aria-label={`${t.deleteAction} ${nameOf(p)}`}
                    className={`${ICON_BUTTON} border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400`}
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ),
          },
        ]
      : []),
  ];

  const filters: Array<{ key: StockFilter; label: string }> = [
    { key: 'all', label: common.filterAll },
    { key: 'low', label: t.filterLow },
    { key: 'out', label: t.filterOut },
    ...(canEdit && onLoadInactive ? [{ key: 'inactive' as const, label: t.filterInactive }] : []),
  ];
  const toolbar = (
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
      <SearchInput value={search} onChange={setSearch} placeholder={common.searchProducts} className="flex-1 max-w-sm" />
      <div role="group" aria-label={t.stockFilter} className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start">
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={stockFilter === f.key}
            onClick={() => chooseFilter(f.key)}
            className={`min-h-9 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              stockFilter === f.key
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 active:bg-white/60 dark:active:bg-slate-950/60'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <DataTable
      lang={lang}
      columns={columns}
      rows={rows}
      rowKey={(p) => p.id}
      emptyText={stockFilter === 'inactive' && !search.trim() ? t.noInactive : t.noMatches}
      pageSize={pageSize}
      resetKey={`${search}|${stockFilter}`}
      caption={t.catalogTab}
      toolbar={toolbar}
    />
  );
}
