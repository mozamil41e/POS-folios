import type { ReceiptSwitch } from '../../../shared/schemas/settings';
import type { OrganizationSettings } from '../../../shared/types';
import { useSettingsWords } from './messages';

export type ReceiptChoices = Record<ReceiptSwitch, boolean>;

/** The form's draft of the switches: on unless the stored value is 0. */
export const receiptChoicesOf = (s: OrganizationSettings): ReceiptChoices => ({
  print_vat_number: s.print_vat_number !== 0,
  print_cr_number: s.print_cr_number !== 0,
  print_address: s.print_address !== 0,
  print_name_en: s.print_name_en !== 0,
  print_cashier: s.print_cashier !== 0,
  public_link_enabled: s.public_link_enabled !== 0,
});

const bit = (on: boolean) => (on ? 1 : 0);

/** What the save sends: 1 shown, 0 hidden. */
export const receiptPayload = (c: ReceiptChoices): Pick<OrganizationSettings, ReceiptSwitch> => ({
  print_vat_number: bit(c.print_vat_number),
  print_cr_number: bit(c.print_cr_number),
  print_address: bit(c.print_address),
  print_name_en: bit(c.print_name_en),
  print_cashier: bit(c.print_cashier),
  public_link_enabled: bit(c.public_link_enabled),
});

const ROW = 'flex items-start gap-2.5 min-h-10 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-pointer text-xs';
const BOX = 'mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700';

interface ReceiptOptionsProps {
  choices: ReceiptChoices;
  onChange: (key: ReceiptSwitch, on: boolean) => void;
}

/**
 * What the receipt shows (owner, 2026-12-12, option 3): the thermal receipt, the A4
 * invoice, the preview and every reprint, and the public page on the server. The
 * logo needs no switch: removing it hides it. The public link switch (option 4a)
 * takes the QR and every link away, even from receipts printed before.
 */
export function ReceiptOptions({ choices, onChange }: ReceiptOptionsProps) {
  const t = useSettingsWords();
  const line = (key: ReceiptSwitch, label: string) => (
    <label className={ROW}>
      <input type="checkbox" checked={choices[key]} onChange={(e) => onChange(key, e.target.checked)} className={BOX} />
      <span>{label}</span>
    </label>
  );

  return (
    <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
      <div>
        <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t.receiptTitle}</h3>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">{t.receiptHint}</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="space-y-1.5 sm:col-span-2">
          {line('print_vat_number', t.showVat)}
          <p className="text-[11px] text-amber-700 dark:text-amber-400 leading-relaxed">{t.vatWarning}</p>
        </div>
        {line('print_cr_number', t.showCr)}
        {line('print_address', t.showAddress)}
        {line('print_name_en', t.showNameEn)}
        {line('print_cashier', t.showCashier)}
      </div>
      <div className="space-y-1.5">
        {line('public_link_enabled', t.publicLinkOn)}
        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">{t.publicLinkHint}</p>
      </div>
    </div>
  );
}
