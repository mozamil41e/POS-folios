import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { Customer } from '../../../shared/types';
import { FIELD_CLASS, FormField, MODAL_PANEL, Modal, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../ui';
import { useSalesWords } from './messages';
import type { CustomerPayload } from './types';

interface CustomerFormModalProps {
  /** null: a new customer. */
  customer: Customer | null;
  /** Resolves with the new customer's id, 0 when refused. */
  onCreate: (payload: CustomerPayload) => Promise<number>;
  onUpdate: (id: number, payload: CustomerPayload) => Promise<boolean>;
  /** After a new customer is saved (the sale being typed can choose it). */
  onCreated: (id: number) => void;
  onClose: () => void;
}

/** Adds or edits a customer (the server checks the VAT number and the phone). */
export function CustomerFormModal({ customer, onCreate, onUpdate, onCreated, onClose }: CustomerFormModalProps) {
  const t = useSalesWords();
  const [form, setForm] = useState<CustomerPayload>(() => ({
    name_ar: customer?.name_ar ?? '',
    name_en: customer?.name_en ?? '',
    vat_number: customer?.vat_number ?? '',
    cr_number: customer?.cr_number ?? '',
    address_ar: customer?.address_ar ?? '',
    phone: customer?.phone ?? '',
  }));
  const [saving, setSaving] = useState(false);
  const text = (key: keyof CustomerPayload, label: string, extra: { mono?: boolean; type?: string; required?: boolean } = {}) => (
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
    try {
      if (customer) {
        if (await onUpdate(customer.id, form)) onClose();
      } else {
        const id = await onCreate(form);
        if (id > 0) onCreated(id);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <form onSubmit={handleSubmit} className={`${MODAL_PANEL} max-w-lg`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">{customer ? t.editCustomerTitle : t.newCustomer}</h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {text('name_ar', t.customerNameAr, { required: true })}
          {text('name_en', t.customerNameEn)}
          {text('vat_number', t.vatNumber, { mono: true })}
          {text('cr_number', t.crNumber, { mono: true })}
          {text('phone', t.phone, { mono: true, type: 'tel' })}
          {text('address_ar', t.address)}
        </div>
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            {t.cancel}
          </button>
          <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
            {t.saveCustomer}
          </button>
        </div>
      </form>
    </Modal>
  );
}
