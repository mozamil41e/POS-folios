import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Check, GripVertical, LayoutGrid, X } from 'lucide-react';
import type { Category, Language, Product } from '../../../shared/types';
import { isSellable } from '../../../shared/constants';
import { formatMoney } from '../../i18n';
import { productImageUrl } from '../../images';
import { byTillOrder, mergeOrder, moveItem, orderChanged } from '../../till-order';
import { posMessages, type PosWords } from './messages';
import { CHOICE_BASE, CHOICE_OFF, CHOICE_ON, initialOf } from './till-look';

/** What the arrange mode saves; null where nothing changed. */
export interface TillOrder {
  /** Every active product (raw materials included, kept in their places). */
  products: number[] | null;
  /** Every category. */
  categories: number[] | null;
}

interface TillArrangeProps {
  lang: Language;
  /** Every active product: the till shows the sellable ones, the others keep their places. */
  products: Product[];
  /** Every category, in its order (Inventory > Categories). */
  categories: Category[];
  /** The tile colour of a category's products, as the till shows them. */
  colourOf: (categoryAr: string) => string;
  /** Saves what changed; true once saved. */
  onSave: (order: TillOrder) => Promise<boolean>;
  onClose: () => void;
}

type TabKey = 'all' | number;

/**
 * The till's arrange mode (owner, 2026-12-12, options 1a 2a 3a 4a): the
 * products and the category tabs are dragged into place (press and hold on
 * touch, as a tap must stay a tap), then saved for every device. Loaded only
 * when opened, with dnd-kit, so the till starts without it. A tap here adds
 * nothing to the cart; inside a category, its products move among themselves.
 */
