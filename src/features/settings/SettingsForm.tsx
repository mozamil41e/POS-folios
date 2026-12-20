import { useState, type FormEvent } from 'react';
import type { FontSizeLevel, Language, OrganizationSettings } from '../../../shared/types';
import type { FormatKind } from '../../../shared/validation';
import { FIELD_CLASS, fieldsOf, formatErrors, FormField, keypadFor, PRIMARY_BUTTON, typedValue } from '../../ui';
import { LogoSettings } from './LogoSettings';
import { useSettingsWords } from './messages';
import { receiptChoicesOf, ReceiptOptions, receiptPayload } from './ReceiptOptions';

/** The owner's input rules for the restaurant's fields (2026-12-06; the server checks them too). */
const FORMATS: Partial<Record<TextKey, FormatKind>> = { name_ar: 'arabic', name_en: 'english', vat_number: 'vat', cr_number: 'cr' };
type TextKey = 'name_ar' | 'name_en' | 'vat_number' | 'cr_number' | 'street_ar' | 'city_ar';

const PAPER_WIDTHS = [80, 58] as const;
const PAGE_SIZES = [5, 10, 20, 50] as const;

/** Remounts the form (fresh draft) when the saved settings change; replaces the effect that copied them in (R4.6e). */
export const settingsFormKey = (s: OrganizationSettings) =>
  [s.name_ar, s.name_en, s.vat_number, s.cr_number, s.street_ar, s.city_ar, s.public_base_url, s.thermal_width_mm, s.auto_print_receipt, s.font_size, s.table_page_size, s.print_vat_number, s.print_cr_number, s.print_address, s.print_name_en, s.print_cashier, s.public_link_enabled, s.shift_midnight_close].join('|');

