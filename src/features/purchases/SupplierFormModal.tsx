import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { FormatKind } from '../../../shared/validation';
import { useLang } from '../../i18n-context';
import { FIELD_CLASS, fieldsOf, formatErrors, FormField, keypadFor, MODAL_PANEL, Modal, PARTY_FORMATS, PRIMARY_BUTTON, SECONDARY_BUTTON, typedValue } from '../../ui';
import { usePurchasesWords } from './messages';
import type { SupplierPayload } from './types';

/** The owner's input rules for a supplier's fields (2026-12-06; the server checks them too). */
const FORMATS: Partial<Record<keyof SupplierPayload, FormatKind>> = PARTY_FORMATS;

const EMPTY: SupplierPayload = { name_ar: '', name_en: '', vat_number: '', cr_number: '', phone: '', email: '', address_ar: '' };

interface SupplierFormModalProps {
  /** Resolves with the new supplier's id, 0 when it was refused. */
  onCreate: (payload: SupplierPayload) => Promise<number>;
  onCreated: (supplierId: number) => void;
  onClose: () => void;
}

/** Adds a supplier (the server checks the VAT number's form). */
export function SupplierFormModal({ onCreate, onCreated, onClose }: SupplierFormModalProps) {
  const t = usePurchasesWords();
  const lang = useLang();
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  // Wrong formats show once a save was tried (Arabic in an English field at once).
  const [tried, setTried] = useState(false);
  const { errors, ok } = formatErrors(fieldsOf(form, FORMATS), lang, tried);
  const text = (key: keyof SupplierPayload, label: string, extra: { mono?: boolean; type?: string; required?: boolean } = {}) => (
    <FormField label={label} error={errors[key]}>
      {(field) => (
        <input
          {...field}
          {...keypadFor(FORMATS[key])}
          type={extra.type ?? 'text'}
          required={extra.required}
          value={form[key]}
          onChange={(e) => {
            const value = typedValue(FORMATS[key], e.target.value);
            setForm((prev) => ({ ...prev, [key]: value }));
          }}
          className={`${FIELD_CLASS}${extra.mono ? ' font-mono' : ''}`}
        />
      )}
    </FormField>
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!ok || !form.name_ar.trim() || saving) return;
    setSaving(true);
    let id = 0;
    try {
      id = await onCreate(form);
    } finally {
      setSaving(false);
    }
    if (id) onCreated(id);
  };

  return (
    <Modal onClose={onClose}>
      <form onSubmit={handleSubmit} className={`${MODAL_PANEL} max-w-lg`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-base font-bold">{t.newSupplier}</h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {text('name_ar', t.nameAr, { required: true })}
          {text('name_en', t.nameEn)}
          {text('vat_number', t.vatNumber, { mono: true })}
          {text('cr_number', t.crNumber, { mono: true })}
          {text('phone', t.phone, { mono: true, type: 'tel' })}
          {text('email', t.email, { mono: true, type: 'email' })}
          <div className="sm:col-span-2">{text('address_ar', t.address)}</div>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
            {t.saveSupplier}
          </button>
        </div>
      </form>
    </Modal>
  );
}
