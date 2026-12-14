import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { Category, Product, ProductKind, Unit } from '../../../shared/types';
import { isPurchasable } from '../../../shared/constants';
import { splitVatInclusive } from '../../../shared/money';
import { formatMoney } from '../../i18n';
import { useLang } from '../../i18n-context';
import { formatReason } from '../../../shared/validation';
import { reasonText } from '../../api-errors';
import { englishName, FIELD_CLASS, fieldsOf, formatErrors, FormField, MODAL_PANEL, Modal, numberKeys, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../ui';
import { productImageUrl } from '../../images';
import { qtyStep, takesDecimals, unitName } from '../../units';
import { useInventoryWords } from './messages';
import { ProductImagePicker } from './ProductImagePicker';
import { payloadOfRows, PurchaseUnitsEditor, rowsOf, type PurchaseUnitRow } from './PurchaseUnitsEditor';
import type { ProductImageChange, ProductPayload } from './types';

type Form = {
  sku: string;
  name_ar: string;
  name_en: string;
  category_id: string;
  /** The base unit's id (owner, 2026-12-13); the unit texts are sent only when no units are loaded. */
  base_unit_id: string;
  unit_ar: string;
  unit_en: string;
  cost_price: string;
  sell_price: string;
  tax_rate: string;
  stock_qty: string;
  min_stock_alert: string;
  expiry_date: string;
  kind: ProductKind;
};

/** The form's starting values: the product's, or a new product's suggestions (as before R4.6b). */
function initialForm(product: Product | null, categories: Category[], units: readonly Unit[]): Form {
  if (product) {
    return {
      sku: product.sku,
      name_ar: product.name_ar,
      // Not the Arabic name the server copied when none was given.
      name_en: englishName(product.name_en, product.name_ar),
      category_id: String(product.category_id ?? ''),
      base_unit_id: String(product.base_unit_id ?? ''),
      unit_ar: product.unit_ar,
      unit_en: product.unit_en,
      cost_price: String(product.cost_price ?? ''),
      sell_price: String(product.sell_price),
      tax_rate: String(product.tax_rate),
      stock_qty: String(product.stock_qty),
      min_stock_alert: String(product.min_stock_alert),
      expiry_date: product.expiry_date ?? '',
      kind: product.kind,
    };
  }
  return {
    // A suggested barcode; the cashier usually scans the real one over it.
    sku: `6281007${String(Math.floor(100000 + Math.random() * 899999))}`,
    name_ar: '',
    name_en: '',
    category_id: String(categories[0]?.id ?? ''),
    // A new product is counted in pieces unless another unit is chosen.
    base_unit_id: String(units.find((u) => u.code === 'piece')?.id ?? ''),
    unit_ar: 'عبوة',
    unit_en: 'Pack',
    // Prices and quantities start empty, to be typed for this product: the
    // template's sample numbers (10, 15, 25, 10) were saved unnoticed (owner,
    // 2026-12-14). VAT starts at the usual 15%.
    cost_price: '',
    sell_price: '',
    tax_rate: '15',
    stock_qty: '',
    min_stock_alert: '',
    expiry_date: '',
    // Stocked, as every new product was before kinds (owner, 2026-12-01).
    kind: 'stocked',
  };
}

/**
 * What the form sends. A dish holds no stock, so it has no opening stock and
 * nothing to warn about; a raw material is never sold, so it has no price; a
 * dish and a prepared product are never bought, so they have no purchase units.
 */
function payloadOf(form: Form, rows: readonly PurchaseUnitRow[], units: readonly Unit[]): ProductPayload {
  const dish = form.kind === 'dish';
  const { base_unit_id: baseText, unit_ar, unit_en, ...rest } = form;
  const baseId = Number(baseText);
  const base = units.find((u) => u.id === baseId);
  // With the units loaded: the unit chosen and the purchase units (a dish or a prepared product is never bought); else the unit's text, as before.
  const unit = base ? { base_unit_id: baseId, purchase_units: isPurchasable(form) ? payloadOfRows(rows, units, base) : [] } : { unit_ar, unit_en };
  return {
    ...rest,
    ...unit,
    category_id: Number(form.category_id) || undefined,
    cost_price: Number(form.cost_price),
    sell_price: form.kind === 'raw' ? 0 : Number(form.sell_price),
    tax_rate: Number(form.tax_rate),
    tax_category: Number(form.tax_rate) === 0 ? 'Z' : 'S',
    stock_qty: dish ? 0 : Number(form.stock_qty),
    min_stock_alert: dish ? 0 : Number(form.min_stock_alert),
    expiry_date: form.expiry_date || null,
  };
}

const KINDS: readonly ProductKind[] = ['stocked', 'prepared', 'dish', 'raw'];

const NO_UNITS: Unit[] = [];

const kindChoiceClass = (on: boolean) =>
  `min-h-11 px-2 text-sm font-semibold rounded-xl border transition-colors ${
    on
      ? 'bg-emerald-700 text-white border-emerald-700'
      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200'
  }`;

interface ProductFormModalProps {
  /** null: a new product. */
  product: Product | null;
  categories: Category[];
  /** The units (owner, 2026-12-13): the base unit is chosen from them, and the purchase units. */
  units?: Unit[];
  /** Adds a category from the form (Inventory > Categories rights); left out, the form only lists them. */
  onCreateCategory?: (payload: { name_ar: string; name_en: string }) => Promise<number>;
  /** `image`: the picture chosen here, sent once the product is saved (owner, 2026-12-12). */
  onCreate: (payload: ProductPayload, image?: ProductImageChange) => Promise<boolean>;
  onUpdate: (id: number, payload: ProductPayload, image?: ProductImageChange) => Promise<boolean>;
  onClose: () => void;
}

/** Adds or edits a product; stays open with what was typed when the save fails. */
export function ProductFormModal({ product, categories, units = NO_UNITS, onCreateCategory, onCreate, onUpdate, onClose }: ProductFormModalProps) {
  const t = useInventoryWords();
  const lang = useLang();
  const isAr = lang === 'ar';
  const [form, setForm] = useState(() => initialForm(product, categories, units));
  const [purchaseRows, setPurchaseRows] = useState<PurchaseUnitRow[]>(() => rowsOf(product?.purchase_units));
  const base = units.find((u) => String(u.id) === form.base_unit_id);
  // Weights and volumes take 3 decimals, pieces and packages whole numbers (as the server checks).
  const decimals = takesDecimals(base);
  const [saving, setSaving] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  // The owner's input rules (2026-12-06): the SKU without spaces or Arabic, Arabic
  // letters in the Arabic name, none in the English one; the stored values are not judged again.
  const [tried, setTried] = useState(false);
  const { errors, ok } = formatErrors(fieldsOf(form, { sku: 'sku', name_ar: 'arabic', name_en: 'english' }, product), lang, tried);
  const [categoryError, setCategoryError] = useState<string | undefined>(undefined);
  // The picture: undefined until one is chosen or removed here.
  const [imageChange, setImageChange] = useState<ProductImageChange | undefined>(undefined);
  const set = (key: Exclude<keyof Form, 'kind'>, value: string) => setForm((prev) => ({ ...prev, [key]: value }));
  const kindLabel: Record<ProductKind, string> = { stocked: t.kindStocked, prepared: t.kindPrepared, dish: t.kindDish, raw: t.kindRaw };
  const kindHint: Record<ProductKind, string> = { stocked: t.kindStockedHint, prepared: t.kindPreparedHint, dish: t.kindDishHint, raw: t.kindRawHint };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!ok || numbersMissing || saving) return;
    setSaving(true);
    try {
      const payload = payloadOf(form, purchaseRows, units);
      // The picture's argument only when it changed: the saves stay as they were otherwise.
      const ok = product
        ? imageChange === undefined
          ? await onUpdate(product.id, payload)
          : await onUpdate(product.id, payload, imageChange)
        : typeof imageChange === 'string'
          ? await onCreate(payload, imageChange)
          : await onCreate(payload);
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  /** Adds a category from inside the form and selects it. */
  const addCategory = async () => {
    const name = newCategory.trim();
    if (!name || addingCategory || !onCreateCategory) return;
    // A category's Arabic name has Arabic letters (owner, 2026-12-06).
    const reason = formatReason('arabic', name);
    setCategoryError(reason ? reasonText(reason, lang) : undefined);
    if (reason) return;
    setAddingCategory(true);
    try {
      const id = await onCreateCategory({ name_ar: name, name_en: '' });
      if (id) {
        set('category_id', String(id));
        setNewCategory('');
      }
    } finally {
      setAddingCategory(false);
    }
  };

  // The numbers the form shows must be typed: an empty one is never saved as 0.
  const emptyNumber = (key: 'cost_price' | 'sell_price' | 'stock_qty' | 'min_stock_alert', shown: boolean) => shown && form[key].trim() === '';
  const missing = {
    cost_price: emptyNumber('cost_price', true),
    sell_price: emptyNumber('sell_price', form.kind !== 'raw'),
    stock_qty: emptyNumber('stock_qty', !product && form.kind !== 'dish'),
    min_stock_alert: emptyNumber('min_stock_alert', form.kind !== 'dish'),
  };
  const numbersMissing = Object.values(missing).some(Boolean);
  const missingError = (key: keyof typeof missing) => (tried && missing[key] ? t.numberRequired : undefined);

  // What the customer pays includes VAT (D5): show what is inside it.
  const split = splitVatInclusive(Math.max(0, Number(form.sell_price) || 0), Number(form.tax_rate) || 0);

  return (
    <Modal onClose={onClose}>
      <form onSubmit={handleSubmit} className={`${MODAL_PANEL} max-w-xl`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-base font-bold">{product ? t.editProductTitle : t.newProductTitle}</h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <fieldset className="space-y-1.5">
          <legend className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{t.kind}</legend>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {KINDS.map((kind) => (
              <button key={kind} type="button" aria-pressed={form.kind === kind} onClick={() => setForm((prev) => ({ ...prev, kind }))} className={kindChoiceClass(form.kind === kind)}>
                {kindLabel[kind]}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">{kindHint[form.kind]}</p>
        </fieldset>

        <ProductImagePicker current={product ? productImageUrl(product) : null} change={imageChange} onChange={setImageChange} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label={t.sku} error={errors.sku}>
            {(field) => (
              <input {...field} required type="text" maxLength={64} value={form.sku} onChange={(e) => set('sku', e.target.value)} className={`${FIELD_CLASS} font-mono`} />
            )}
          </FormField>

          <FormField label={t.category} error={categoryError}>
            {(field) => (
              <>
                {/* A list instead of free text (R1.11c): no misspelled duplicates. */}
                <select {...field} required value={form.category_id} onChange={(e) => set('category_id', e.target.value)} className={FIELD_CLASS}>
                  <option value="">{t.chooseCategory}</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {isAr ? c.name_ar : c.name_en}
                    </option>
                  ))}
                </select>
                {onCreateCategory && (
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <input
                      type="text"
                      maxLength={60}
                      value={newCategory}
                      onChange={(e) => {
                        setNewCategory(e.target.value);
                        setCategoryError(undefined);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void addCategory();
                        }
                      }}
                      placeholder={t.newCategoryPlaceholder}
                      aria-label={t.newCategoryName}
                      className="flex-1 min-w-0 h-10 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      disabled={addingCategory || !newCategory.trim()}
                      onClick={() => void addCategory()}
                      className="h-10 px-3 text-xs rounded-lg border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 font-semibold disabled:opacity-40 whitespace-nowrap"
                    >
                      {t.addShort}
                    </button>
                  </div>
                )}
              </>
            )}
          </FormField>

          {units.length > 0 && (
            <FormField label={t.baseUnit} hint={t.baseUnitHint}>
              {(field) => (
                <select {...field} required value={form.base_unit_id} onChange={(e) => set('base_unit_id', e.target.value)} className={FIELD_CLASS}>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {unitName(u, lang)}
                    </option>
                  ))}
                </select>
              )}
            </FormField>
          )}

          <FormField label={t.nameAr} error={errors.name_ar}>
            {(field) => <input {...field} required type="text" maxLength={120} value={form.name_ar} onChange={(e) => set('name_ar', e.target.value)} className={FIELD_CLASS} />}
          </FormField>
          <FormField label={t.nameEn} error={errors.name_en}>
            {(field) => <input {...field} type="text" maxLength={120} value={form.name_en} onChange={(e) => set('name_en', e.target.value)} className={FIELD_CLASS} />}
          </FormField>

          <FormField label={t.costPrice} error={missingError('cost_price')}>
            {(field) => (
              // 6 decimals as stored (DECIMAL(14,6)): an average cost per piece
              // (0.833333) must save as it is, not be refused by the browser.
              <input {...field} required type="number" inputMode="decimal" step="0.000001" min="0" onKeyDown={numberKeys()} value={form.cost_price} onChange={(e) => set('cost_price', e.target.value)} className={`${FIELD_CLASS} font-mono`} />
            )}
          </FormField>
          {form.kind !== 'raw' && (
            <FormField label={t.sellPriceInclVat} error={missingError('sell_price')} hint={t.sellPriceSplit(formatMoney(split.net, lang), formatMoney(split.vat, lang))}>
              {(field) => (
                <input {...field} required type="number" inputMode="decimal" step="0.01" min="0.01" onKeyDown={numberKeys()} value={form.sell_price} onChange={(e) => set('sell_price', e.target.value)} className={`${FIELD_CLASS} font-mono`} />
              )}
            </FormField>
          )}

          {!product && form.kind !== 'dish' && (
            <FormField label={t.initialStock} error={missingError('stock_qty')}>
              {(field) => (
                <input {...field} required type="number" inputMode={decimals ? 'decimal' : 'numeric'} min="0" step={qtyStep(base)} onKeyDown={numberKeys({ decimal: decimals })} value={form.stock_qty} onChange={(e) => set('stock_qty', e.target.value)} className={`${FIELD_CLASS} font-mono`} />
              )}
            </FormField>
          )}
          {form.kind !== 'dish' && (
            <FormField label={t.minStock} error={missingError('min_stock_alert')}>
              {(field) => (
                <input {...field} required type="number" inputMode={decimals ? 'decimal' : 'numeric'} min="0" step={qtyStep(base)} onKeyDown={numberKeys({ decimal: decimals })} value={form.min_stock_alert} onChange={(e) => set('min_stock_alert', e.target.value)} className={`${FIELD_CLASS} font-mono`} />
              )}
            </FormField>
          )}

          <FormField label={t.taxRate}>
            {(field) => (
              <select {...field} value={form.tax_rate} onChange={(e) => set('tax_rate', e.target.value)} className={FIELD_CLASS}>
                <option value="15">15% (S)</option>
                <option value="0">0% (Z)</option>
              </select>
            )}
          </FormField>
          <FormField label={t.expiry}>
            {(field) => <input {...field} type="date" value={form.expiry_date} onChange={(e) => set('expiry_date', e.target.value)} className={`${FIELD_CLASS} font-mono`} />}
          </FormField>
        </div>

        {base && isPurchasable(form) && <PurchaseUnitsEditor rows={purchaseRows} units={units} base={base} onChange={setPurchaseRows} />}

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
            {saving ? t.saving : t.saveProduct}
          </button>
        </div>
      </form>
    </Modal>
  );
}
