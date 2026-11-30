import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { FIELD_CLASS, FormField, MODAL_PANEL, Modal, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../ui';
import { usePurchasesWords } from './messages';
import type { SupplierPayload } from './types';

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
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const text = (key: keyof SupplierPayload, label: string, extra: { mono?: boolean; type?: string; required?: boolean } = {}) => (
    <FormField label={label}>
      {(field) => (
        <input
          {...field}
          type={extra.type ?? 'text'}
          required={extra.required}
          value={form[key]}
          onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
          className={`${FIELD_CLASS}${extra.mono ? ' font-mono' : ''}`}
        />
      )}
    </FormField>
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.name_ar.trim() || saving) return;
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
