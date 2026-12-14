import { useState } from 'react';
import { ArrowDownUp, FileSpreadsheet, LayoutList, PackagePlus, Ruler, Tags, Upload } from 'lucide-react';
import type { AuthUser, Category, Language, Product, StockMovement, Unit } from '../../../shared/types';
import type { ImportReport } from '../../../shared/schemas/product-import';
import { holdsStock } from '../../../shared/constants';
import { hasPermission } from '../../../shared/permissions';
import { formatMoney } from '../../i18n';
import { LanguageContext } from '../../i18n-context';
import { KpiCard, KpiStrip, PRIMARY_BUTTON, SECONDARY_BUTTON, Tabs } from '../../ui';
import { CategoriesPanel, type CategoryHandlers } from './CategoriesPanel';
import { inventoryMessages } from './messages';
import { MovementsTab } from './MovementsTab';
import { ProductFormModal } from './ProductFormModal';
import { ProductImport, downloadImportTemplate } from './ProductImport';
import { ProductsTab } from './ProductsTab';
import { StockMovementModal } from './StockMovementModal';
import { WasteModal } from './WasteModal';
import type { ProductImageChange, ProductPayload, StockMovementPayload, WastePayload } from './types';
import { UnitsPanel, type UnitHandlers } from './UnitsPanel';

const NO_CATEGORIES: Category[] = [];
const NO_UNITS: Unit[] = [];

export interface InventoryViewProps extends CategoryHandlers, UnitHandlers {
  lang: Language;
  /** Add/edit and restock buttons follow this user's permissions. */
  currentUser: AuthUser;
  products: Product[];
  /** Product categories, in POS tab order (R1.11c). */
  categories?: Category[];
  /** Units of measure (owner, 2026-12-13); none loaded, the product form keeps the unit's text. */
  units?: Unit[];
  movements: StockMovement[];
  pageSize?: number;
  /** False for users without cost permission: cost column and stock value are hidden (D11). */
  canViewCost: boolean;
  /** `image` (owner, 2026-12-12): the picture chosen in the form, sent once the product is saved; null removes it. */
  onCreateProduct: (payload: ProductPayload, image?: ProductImageChange) => Promise<boolean>;
  onUpdateProduct: (id: number, payload: ProductPayload, image?: ProductImageChange) => Promise<boolean>;
  onStockMovement: (payload: StockMovementPayload) => Promise<boolean>;
  /** Stock thrown away with its reason (owner, 2026-12-14); the button shows only when given. */
  onRecordWaste?: (payload: WastePayload) => Promise<boolean>;
  /** Disable / enable and delete (owner, 2026-12-12); each button shows only when its handler is given. */
  onSetProductActive?: (id: number, active: boolean) => Promise<boolean>;
  onDeleteProduct?: (id: number) => Promise<boolean>;
  /** The disabled products, for the "disabled" filter. */
  onLoadInactiveProducts?: () => Promise<Product[] | null>;
  /** CSV import (R2.4a): preview, then import; the buttons show only when both are given. */
  onPreviewImport?: (csv: string) => Promise<ImportReport | null>;
  onImportProducts?: (csv: string) => Promise<ImportReport | null>;
}

type Section = 'catalog' | 'movements' | 'categories' | 'units';

/**
 * Inventory (R4.6b, split from src/components): the products, the stock
 * ledger and the categories. The screen gives its parts the language it is
 * shown in; their words are inventoryMessages (useInventoryWords()).
 */
