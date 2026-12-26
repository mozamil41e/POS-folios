import { X } from 'lucide-react';
import { riyadhToday } from '../../../shared/dates';
import type { Language, VoucherChannel, VoucherType } from '../../../shared/types';
import { Modal } from '../../ui/Modal';
import { numberKeys } from '../../ui/formats';
import { reportsMessages } from './messages';
import type { VoucherFormControl } from './useVoucherForm';

interface VoucherFormModalProps {
  lang: Language;
  voucher: VoucherFormControl;
}

/** The window that records a receipt or payment voucher, from the voucher reports. */
export function VoucherFormModal({ lang, voucher }: VoucherFormModalProps) {
  const w = reportsMessages[lang];
  const { form, change, saving } = voucher;
  return (
    <Modal onClose={voucher.close} className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {w.voucherTitle}
          </h3>
          <button
            type="button"
            onClick={voucher.close}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={voucher.submit} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['receipt', w.receipt],
                ['payment', w.payment],
              ] as Array<[VoucherType, string]>
            ).map(([type, label]) => (
              <button
                key={type}
                type="button"
                onClick={() => change({ voucher_type: type })}
                className={`py-2 px-3 rounded-lg border font-semibold transition-colors ${
                  form.voucher_type === type
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-slate-600 dark:text-slate-400">
                {w.channel}
              </label>
              <select
                value={form.payment_channel}
                onChange={(e) => change({ payment_channel: e.target.value as VoucherChannel })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="cash">{w.cashDrawer}</option>
                <option value="bank">{w.bankTransfer}</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-slate-600 dark:text-slate-400">
                {w.date}
              </label>
              <input
                required
                type="date"
                // A voucher records money that already moved (owner's decision, R2.4b).
                max={riyadhToday()}
                value={form.voucher_date}
                onChange={(e) => change({ voucher_date: e.target.value })}
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
              {form.payment_channel === 'cash' && <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">{w.cashDateHint}</p>}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-slate-600 dark:text-slate-400">
              {w.party}
            </label>
            <input
              required
              type="text"
              value={form.party_name}
              onChange={(e) => change({ party_name: e.target.value })}
              placeholder={w.partyPlaceholder}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-slate-600 dark:text-slate-400">
                {w.amount}
              </label>
              <input
                required
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                onKeyDown={numberKeys()}
                value={form.amount}
                onChange={(e) => change({ amount: e.target.value })}
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="space-y-1">
              <label className="text-slate-600 dark:text-slate-400">
                {w.category}
              </label>
              <input
                type="text"
                value={form.category}
                onChange={(e) => change({ category: e.target.value })}
                placeholder={w.categoryPlaceholder}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-slate-600 dark:text-slate-400">
              {w.notes}
            </label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => change({ notes: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={voucher.close}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              {w.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold disabled:opacity-50"
            >
              {saving ? w.saving : w.saveVoucher}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