export function TillArrange({ lang, products, categories, colourOf, onSave, onClose }: TillArrangeProps) {
  const t = posMessages[lang];
  const isAr = lang === 'ar';
  // Taken once: the order being arranged, and what it was, to save only a change.
  const [startProducts] = useState(() => [...products].sort(byTillOrder).map((p) => p.id));
  const [startCategories] = useState(() =>
    [...categories].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id).map((c) => c.id)
  );
  const [productOrder, setProductOrder] = useState(startProducts);
  const [categoryOrder, setCategoryOrder] = useState(startCategories);
  const [tab, setTab] = useState<TabKey>('all');
  const [saving, setSaving] = useState(false);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const sellableNames = useMemo(() => new Set(products.filter(isSellable).map((p) => p.category_ar)), [products]);

  // The tabs the till shows: categories holding something to sell.
  const tabIds = categoryOrder.filter((id) => sellableNames.has(categoryById.get(id)?.name_ar ?? ''));
  const tabName = tab === 'all' ? null : (categoryById.get(tab)?.name_ar ?? null);
  const shownIds = productOrder.filter((id) => {
    const product = productById.get(id);
    return product !== undefined && isSellable(product) && (tabName === null || product.category_ar === tabName);
  });

  const productName = (id: UniqueIdentifier) => {
    const product = productById.get(Number(id));
    return product ? (isAr ? product.name_ar : product.name_en) : '';
  };
  const categoryName = (id: UniqueIdentifier) => {
    const category = categoryById.get(Number(id));
    return category ? (isAr ? category.name_ar : category.name_en) : '';
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Press and hold: a swipe still scrolls the grid.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    // Space picks up and drops; Enter is left to choose a tab.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] },
    })
  );

  /** Moves the dragged item to where it was dropped, among the items shown; the hidden ones keep their places. */
  const dropped =
    (shown: number[], update: (change: (order: number[]) => number[]) => void) =>
    ({ active, over }: DragEndEvent) => {
      if (!over || active.id === over.id) return;
      const from = shown.indexOf(Number(active.id));
      const to = shown.indexOf(Number(over.id));
      if (from < 0 || to < 0) return;
      const moved = moveItem(shown, from, to);
      update((order) => mergeOrder(order, moved));
    };

  const save = async () => {
    const order: TillOrder = {
      products: orderChanged(productOrder, startProducts) ? productOrder : null,
      categories: orderChanged(categoryOrder, startCategories) ? categoryOrder : null,
    };
    if (!order.products && !order.categories) {
      onClose();
      return;
    }
    setSaving(true);
    if (await onSave(order)) onClose();
    else setSaving(false);
  };

  return (
    <section aria-label={t.arrangeTitle} className="w-full lg:flex-1 min-w-0 flex flex-col gap-4 lg:min-h-0">
      <div className="shrink-0 bg-white dark:bg-slate-900 border-2 border-amber-400 dark:border-amber-500 rounded-2xl p-3 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-48">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{t.arrangeTitle}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">{t.arrangeHint}</p>
          </div>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 h-12 px-5 text-sm font-semibold bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 disabled:opacity-60 text-white rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            <Check className="w-5 h-5 shrink-0" aria-hidden="true" />
            {t.saveArrangement}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 h-12 px-5 text-sm font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 active:bg-slate-300 dark:active:bg-slate-700 disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            <X className="w-5 h-5 shrink-0" aria-hidden="true" />
            {t.cancelArrangement}
          </button>
        </div>

        <DndContext
          id="till-arrange-categories"
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={dropped(tabIds, setCategoryOrder)}
          accessibility={{ screenReaderInstructions: { draggable: t.arrangeKeyboard }, announcements: announcementsFor(t, categoryName) }}
        >
          <SortableContext items={tabIds} strategy={rectSortingStrategy}>
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button type="button" onClick={() => setTab('all')} className={`${CHOICE_BASE} gap-2 min-h-12 px-4 ${tab === 'all' ? CHOICE_ON : CHOICE_OFF}`}>
                <LayoutGrid className="w-5 h-5 shrink-0" aria-hidden="true" />
                {t.allCategories}
              </button>
              {tabIds.map((id) => (
                <Sortable key={id} id={id} label={categoryName(id)} onClick={() => setTab(id)} className={`${CHOICE_BASE} gap-2 min-h-12 px-4 ${tab === id ? CHOICE_ON : CHOICE_OFF}`}>
                  <span aria-hidden="true" className={`w-3 h-3 rounded-full shrink-0 ${colourOf(categoryById.get(id)?.name_ar ?? '')}`} />
                  {categoryName(id)}
                  <GripVertical className="w-4 h-4 shrink-0 opacity-60" aria-hidden="true" />
                </Sortable>
              ))}
            </div>
          </SortableContext>
        </DndContext>
      </div>

      <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto overscroll-contain">
        <DndContext
          id="till-arrange-products"
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={dropped(shownIds, setProductOrder)}
          accessibility={{ screenReaderInstructions: { draggable: t.arrangeKeyboard }, announcements: announcementsFor(t, productName) }}
        >
          <SortableContext items={shownIds} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3">
              {shownIds.map((id) => {
                const product = productById.get(id);
                if (!product) return null;
                const name = productName(id);
                const picture = productImageUrl(product);
                return (
                  <Sortable
                    key={id}
                    id={id}
                    label={name}
                    className="relative text-start bg-white dark:bg-slate-900 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-2.5 flex flex-col gap-2 cursor-grab"
                  >
                    <GripVertical className="absolute top-2 end-2 w-4 h-4 text-slate-400" aria-hidden="true" />
                    {picture ? (
                      <div className="flex items-start gap-2">
                        <img src={picture} alt="" draggable={false} loading="lazy" decoding="async" className="w-16 h-16 shrink-0 rounded-xl object-cover bg-slate-100 dark:bg-slate-800 pointer-events-none" />
                        <h3 className="min-w-0 text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-3">{name}</h3>
                      </div>
                    ) : (
                      <>
                        <div aria-hidden="true" className={`h-20 rounded-xl flex items-center justify-center text-3xl font-bold text-white ${colourOf(product.category_ar)}`}>
                          {initialOf(name)}
                        </div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 min-h-10">{name}</h3>
                      </>
                    )}
                    <div className="mt-auto text-lg font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">{formatMoney(product.sell_price, lang)}</div>
                  </Sortable>
                );
              })}
            </div>
          </SortableContext>
        </DndContext>
      </div>
    </section>
  );
}

/** What a screen reader hears while an item moves, in the user's language. */
function announcementsFor(t: PosWords, nameOf: (id: UniqueIdentifier) => string): Announcements {
  return {
    onDragStart: ({ active }) => t.dragPicked(nameOf(active.id)),
    onDragOver: ({ active, over }) => (over ? t.dragOver(nameOf(active.id), nameOf(over.id)) : undefined),
    onDragEnd: ({ active, over }) => (over ? t.dragDropped(nameOf(active.id), nameOf(over.id)) : t.dragCancelled(nameOf(active.id))),
    onDragCancel: ({ active }) => t.dragCancelled(nameOf(active.id)),
  };
}

interface SortableProps {
  id: number;
  label: string;
  className: string;
  onClick?: () => void;
  children: ReactNode;
}

/** One draggable card or tab: moved by transform only (no stretching between sizes). */
function Sortable({ id, label, className, onClick, children }: SortableProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    // No "save image" or text selection menu on a long press (Android Chrome).
    WebkitTouchCallout: 'none',
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      aria-label={label}
      onClick={onClick}
      onKeyUp={onClick ? (e) => e.key === 'Enter' && onClick() : undefined}
      onContextMenu={(e) => e.preventDefault()}
      className={`${className} select-none ${isDragging ? 'z-10 shadow-xl ring-2 ring-emerald-600 opacity-90' : ''}`}
    >
      {children}
    </div>
  );
}
