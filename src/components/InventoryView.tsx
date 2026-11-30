import { useMemo, useState } from 'react';
import { ArrowDownUp, Edit3, FileSpreadsheet, PackagePlus, Search, Upload, X } from 'lucide-react';
import type { AuthUser, Category, Language, Product, StockMovement } from '../../shared/types';
import type { ImportReport } from '../../shared/schemas/product-import';
import { formatDateTime, formatMoney, translations } from '../i18n';
import { hasPermission } from '../../shared/permissions';
import { CategoriesPanel, type CategoryHandlers } from './CategoriesPanel';
import { ProductImport, downloadImportTemplate } from './ProductImport';
import { TablePagination, useTablePagination } from './TablePagination';
import { splitVatInclusive } from '../../shared/money';
import { Modal } from '../ui/Modal';

const NO_CATEGORIES: Category[] = [];

interface InventoryViewProps extends CategoryHandlers {
  lang: Language;
  /** Add/edit and restock buttons follow this user's permissions. */
  currentUser: AuthUser;
  products: Product[];
  /** Product categories, in POS tab order (R1.11c). */
  categories?: Category[];
  movements: StockMovement[];
  pageSize?: number;
  /** False for users without cost permission: cost column and stock value are hidden (D11). */
  canViewCost: boolean;
  onCreateProduct: (payload: Record<string, unknown>) => Promise<boolean>;
  onUpdateProduct: (id: number, payload: Record<string, unknown>) => Promise<boolean>;
  onStockMovement: (payload: {
    product_id: number;
    type: 'purchase' | 'adjustment' | 'return';
    qty: number;
    notes: string;
  }) => Promise<boolean>;
  /** CSV import (R2.4a): preview, then import; the buttons show only when both are given. */
  onPreviewImport?: (csv: string) => Promise<ImportReport | null>;
  onImportProducts?: (csv: string) => Promise<ImportReport | null>;
}