interface SettingsFormProps {
  lang: Language;
  settings: OrganizationSettings;
  onSave: (payload: Partial<OrganizationSettings>) => Promise<boolean>;
  onUploadLogo: (dataUrl: string) => Promise<boolean>;
  onRemoveLogo: () => Promise<boolean>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const choiceClass = (on: boolean) =>
  `min-h-10 px-3 text-xs font-semibold rounded-lg border transition-colors ${
    on
      ? 'bg-emerald-700 text-white border-emerald-700'
      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200'
  }`;

/** The restaurant, the printer and the QR address (settings.manage), with the logo beside them. */
export function SettingsForm({ lang, settings, onSave, onUploadLogo, onRemoveLogo, onNotify }: SettingsFormProps) {
  const t = useSettingsWords();
  const [form, setForm] = useState(() => ({
    name_ar: settings.name_ar,
    name_en: settings.name_en,
    vat_number: settings.vat_number,
    cr_number: settings.cr_number,
    street_ar: settings.street_ar,
    city_ar: settings.city_ar,
    public_base_url: settings.public_base_url,
    thermal_width_mm: settings.thermal_width_mm || 80,
    auto_print_receipt: settings.auto_print_receipt === 1,
    font_size: settings.font_size || ('medium' satisfies FontSizeLevel),
    table_page_size: settings.table_page_size || 10,
    shift_midnight_close: settings.shift_midnight_close === 1,
  }));
  const [receipt, setReceipt] = useState(() => receiptChoicesOf(settings));
  const [saving, setSaving] = useState(false);
  // Wrong formats show once a save was tried; the stored values are not judged again.
  const [tried, setTried] = useState(false);
  const { errors, ok } = formatErrors(fieldsOf(form, FORMATS, settings), lang, tried);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((prev) => ({ ...prev, [key]: value }));
  const baseUrl = form.public_base_url.trim().replace(/\/+$/, '') || window.location.origin;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!ok) return;
    setSaving(true);
    try {
      await onSave({ ...form, public_base_url: form.public_base_url.trim().replace(/\/+$/, ''), auto_print_receipt: form.auto_print_receipt ? 1 : 0, shift_midnight_close: form.shift_midnight_close ? 1 : 0, ...receiptPayload(receipt) });
    } finally {
      setSaving(false);
    }
  };

  const text = (key: TextKey, label: string, extra: { required?: boolean; mono?: boolean } = {}) => (
    <FormField label={label} error={errors[key]}>
      {(field) => (
        <input
          {...field}
          {...keypadFor(FORMATS[key])}
          required={extra.required}
          type="text"
          value={form[key]}
          onChange={(e) => set(key, typedValue(FORMATS[key], e.target.value, settings[key]))}
          className={`${FIELD_CLASS}${extra.mono ? ' font-mono' : ''}`}
        />
      )}
    </FormField>
  );

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{t.printerTitle}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t.printerHint}</p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="settings-base-url" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t.baseUrl}
            </label>
            <button type="button" onClick={() => set('public_base_url', window.location.origin)} className="min-h-9 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline">
              {t.useCurrentOrigin}
            </button>
          </div>
          <input
            id="settings-base-url"
            type="url"
            dir="ltr"
            placeholder={window.location.origin}
            value={form.public_base_url}
            onChange={(e) => set('public_base_url', e.target.value)}
            className={`${FIELD_CLASS} font-mono`}
          />
          <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.baseUrlHint}</div>
          <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">{t.qrPreview}</span>
            <span dir="ltr" className="font-mono text-emerald-700 dark:text-emerald-400 break-all">
              {baseUrl}/i/sample-invoice-uuid
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <fieldset className="space-y-1.5">
            <legend className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{t.fontSize}</legend>
            <div className="grid grid-cols-3 gap-2">
              {([['large', t.large], ['medium', t.medium], ['small', t.small]] as const).map(([level, label]) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={form.font_size === level}
                  onClick={() => {
                    // Seen at once, before saving.
                    document.documentElement.dataset.fontSize = level;
                    set('font_size', level);
                  }}
                  className={choiceClass(form.font_size === level)}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-1.5">
            <legend className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{t.paperRoll}</legend>
            <div className="grid grid-cols-2 gap-2">
              {PAPER_WIDTHS.map((mm) => (
                <button key={mm} type="button" aria-pressed={form.thermal_width_mm === mm} onClick={() => set('thermal_width_mm', mm)} className={`${choiceClass(form.thermal_width_mm === mm)} font-mono`}>
                  {mm}mm
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-1.5">
            <legend className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{t.pageSize}</legend>
            <div className="grid grid-cols-4 gap-2">
              {PAGE_SIZES.map((size) => (
                <button key={size} type="button" aria-pressed={form.table_page_size === size} onClick={() => set('table_page_size', size)} className={`${choiceClass(form.table_page_size === size)} font-mono`}>
                  {size}
                </button>
              ))}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.pageSizeHint}</div>
          </fieldset>

          <fieldset className="space-y-1.5">
            <legend className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{t.autoPrint}</legend>
            <label className="flex items-center gap-2.5 min-h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-pointer text-xs">
              <input type="checkbox" checked={form.auto_print_receipt} onChange={(e) => set('auto_print_receipt', e.target.checked)} className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-700" />
              <span>{t.autoPrintHint}</span>
            </label>
          </fieldset>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          {text('name_ar', t.storeNameAr, { required: true })}
          {text('name_en', t.storeNameEn)}
          {text('vat_number', t.vatNumber, { required: true, mono: true })}
          {text('cr_number', t.crNumber, { mono: true })}
          {text('street_ar', t.street)}
          {text('city_ar', t.city)}
        </div>

        <ReceiptOptions choices={receipt} onChange={(key, on) => setReceipt((prev) => ({ ...prev, [key]: on }))} />

        {/* The shift's midnight close (owner, 2026-12-20): off by default, shifts as before. */}
        <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t.shiftTitle}</h3>
          <label className="flex items-start gap-2.5 min-h-10 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-pointer text-xs">
            <input type="checkbox" checked={form.shift_midnight_close} onChange={(e) => set('shift_midnight_close', e.target.checked)} className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700" />
            <span>{t.shiftMidnightClose}</span>
          </label>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">{t.shiftMidnightHint}</p>
        </div>

        <div className="flex justify-end pt-2">
          <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
            {saving ? t.saving : t.save}
          </button>
        </div>
      </div>

      {/* The logo, and what the receipt QR does (D1) */}
      <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <LogoSettings lang={lang} logoVersion={settings.logo_updated_at} onUpload={onUploadLogo} onRemove={onRemoveLogo} onNotify={onNotify} />
        <div className="border-t border-slate-200 dark:border-slate-800" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t.qrTitle}</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{t.qrBody}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{t.qrLink}</p>
      </div>
    </form>
  );
}
