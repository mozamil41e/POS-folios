import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { Customer } from '../../../shared/types';
import type { FormatKind } from '../../../shared/validation';
import { useLang } from '../../i18n-context';
import {
  englishName,
  FIELD_CLASS,
  fieldsOf,
  formatErrors,
  FormField,
  keypadFor,
  MODAL_PANEL,
  Modal,
  PARTY_FORMATS,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  typedValue,
} from '../../ui';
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

/** The owner's input rules for a customer's fields (2026-12-06; the server checks them too). */
const FORMATS: Partial<Record<keyof CustomerPayload, FormatKind>> = PARTY_FORMATS;

/** Adds or edits a customer (the server checks the VAT number and the phone). */
export function CustomerFormModal({ customer, onCreate, onUpdate, onCreated, onClose }: CustomerFormModalProps) {
  const t = useSalesWords();
  const lang = useLang();
  const [form, setForm] = useState<CustomerPayload>(() => ({
    name_ar: customer?.name_ar ?? '',
    // Not the Arabic name the server copied when none was given.
    name_en: englishName(customer?.name_en, customer?.name_ar),
    vat_number: customer?.vat_number ?? '',
    cr_number: customer?.cr_number ?? '',
    address_ar: customer?.address_ar ?? '',
    phone: customer?.phone ?? '',
  }));
  const [saving, setSaving] = useState(false);
  // Wrong formats show once a save was tried (Arabic in an English field at once).
  const [tried, setTried] = useState(false);
  const { errors, ok } = formatErrors(fieldsOf(form, FORMATS, customer), lang, tried);
  const text = (key: keyof CustomerPayload, label: string, extra: { mono?: boolean; type?: string; required?: boolean } = {}) => (
    <FormField label={label} error={errors[key]}>
      {(field) => (
        <input
          {...field}
          {...keypadFor(FORMATS[key])}
          type={extra.type ?? 'text'}
          required={extra.required}
          value={form[key]}
          onChange={(e) => {
            const value = typedValue(FORMATS[key], e.target.value, customer?.[key]);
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