export function InventoryView({
  lang,
  currentUser,
  products,
  categories = NO_CATEGORIES,
  units = NO_UNITS,
  movements,
  pageSize = 10,
  canViewCost,
  onCreateProduct,
  onUpdateProduct,
  onStockMovement,
  onRecordWaste,
  onSetProductActive,
  onDeleteProduct,
  onLoadInactiveProducts,
  onPreviewImport,
  onImportProducts,
  onCreateUnit,
  onUpdateUnit,
  ...categoryHandlers
}: InventoryViewProps) {
  const t = inventoryMessages[lang];
  // Same keys as POST/PUT /api/products and POST /api/inventory/movement.
  const canManage = hasPermission(currentUser, 'inventory.manage');
  const canAdjust = hasPermission(currentUser, 'inventory.adjust');

  const [section, setSection] = useState<Section>('catalog');
  const [importOpen, setImportOpen] = useState(false);
  /** The product form: null closed, { product: null } a new product. */
  const [productForm, setProductForm] = useState<{ product: Product | null } | null>(null);
  const [movementTarget, setMovementTarget] = useState<Product | null>(null);
  const [wasteTarget, setWasteTarget] = useState<Product | null>(null);

  // Only what holds stock counts here: a dish has none (owner, 2026-12-01).
  const stocked = products.filter(holdsStock);
  const stockValue = stocked.reduce((sum, p) => sum + (p.cost_price ?? 0) * p.stock_qty, 0);
  const lowCount = stocked.filter((p) => p.stock_qty > 0 && p.stock_qty <= p.min_stock_alert).length;
  const outCount = stocked.filter((p) => p.stock_qty <= 0).length;
  const canImport = canManage && onPreviewImport && onImportProducts;

  return (
    <LanguageContext.Provider value={lang}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{t.title}</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{t.subtitle}</p>
          </div>
          {canManage && (
            <div className="flex flex-wrap items-center gap-2 self-start">
              {canImport && (
                <>
                  <button type="button" onClick={downloadImportTemplate} className={`${SECONDARY_BUTTON} whitespace-nowrap`}>
                    <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                    {t.csvTemplate}
                  </button>
                  <button type="button" onClick={() => setImportOpen(true)} className={`${SECONDARY_BUTTON} whitespace-nowrap`}>
                    <Upload className="w-4 h-4" aria-hidden="true" />
                    {t.importCsv}
                  </button>
                </>
              )}
              <button type="button" onClick={() => setProductForm({ product: null })} className={`${PRIMARY_BUTTON} whitespace-nowrap`}>
                <PackagePlus className="w-4 h-4" aria-hidden="true" />
                {t.addProduct}
              </button>
            </div>
          )}
        </div>

        <KpiStrip columns={canViewCost ? 4 : 3}>
          <KpiCard label={t.totalSkus} value={String(products.length)} />
          {canViewCost && <KpiCard label={t.inventoryValue} value={formatMoney(stockValue, lang)} />}
          <KpiCard label={t.lowStockCount} value={String(lowCount)} tone="warn" />
          <KpiCard label={t.outOfStockCount} value={String(outCount)} tone="bad" />
        </KpiStrip>

        <Tabs<Section>
          label={t.sections}
          value={section}
          onChange={setSection}
          items={[
            { value: 'catalog', label: t.catalogTab, icon: <LayoutList className="w-3.5 h-3.5" aria-hidden="true" /> },
            { value: 'movements', label: t.movementsTab, icon: <ArrowDownUp className="w-3.5 h-3.5" aria-hidden="true" /> },
            { value: 'categories', label: t.categoriesTab, icon: <Tags className="w-3.5 h-3.5" aria-hidden="true" /> },
            ...(units.length > 0 ? [{ value: 'units' as const, label: t.unitsTab, icon: <Ruler className="w-3.5 h-3.5" aria-hidden="true" /> }] : []),
          ]}
        />

        {section === 'catalog' ? (
          <ProductsTab
            products={products}
            pageSize={pageSize}
            canViewCost={canViewCost}
            canEdit={canManage}
            canAdjust={canAdjust}
            onEdit={(product) => setProductForm({ product })}
            onAdjust={setMovementTarget}
            onWaste={onRecordWaste && setWasteTarget}
            onSetActive={onSetProductActive && ((product, active) => onSetProductActive(product.id, active))}
            onDelete={onDeleteProduct && ((product) => onDeleteProduct(product.id))}
            onLoadInactive={onLoadInactiveProducts}
          />
        ) : section === 'movements' ? (
          <MovementsTab movements={movements} pageSize={pageSize} />
        ) : section === 'units' ? (
          <UnitsPanel lang={lang} units={units} canManage={canManage} onCreateUnit={onCreateUnit} onUpdateUnit={onUpdateUnit} />
        ) : (
          <CategoriesPanel lang={lang} categories={categories} canManage={canManage} {...categoryHandlers} />
        )}

        {importOpen && onPreviewImport && onImportProducts && (
          <ProductImport lang={lang} onPreview={onPreviewImport} onImport={onImportProducts} onClose={() => setImportOpen(false)} />
        )}
        {productForm && (
          <ProductFormModal
            key={productForm.product?.id ?? 'new'}
            product={productForm.product}
            categories={categories}
            units={units}
            onCreateCategory={categoryHandlers.onCreateCategory}
            onCreate={onCreateProduct}
            onUpdate={onUpdateProduct}
            onClose={() => setProductForm(null)}
          />
        )}
        {movementTarget && (
          <StockMovementModal
            key={movementTarget.id}
            product={movementTarget}
            unit={units.find((u) => u.id === movementTarget.base_unit_id)}
            onSubmit={onStockMovement}
            onClose={() => setMovementTarget(null)}
          />
        )}
        {wasteTarget && onRecordWaste && (
          <WasteModal
            key={wasteTarget.id}
            products={[wasteTarget]}
            units={units}
            canViewCost={canViewCost}
            onSubmit={onRecordWaste}
            onClose={() => setWasteTarget(null)}
          />
        )}
      </div>
    </LanguageContext.Provider>
  );
}
