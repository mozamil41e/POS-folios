import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { Product, Unit } from '../../../shared/types';
import { useLang } from '../../i18n-context';
import { qtyStep, takesDecimals, unitName } from '../../units';
import { FIELD_CLASS, FormField, MODAL_PANEL, Modal, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../ui';
import { useInventoryWords } from './messages';
import type { MovementType, StockMovementPayload } from './types';
import { numberKeys } from '../../ui/formats';

const isMovementType = (value: string): value is MovementType => value === 'purchase' || value === 'adjustment' || value === 'return';

interface StockMovementModalProps {
  product: Product;
  /** Its base unit (owner, 2026-12-13): a weight or a volume takes 3 decimals. */
  unit?: Unit;
  onSubmit: (payload: StockMovementPayload) => Promise<boolean>;
  onClose: () => void;
}

/**
 * A manual stock movement: a delivery, a sealed item back on the shelf (sales
 * returns never restock, D5), or a count adjustment. Closes when saved.
 */
export function StockMovementModal({ product, unit, onSubmit, onClose }: StockMovementModalProps) {
  const t = useInventoryWords();
  const lang = useLang();
  const isAr = lang === 'ar';
  const decimals = takesDecimals(unit);
  const [type, setType] = useState<MovementType>('purchase');
  // Empty, to be typed: no sample quantity (owner, 2026-12-14).
  const [qty, setQty] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const amount = Number(qty);
    if (saving || !amount) return;
    setSaving(true);
    try {
      if (await onSubmit({ product_id: product.id, type, qty: amount, notes })) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <form onSubmit={handleSubmit} className={`${MODAL_PANEL} max-w-md`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-sm font-bold">{t.adjustStockTitle(isAr ? product.name_ar : product.name_en)}</h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div className="flex justify-between text-xs text-slate-500">
            <span>{t.currentBalance}</span>
            <span className="font-mono font-bold text-slate-900 dark:text-white">
              {product.stock_qty}
              {unit && <span className="ms-1 font-sans font-normal text-slate-500">{unitName(unit, lang)}</span>}
            </span>
          </div>

          <FormField label={t.operationType}>
            {(field) => (
              <select {...field} value={type} onChange={(e) => isMovementType(e.target.value) && setType(e.target.value)} className={FIELD_CLASS}>
                <option value="purchase">{t.opPurchase}</option>
                <option value="return">{t.opReturn}</option>
                <option value="adjustment">{t.opAdjustment}</option>
              </select>
            )}
          </FormField>
          <FormField label={t.quantity}>
            {(field) => (
              <input
                {...field}
                required
                type="number"
                inputMode={decimals ? 'decimal' : 'numeric'}
                step={qtyStep(unit)}
                onKeyDown={numberKeys({ decimal: decimals, negative: type === 'adjustment' })}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className={`${FIELD_CLASS} font-mono`}
              />
            )}
          </FormField>
          <FormField label={t.notes}>
            {(field) => <input {...field} type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t.notesPlaceholder} className={FIELD_CLASS} />}
          </FormField>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
            {t.applyMovement}
          </button>
        </div>
      </form>
    </Modal>
  );
}
