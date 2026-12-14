import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { WASTE_REASONS, isWasteReason } from '../../../shared/constants';
import { roundMoney, roundQty } from '../../../shared/money';
import type { Product, Unit, WasteReason } from '../../../shared/types';
import { quantityFits } from '../../../shared/units';
import { formatMoney } from '../../i18n';
import { useLang } from '../../i18n-context';
import { baseUnitOf, qtyStep, takesDecimals, unitName } from '../../units';
import { DANGER_BUTTON, FIELD_CLASS, FormField, MODAL_PANEL, Modal, SECONDARY_BUTTON } from '../../ui';
import { numberKeys } from '../../ui/formats';
import { wasteReasonName } from '../../waste';
import { useInventoryWords } from './messages';
import type { WastePayload } from './types';

interface WasteModalProps {
  /** One product (the inventory row's), or the ones to choose from (the reports screen); only what holds stock is offered. */
  products: Product[];
  units: readonly Unit[];
  /** The estimated loss shows only to who may see costs (D11). */
  canViewCost: boolean;
  onSubmit: (payload: WastePayload) => Promise<boolean>;
  onClose: () => void;
}

/**
 * Stock thrown away (owner, 2026-12-14, stage C): how much, in the product's
 * base unit, and why (decision 5a; a note with "other"). The server takes it
 * at the product's cost now and refuses more than the balance; this window
 * says so first. Waste is never voided (decision C1a). Closes when saved.
 */
export function WasteModal({ products, units, canViewCost, onSubmit, onClose }: WasteModalProps) {
  const t = useInventoryWords();
  const lang = useLang();
  const isAr = lang === 'ar';
  const nameOf = (p: Product) => (isAr ? p.name_ar : p.name_en || p.name_ar);
  const choices = products.filter((p) => p.stock_qty > 0);
  const single = products.length === 1 ? products[0] : undefined;

  const [productId, setProductId] = useState(() => (single ?? choices[0])?.id ?? 0);
  const [qty, setQty] = useState('1');
  const [reason, setReason] = useState<WasteReason | ''>('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const product = products.find((p) => p.id === productId);
  const unit = product ? baseUnitOf(product, units) : undefined;
  const unitText = unit ? unitName(unit, lang) : '';
  const amount = Number(qty);
  const hasAmount = qty.trim() !== '' && Number.isFinite(amount) && amount > 0;
  const tooMuch = Boolean(product && hasAmount && amount > product.stock_qty);
  const notWhole = Boolean(unit && hasAmount && !quantityFits(amount, unit));
  const notesMissing = reason === 'other' && notes.trim() === '';
  const blocked = !product || !hasAmount || tooMuch || notWhole || reason === '' || notesMissing;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || blocked || !product) return;
    setSaving(true);
    try {
      if (await onSubmit({ product_id: product.id, qty: amount, reason, notes: notes.trim() })) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <form onSubmit={handleSubmit} className={`${MODAL_PANEL} max-w-md`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-sm font-bold">{single ? t.wasteTitleOf(nameOf(single)) : t.wasteTitle}</h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          {!single && (
            <FormField label={t.wasteProduct}>
              {(field) =>
                choices.length === 0 ? (
                  <p className="text-xs text-slate-500">{t.wasteNoProducts}</p>
                ) : (
                  <select {...field} value={productId} onChange={(e) => setProductId(Number(e.target.value))} className={FIELD_CLASS}>
                    {choices.map((p) => {
                      const u = baseUnitOf(p, units);
                      return (
                        <option key={p.id} value={p.id}>
                          {t.wasteStockOption(nameOf(p), `${p.stock_qty}${u ? ` ${unitName(u, lang)}` : ''}`)}
                        </option>
                      );
                    })}
                  </select>
                )
              }
            </FormField>
          )}
          {product && (
            <div className="flex justify-between text-xs text-slate-500">
              <span>{t.currentBalance}</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {product.stock_qty}
                {unitText && <span className="ms-1 font-sans font-normal text-slate-500">{unitText}</span>}
              </span>
            </div>
          )}

          <FormField label={t.wasteQty} error={tooMuch ? t.wasteTooMuch : notWhole ? t.wasteWhole : undefined}>
            {(field) => (
              <input
                {...field}
                required
                type="number"
                min="0"
                inputMode={takesDecimals(unit) ? 'decimal' : 'numeric'}
                step={qtyStep(unit)}
                onKeyDown={numberKeys({ decimal: takesDecimals(unit) })}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className={`${FIELD_CLASS} font-mono`}
              />
            )}
          </FormField>
          <FormField label={t.wasteReason}>
            {(field) => (
              <select {...field} required value={reason} onChange={(e) => setReason(isWasteReason(e.target.value) ? e.target.value : '')} className={FIELD_CLASS}>
                <option value="">{t.wastePickReason}</option>
                {WASTE_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {wasteReasonName(r, lang)}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label={reason === 'other' ? t.wasteNotesRequired : t.wasteNotes}>
            {(field) => (
              <input
                {...field}
                type="text"
                required={reason === 'other'}
                maxLength={300}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.wasteNotesPlaceholder}
                className={FIELD_CLASS}
              />
            )}
          </FormField>

          {product && hasAmount && !tooMuch && !notWhole && (
            <dl className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1.5">
              <div className="flex justify-between">
                <dt className="text-slate-500">{t.wasteBalanceAfter}</dt>
                <dd className="font-mono font-bold">
                  {roundQty(product.stock_qty - amount)}
                  {unitText && <span className="ms-1 font-sans font-normal text-slate-500">{unitText}</span>}
                </dd>
              </div>
              {canViewCost && (
                <div className="flex justify-between">
                  <dt className="text-slate-500">{t.wasteLoss}</dt>
                  <dd className="font-mono font-bold text-red-600 dark:text-red-400">{formatMoney(roundMoney(amount * (product.cost_price ?? 0)), lang)}</dd>
                </div>
              )}
            </dl>
          )}
          <p className="text-xs text-slate-500">{t.wasteNoVoid}</p>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="submit" disabled={saving || blocked} className={DANGER_BUTTON}>
            {saving ? t.saving : t.wasteSave}
          </button>
        </div>
      </form>
    </Modal>
  );
}
