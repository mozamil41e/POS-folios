import { useState, type FormEvent } from 'react';
import { Ban, X } from 'lucide-react';
import type { ProductionBatch } from '../../../shared/types';
import { formatDateTime, formatMoney } from '../../i18n';
import { useLang } from '../../i18n-context';
import { DANGER_BUTTON, FIELD_CLASS, MODAL_PANEL, Modal, SECONDARY_BUTTON } from '../../ui';
import { qtyText, unitCostText } from './figures';
import { useProductionWords } from './messages';

/** The reason rule of a void, as the server's (parseVoidReason): 3 to 300 characters. */
const REASON_MIN = 3;
const REASON_MAX = 300;

interface BatchDetailsModalProps {
  batch: ProductionBatch;
  onVoid: (batchId: number, reason: string) => Promise<ProductionBatch | null>;
  onClose: () => void;
}

/** What a batch made and took, at the costs of that moment; voided whole with a reason (decision 4a). */
export function BatchDetailsModal({ batch, onVoid, onClose }: BatchDetailsModalProps) {
  const t = useProductionWords();
  const lang = useLang();
  const isAr = lang === 'ar';
  const isVoid = batch.status === 'void';
  const showCost = batch.total_cost !== undefined;
  const made = formatDateTime(batch.created_at, lang);
  const unit = isAr ? batch.unit_ar : batch.unit_en || batch.unit_ar;

  return (
    <Modal onClose={onClose}>
      <div className={`${MODAL_PANEL} max-w-2xl`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-base font-bold font-mono">{batch.batch_number}</h3>
            <div className="text-xs text-slate-500">
              {isAr ? batch.name_ar : batch.name_en || batch.name_ar} · {qtyText(batch.qty)} {unit}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
          <div>{batch.created_by_name ? t.madeBy(batch.created_by_name, made) : t.madeAt(made)}</div>
          <div>{t.yieldAtTime(qtyText(batch.yield_qty))}</div>
          {batch.notes && <div>{batch.notes}</div>}
        </div>

        {isVoid && (
          <div role="status" className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 space-y-1 text-xs text-red-800 dark:text-red-300">
            <div className="flex items-center gap-1.5 font-bold">
              <Ban className="w-4 h-4" aria-hidden="true" />
              {t.voidedBanner}
            </div>
            <div>
              {t.voidReason} {batch.void_reason}
            </div>
            {batch.voided_at && (
              <div>
                {batch.voided_by_name ? t.voidedBy(batch.voided_by_name, formatDateTime(batch.voided_at, lang)) : t.voidedAt(formatDateTime(batch.voided_at, lang))}
              </div>
            )}
          </div>
        )}

        <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300">{t.usedTitle}</h4>
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-2 px-3 text-start">{t.colIngredient}</th>
                <th className="py-2 px-3 text-center">{t.colQty}</th>
                {showCost && <th className="py-2 px-3 text-end">{t.colUnitCost}</th>}
                {showCost && <th className="py-2 px-3 text-end">{t.colTotalCost}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {batch.lines.map((line) => (
                <tr key={line.component_id}>
                  <td className="py-2 px-3 font-medium">{isAr ? line.name_ar : line.name_en || line.name_ar}</td>
                  <td className="py-2 px-3 text-center font-mono tabular-nums">
                    {qtyText(line.qty)} <span className="font-sans">{isAr ? line.unit_ar : line.unit_en || line.unit_ar}</span>
                  </td>
                  {showCost && <td className="py-2 px-3 text-end font-mono tabular-nums">{unitCostText(line.unit_cost ?? 0, lang)}</td>}
                  {showCost && <td className="py-2 px-3 text-end font-mono tabular-nums">{formatMoney(line.line_cost ?? 0, lang)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {showCost && (
          <div className="flex flex-wrap justify-between gap-3 text-xs pt-2 border-t border-slate-200 dark:border-slate-800 tabular-nums">
            <span>
              {t.colTotalCost} <strong className="font-mono">{formatMoney(batch.total_cost ?? 0, lang)}</strong>
            </span>
            <span>
              {t.colUnitCost} <strong className="font-mono">{unitCostText(batch.unit_cost ?? 0, lang)}</strong>
            </span>
          </div>
        )}

        {!isVoid && <VoidBatchForm batch={batch} onVoid={onVoid} onDone={onClose} />}
      </div>
    </Modal>
  );
}

/** Asked in two steps, as a purchase's void: the button opens the reason and what a void does. */
function VoidBatchForm({ batch, onVoid, onDone }: { batch: ProductionBatch; onVoid: BatchDetailsModalProps['onVoid']; onDone: () => void }) {
  const t = useProductionWords();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const trimmed = reason.trim();
  const valid = trimmed.length >= REASON_MIN && trimmed.length <= REASON_MAX;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !valid) return;
    setBusy(true);
    try {
      if (await onVoid(batch.id, trimmed)) onDone();
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
        <button type="button" onClick={() => setOpen(true)} className={DANGER_BUTTON}>
          <Ban className="w-4 h-4" aria-hidden="true" />
          {t.voidBatch}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
      <p className="text-xs text-red-700 dark:text-red-300 leading-relaxed">{t.voidExplain}</p>
      <label htmlFor={`batch-void-reason-${batch.id}`} className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
        {t.voidReasonLabel}
      </label>
      <textarea
        id={`batch-void-reason-${batch.id}`}
        required
        rows={2}
        maxLength={REASON_MAX}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        className={FIELD_CLASS}
      />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className={SECONDARY_BUTTON}>
          {t.keepBatch}
        </button>
        <button type="submit" disabled={busy || !valid} className={DANGER_BUTTON}>
          {t.confirmVoid}
        </button>
      </div>
    </form>
  );
}