export function InventoryView({
  lang,
  currentUser,
  products,
  categories = NO_CATEGORIES,
  movements,
  pageSize = 10,
  canViewCost,
  onCreateProduct,
  onUpdateProduct,
  onStockMovement,
  onPreviewImport,
  onImportProducts,
  ...categoryHandlers
}: InventoryViewProps) {
  const t = translations[lang];
  const isAr = lang === 'ar';
  // Same keys as POST/PUT /api/products and POST /api/inventory/movement.
  const canManageProducts = hasPermission(currentUser, 'inventory.manage');
  const canAdjustStock = hasPermission(currentUser, 'inventory.adjust');
  const showRowActions = canManageProducts || canAdjustStock;

  const [tab, setTab] = useState<'catalog' | 'movements' | 'categories'>('catalog');
  const [quickCategory, setQuickCategory] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');

  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [showProductForm, setShowProductForm] = useState(false);
  const [movementTarget, setMovementTarget] = useState<Product | null>(null);
  const [moveType, setMoveType] = useState<'purchase' | 'adjustment' | 'return'>('purchase');
  const [moveQty, setMoveQty] = useState<string>('10');
  const [moveNotes, setMoveNotes] = useState<string>('');
  const [savingProduct, setSavingProduct] = useState(false);
  const [savingMovement, setSavingMovement] = useState(false);

  const [formState, setFormState] = useState({
    sku: '',
    name_ar: '',
    name_en: '',
    category_id: '',
    unit_ar: 'حبة',
    unit_en: 'Pcs',
    cost_price: '10',
    sell_price: '15.00',
    tax_rate: '15',
    stock_qty: '25',
    min_stock_alert: '10',
    expiry_date: '',
  });

  const stats = useMemo(() => {
    const totalSkus = products.length;
    const stockCostValue = products.reduce(
      (sum, p) => sum + (p.cost_price ?? 0) * p.stock_qty,
      0
    );
    const lowCount = products.filter(
      (p) => p.stock_qty > 0 && p.stock_qty <= p.min_stock_alert
    ).length;
    const outCount = products.filter((p) => p.stock_qty <= 0).length;
    return { totalSkus, stockCostValue, lowCount, outCount };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (stockFilter === 'low' && !(p.stock_qty > 0 && p.stock_qty <= p.min_stock_alert)) {
        return false;
      }
      if (stockFilter === 'out' && p.stock_qty > 0) {
        return false;
      }
      if (!q) return true;
      return (
        p.name_ar.toLowerCase().includes(q) ||
        p.name_en.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
      );
    });
  }, [products, search, stockFilter]);

  const catalogPagination = useTablePagination(
    filteredProducts,
    pageSize,
    `${search}|${stockFilter}`
  );
  const movementsPagination = useTablePagination(movements, pageSize);

  const openNewProductModal = () => {
    setEditingProduct(null);
    setFormState({
      sku: `6281007${String(Math.floor(100000 + Math.random() * 899999))}`,
      name_ar: '',
      name_en: '',
      category_id: String(categories[0]?.id ?? ''),
      unit_ar: 'عبوة',
      unit_en: 'Pack',
      cost_price: '10.00',
      sell_price: '15.00',
      tax_rate: '15',
      stock_qty: '25',
      min_stock_alert: '10',
      expiry_date: '',
    });
    setShowProductForm(true);
  };

  const openEditProductModal = (p: Product) => {
    setEditingProduct(p);
    setFormState({
      sku: p.sku,
      name_ar: p.name_ar,
      name_en: p.name_en,
      category_id: String(p.category_id ?? ''),
      unit_ar: p.unit_ar,
      unit_en: p.unit_en,
      cost_price: String(p.cost_price ?? ''),
      sell_price: String(p.sell_price),
      tax_rate: String(p.tax_rate),
      stock_qty: String(p.stock_qty),
      min_stock_alert: String(p.min_stock_alert),
      expiry_date: p.expiry_date ?? '',
    });
    setShowProductForm(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      ...formState,
      // Chosen from the list (R1.11c); empty keeps the current category.
      category_id: Number(formState.category_id) || undefined,
      cost_price: Number(formState.cost_price),
      sell_price: Number(formState.sell_price),
      tax_rate: Number(formState.tax_rate),
      tax_category: Number(formState.tax_rate) === 0 ? 'Z' : 'S',
      stock_qty: Number(formState.stock_qty),
      min_stock_alert: Number(formState.min_stock_alert),
      expiry_date: formState.expiry_date || null,
    };

    if (savingProduct) return;
    setSavingProduct(true);
    try {
      const ok = editingProduct
        ? await onUpdateProduct(editingProduct.id, payload)
        : await onCreateProduct(payload);
      // Keep the form open on failure so nothing has to be re-entered.
      if (ok) setShowProductForm(false);
    } finally {
      setSavingProduct(false);
    }
  };

  /** Adds a category from inside the product form and selects it. */
  const handleQuickAddCategory = async () => {
    const name = quickCategory.trim();
    if (!name || addingCategory || !categoryHandlers.onCreateCategory) return;
    setAddingCategory(true);
    try {
      const id = await categoryHandlers.onCreateCategory({ name_ar: name, name_en: '' });
      if (id) {
        setFormState((prev) => ({ ...prev, category_id: String(id) }));
        setQuickCategory('');
      }
    } finally {
      setAddingCategory(false);
    }
  };

  const handleMovementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movementTarget || savingMovement) return;
    const qty = Number(moveQty);
    if (!qty) return;
    setSavingMovement(true);
    try {
      const ok = await onStockMovement({
        product_id: movementTarget.id,
        type: moveType,
        qty,
        notes: moveNotes,
      });
      if (!ok) return;
      setMovementTarget(null);
      setMoveNotes('');
    } finally {
      setSavingMovement(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">{t.invTitle}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{t.invSubtitle}</p>
        </div>
        {canManageProducts && (
          <div className="flex flex-wrap items-center gap-2 self-start">
            {onPreviewImport && onImportProducts && (
              <>
                <button
                  type="button"
                  onClick={downloadImportTemplate}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  {isAr ? 'تحميل نموذج CSV' : 'CSV Template'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowImport(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
                >
                  <Upload className="w-4 h-4" />
                  {isAr ? 'استيراد من CSV' : 'Import CSV'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={openNewProductModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <PackagePlus className="w-4 h-4" />
              {t.addProduct}
            </button>
          </div>
        )}
      </div>

      {showImport && onPreviewImport && onImportProducts && (
        <ProductImport
          lang={lang}
          onPreview={onPreviewImport}
          onImport={onImportProducts}
          onClose={() => setShowImport(false)}
        />
      )}

      {/* Clean Single-Elevation KPI Strip */}
      <div
        className={`grid grid-cols-2 ${
          canViewCost ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
        } bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y lg:divide-y-0 lg:divide-x lg:rtl:divide-x-reverse divide-slate-200 dark:divide-slate-800`}
      >
        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.totalSkus}</div>
          <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1 tabular-nums">
            {stats.totalSkus}
          </div>
        </div>
        {canViewCost && (
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">{t.inventoryValue}</div>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1 tabular-nums">
              {formatMoney(stats.stockCostValue, lang)}
            </div>
          </div>
        )}
        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.lowStockCount}</div>
          <div className="text-2xl font-bold font-mono text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {stats.lowCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.outOfStockCount}</div>
          <div className="text-2xl font-bold font-mono text-red-600 dark:text-red-400 mt-1 tabular-nums">
            {stats.outCount}
          </div>
        </div>
      </div>

      {/* Tabs & Filters Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('catalog')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'catalog'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.catalogTab}
          </button>
          <button
            type="button"
            onClick={() => setTab('movements')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'movements'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.movementsTab}
          </button>
          <button
            type="button"
            onClick={() => setTab('categories')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'categories'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {isAr ? 'التصنيفات' : 'Categories'}
          </button>
        </div>

        {tab === 'catalog' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.searchProducts}
                className="ps-9 pe-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-60"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
              {(['all', 'low', 'out'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStockFilter(key)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    stockFilter === key
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {key === 'all' ? t.filterAll : key === 'low' ? t.filterLow : t.filterOut}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Main Table */}
      {tab === 'categories' ? (
        <CategoriesPanel
          lang={lang}
          categories={categories}
          canManage={canManageProducts}
          {...categoryHandlers}
        />
      ) : tab === 'catalog' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 text-start font-medium">{t.skuCol}</th>
                <th className="py-3 px-4 text-start font-medium">{t.productCol}</th>
                <th className="py-3 px-4 text-start font-medium">{t.categoryCol}</th>
                {canViewCost && <th className="py-3 px-4 text-end font-medium">{t.costCol}</th>}
                <th className="py-3 px-4 text-end font-medium">{t.priceCol}</th>
                <th className="py-3 px-4 text-end font-medium">{t.stockCol}</th>
                <th className="py-3 px-4 text-start font-medium">{t.statusCol}</th>
                {showRowActions && (
                  <th className="py-3 px-4 text-end font-medium">{t.actionsCol}</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {catalogPagination.pagedItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={(canViewCost ? 7 : 6) + (showRowActions ? 1 : 0)}
                    className="py-10 text-center text-slate-400"
                  >
                    {isAr ? 'لا توجد أصناف مطابقة للبحث' : 'No matching products found'}
                  </td>
                </tr>
              ) : (
                catalogPagination.pagedItems.map((p) => {
                const priceIncl = p.sell_price; // includes VAT (D5)
                const isOut = p.stock_qty <= 0;
                const isLow = p.stock_qty > 0 && p.stock_qty <= p.min_stock_alert;

                return (
                  <tr
                    key={p.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                      {p.sku}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {isAr ? p.name_ar : p.name_en}
                      </div>
                      {p.expiry_date && (
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                          {isAr ? 'انتهاء:' : 'Exp:'} {p.expiry_date}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                      {isAr ? p.category_ar : p.category_en}
                    </td>
                    {canViewCost && (
                      <td className="py-3 px-4 text-end font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {(p.cost_price ?? 0).toFixed(2)}
                      </td>
                    )}
                    <td className="py-3 px-4 text-end font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                      {priceIncl.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-end font-mono font-bold tabular-nums">
                      {p.stock_qty}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-medium ${
                          isOut
                            ? 'text-red-600 dark:text-red-400'
                            : isLow
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {isOut ? t.outOfStock : isLow ? t.lowStock : t.available}
                      </span>
                    </td>
                    {showRowActions && (
                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex items-center gap-2">
                          {canAdjustStock && (
                            <button
                              type="button"
                              onClick={() => {
                                setMovementTarget(p);
                                setMoveType('purchase');
                                setMoveQty('10');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap"
                            >
                              <ArrowDownUp className="w-3 h-3" />
                              {t.restockAction}
                            </button>
                          )}
                          {canManageProducts && (
                            <button
                              type="button"
                              onClick={() => openEditProductModal(p)}
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                              title={t.editAction}
                              aria-label={t.editAction}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
          <TablePagination
            lang={lang}
            currentPage={catalogPagination.currentPage}
            totalPages={catalogPagination.totalPages}
            totalItems={catalogPagination.totalItems}
            startItem={catalogPagination.startItem}
            endItem={catalogPagination.endItem}
            onPageChange={catalogPagination.setPage}
          />
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 text-start font-medium">{isAr ? 'التاريخ' : 'Date'}</th>
                <th className="py-3 px-4 text-start font-medium">{t.productCol}</th>
                <th className="py-3 px-4 text-start font-medium">{isAr ? 'نوع الحركة' : 'Type'}</th>
                <th className="py-3 px-4 text-end font-medium">{isAr ? 'التغير' : 'Delta'}</th>
                <th className="py-3 px-4 text-end font-medium">{isAr ? 'الرصيد بعد' : 'Balance'}</th>
                <th className="py-3 px-4 text-start font-medium">{isAr ? 'المرجع' : 'Reference'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {movementsPagination.pagedItems.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                    {formatDateTime(m.created_at, lang)}
                  </td>
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                    {isAr ? m.product_name_ar : m.product_name_en}
                    <span className="text-slate-400 font-mono ms-2">{m.sku}</span>
                  </td>
                  <td className="py-3 px-4">
                    {m.type === 'sale'
                      ? isAr ? 'مبيعات POS' : 'POS Sale'
                      : m.type === 'purchase'
                      ? isAr ? 'توريد مشتريات' : 'Purchase'
                      : m.type === 'return'
                      ? isAr ? 'مرتجع' : 'Return'
                      : isAr ? 'تسوية جرد' : 'Adjustment'}
                  </td>
                  <td
                    className={`py-3 px-4 text-end font-mono font-bold tabular-nums ${
                      m.qty_delta > 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {m.qty_delta > 0 ? `+${m.qty_delta}` : m.qty_delta}
                  </td>
                  <td className="py-3 px-4 text-end font-mono tabular-nums">
                    {m.balance_after}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-500">
                    {m.reference_no}
                    {m.notes ? ` · ${m.notes}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TablePagination
            lang={lang}
            currentPage={movementsPagination.currentPage}
            totalPages={movementsPagination.totalPages}
            totalItems={movementsPagination.totalItems}
            startItem={movementsPagination.startItem}
            endItem={movementsPagination.endItem}
            onPageChange={movementsPagination.setPage}
          />
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {showProductForm && (
        <Modal onClose={() => setShowProductForm(false)} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveProduct}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold">
                {editingProduct
                  ? isAr ? 'تعديل بيانات الصنف' : 'Edit Product'
                  : isAr ? 'إضافة صنف جديد للمخزون' : 'Add New Product'}
              </h3>
              <button type="button" onClick={() => setShowProductForm(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">SKU / Barcode</label>
                <input
                  required
                  type="text"
                  maxLength={64}
                  value={formState.sku}
                  onChange={(e) => setFormState({ ...formState, sku: e.target.value })}
                  className="w-full font-mono px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="product-category" className="block text-slate-500 mb-1">
                  {isAr ? 'التصنيف' : 'Category'}
                </label>
                {/* A list instead of free text (R1.11c): no misspelled duplicates. */}
                <select
                  id="product-category"
                  required
                  value={formState.category_id}
                  onChange={(e) => setFormState({ ...formState, category_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="">{isAr ? '— اختر التصنيف —' : '— Choose a category —'}</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {isAr ? c.name_ar : c.name_en}
                    </option>
                  ))}
                </select>
                {categoryHandlers.onCreateCategory && (
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <input
                      type="text"
                      maxLength={60}
                      value={quickCategory}
                      onChange={(e) => setQuickCategory(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleQuickAddCategory();
                        }
                      }}
                      placeholder={isAr ? 'أو أضف تصنيفاً جديداً…' : 'or add a new category…'}
                      aria-label={isAr ? 'اسم تصنيف جديد' : 'New category name'}
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      disabled={addingCategory || !quickCategory.trim()}
                      onClick={() => void handleQuickAddCategory()}
                      className="px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 font-semibold disabled:opacity-40 whitespace-nowrap"
                    >
                      {isAr ? 'إضافة' : 'Add'}
                    </button>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-slate-500 mb-1">
                  {isAr ? 'الاسم بالعربية' : 'Arabic Name'}
                </label>
                <input
                  required
                  type="text"
                  maxLength={120}
                  value={formState.name_ar}
                  onChange={(e) => setFormState({ ...formState, name_ar: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">
                  {isAr ? 'الاسم بالإنجليزية' : 'English Name'}
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={formState.name_en}
                  onChange={(e) => setFormState({ ...formState, name_en: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">
                  {isAr ? 'سعر التكلفة' : 'Cost Price'}
                </label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0"
                  value={formState.cost_price}
                  onChange={(e) => setFormState({ ...formState, cost_price: e.target.value })}
                  className="w-full font-mono px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="product-sell-price" className="block text-slate-500 mb-1">
                  {t.sellPriceInclVat}
                </label>
                <input
                  id="product-sell-price"
                  required
                  type="number"
                  step="0.01"
                  min="0.01"
                  aria-describedby="product-sell-price-split"
                  value={formState.sell_price}
                  onChange={(e) => setFormState({ ...formState, sell_price: e.target.value })}
                  className="w-full font-mono px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                />
                {/* What the customer pays includes VAT (D5): show what is inside it. */}
                <p id="product-sell-price-split" className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {(() => {
                    const split = splitVatInclusive(Math.max(0, Number(formState.sell_price) || 0), Number(formState.tax_rate) || 0);
                    return t.sellPriceSplit(formatMoney(split.net, lang), formatMoney(split.vat, lang));
                  })()}
                </p>
              </div>
              {!editingProduct && (
                <div>
                  <label className="block text-slate-500 mb-1">
                    {isAr ? 'الرصيد الافتتاحي' : 'Initial Stock'}
                  </label>
                  <input
                    required
                    type="number"
                    min="0"
                    step="1"
                    value={formState.stock_qty}
                    onChange={(e) => setFormState({ ...formState, stock_qty: e.target.value })}
                    className="w-full font-mono px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              )}
              <div>
                <label className="block text-slate-500 mb-1">
                  {isAr ? 'حد التنبيه الأدنى' : 'Low Stock Alert'}
                </label>
                <input
                  required
                  type="number"
                  min="0"
                  step="1"
                  value={formState.min_stock_alert}
                  onChange={(e) =>
                    setFormState({ ...formState, min_stock_alert: e.target.value })
                  }
                  className="w-full font-mono px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">
                  {isAr ? 'نسبة الضريبة %' : 'VAT Rate %'}
                </label>
                <select
                  value={formState.tax_rate}
                  onChange={(e) => setFormState({ ...formState, tax_rate: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="15">15% (S)</option>
                  <option value="0">0% (Z)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">
                  {isAr ? 'تاريخ الانتهاء (اختياري)' : 'Expiry Date (Optional)'}
                </label>
                <input
                  type="date"
                  value={formState.expiry_date}
                  onChange={(e) => setFormState({ ...formState, expiry_date: e.target.value })}
                  className="w-full font-mono px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowProductForm(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={savingProduct}
                className="px-5 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg disabled:opacity-50"
              >
                {savingProduct
                  ? isAr
                    ? 'جاري الحفظ...'
                    : 'Saving...'
                  : isAr
                  ? 'حفظ الصنف'
                  : 'Save Product'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Restock / Adjust Modal */}
      {movementTarget && (
        <Modal onClose={() => setMovementTarget(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleMovementSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-bold">
                {isAr ? 'تحديث مخزون:' : 'Adjust Stock:'}{' '}
                {isAr ? movementTarget.name_ar : movementTarget.name_en}
              </h3>
              <button type="button" onClick={() => setMovementTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between text-slate-500">
                <span>{isAr ? 'الرصيد الحالي:' : 'Current Balance:'}</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {movementTarget.stock_qty}
                </span>
              </div>

              <div>
                <label className="block text-slate-500 mb-1">
                  {isAr ? 'نوع العملية' : 'Operation Type'}
                </label>
                <select
                  value={moveType}
                  onChange={(e) =>
                    setMoveType(e.target.value as 'purchase' | 'adjustment' | 'return')
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="purchase">{isAr ? 'توريد / فاتورة شراء (+)' : 'Purchase Restock (+)'}</option>
                  <option value="return">{isAr ? 'إعادة صنف سليم للمخزون (+)' : 'Sealed item back to stock (+)'}</option>
                  <option value="adjustment">{isAr ? 'تسوية جرد (+/-)' : 'Stock Adjustment (+/-)'}</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-500 mb-1">
                  {isAr ? 'الكمية' : 'Quantity'}
                </label>
                <input
                  required
                  type="number"
                  step="1"
                  value={moveQty}
                  onChange={(e) => setMoveQty(e.target.value)}
                  className="w-full font-mono px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-slate-500 mb-1">
                  {isAr ? 'ملاحظات' : 'Notes'}
                </label>
                <input
                  type="text"
                  value={moveNotes}
                  onChange={(e) => setMoveNotes(e.target.value)}
                  placeholder={isAr ? 'رقم فاتورة المورد أو سبب الجرد...' : 'Supplier invoice # or reason...'}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setMovementTarget(null)}
                className="px-4 py-2 text-xs text-slate-600 dark:text-slate-300"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={savingMovement}
                className="px-4 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg disabled:opacity-50"
              >
                {isAr ? 'تأكيد الحركة' : 'Apply Movement'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
