import { useState, type FormEvent } from 'react';
import { UserPlus } from 'lucide-react';
import type { Customer, InvoiceSubtype, Language } from '../../../shared/types';
import { translations } from '../../i18n';
import { fieldsOf, formatErrors, keypadFor, typedValue } from '../../ui/formats';
import type { CustomerPayload } from '../sales/types';
import { posMessages } from './messages';
import { CHOICE_BASE, CHOICE_OFF, CHOICE_ON } from './till-look';

const EMPTY_CUSTOMER: CustomerPayload = {
  name_ar: '',
  name_en: '',
  vat_number: '',
  cr_number: '',
  address_ar: '',
  phone: '',
};

interface CustomerPickerProps {
  lang: Language;
  customers: Customer[];
  invoiceSubtype: InvoiceSubtype;
  onSubtype: (subtype: InvoiceSubtype) => void;
  customerId: number | null;
  onCustomer: (id: number | null) => void;
  canAddCustomer: boolean;
  /** The quick new-customer form; the screen holds it so Escape closes it first. */
  showNewCustomer: boolean;
  onShowNewCustomer: (open: boolean) => void;
  /** The new customer's id, or 0 when it was not saved. */
  onCreateCustomer: (payload: CustomerPayload) => Promise<number>;
}

/**
 * The invoice type (simplified B2C or tax B2B) and, for a tax invoice, its
 * customer, with a quick form to add one. Always mounted, so what was typed
 * in the form stays when the type changes back and forth.
 */
export function CustomerPicker({
  lang,
  customers,
  invoiceSubtype,
  onSubtype,
  customerId,
  onCustomer,
  canAddCustomer,
  showNewCustomer,
  onShowNewCustomer,
  onCreateCustomer,
}: CustomerPickerProps) {
  const t = translations[lang];
  const words = posMessages[lang];
  const isAr = lang === 'ar';
  const [savingCustomer, setSavingCustomer] = useState(false);
  // The owner's input rules (2026-12-06), shown once a save was tried.
  const [customerTried, setCustomerTried] = useState(false);
  const [newCustomer, setNewCustomer] = useState(EMPTY_CUSTOMER);

  const customerChecks = formatErrors(fieldsOf(newCustomer, { name_ar: 'arabic', vat_number: 'vat' }), lang, customerTried);

  const handleSaveNewCustomer = async (e: FormEvent) => {
    e.preventDefault();
    setCustomerTried(true);
    if (!customerChecks.ok || !newCustomer.name_ar.trim() || savingCustomer) return;
    setSavingCustomer(true);
    let id = 0;
    try {
      id = await onCreateCustomer(newCustomer);
    } finally {
      setSavingCustomer(false);
    }
    // Keep the form open with what was typed when the customer was not saved.
    if (!id) return;
    onCustomer(id);
    onShowNewCustomer(false);
    setCustomerTried(false);
    setNewCustomer(EMPTY_CUSTOMER);
  };

  return (
    // Invoice Type (B2C vs B2B)
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onSubtype('0200000')}
          className={`${CHOICE_BASE} min-h-12 px-2 ${invoiceSubtype === '0200000' ? CHOICE_ON : CHOICE_OFF}`}
        >
          {t.b2cSimplified}
        </button>
        <button
          type="button"
          onClick={() => onSubtype('0100000')}
          className={`${CHOICE_BASE} min-h-12 px-2 ${invoiceSubtype === '0100000' ? CHOICE_ON : CHOICE_OFF}`}
        >
          {t.b2bStandard}
        </button>
      </div>

      {invoiceSubtype === '0100000' && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center gap-2">
            <select
              value={customerId ?? ''}
              onChange={(e) => onCustomer(Number(e.target.value) || null)}
              className="flex-1 min-w-0 h-12 text-base bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3"
            >
              <option value="">{words.selectCustomer}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {isAr ? c.name_ar : c.name_en} ({c.vat_number})
                </option>
              ))}
            </select>
            {canAddCustomer && (
              <button
                type="button"
                onClick={() => onShowNewCustomer(!showNewCustomer)}
                className="w-12 h-12 shrink-0 inline-flex items-center justify-center border border-slate-200 dark:border-slate-800 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 dark:active:bg-slate-700"
                title={t.addCustomer}
                aria-label={t.addCustomer}
              >
                <UserPlus className="w-5 h-5" />
              </button>
            )}
          </div>

          {canAddCustomer && showNewCustomer && (
            <form
              onSubmit={handleSaveNewCustomer}
              className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2"
            >
              <input
                required
                type="text"
                placeholder={words.companyNameAr}
                value={newCustomer.name_ar}
                onChange={(e) =>
                  setNewCustomer({ ...newCustomer, name_ar: e.target.value })
                }
                aria-invalid={customerChecks.errors.name_ar ? true : undefined}
                className="w-full h-11 text-base px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
              />
              {customerChecks.errors.name_ar && <p className="text-xs text-red-600 dark:text-red-400">{customerChecks.errors.name_ar}</p>}
              <input
                required
                type="text"
                placeholder={words.vatNumber}
                {...keypadFor('vat')}
                value={newCustomer.vat_number}
                onChange={(e) =>
                  setNewCustomer({ ...newCustomer, vat_number: typedValue('vat', e.target.value) })
                }
                aria-invalid={customerChecks.errors.vat_number ? true : undefined}
                className="w-full h-11 text-base font-mono px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
              />
              {customerChecks.errors.vat_number && <p className="text-xs text-red-600 dark:text-red-400">{customerChecks.errors.vat_number}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => onShowNewCustomer(false)}
                  className="min-h-10 px-4 text-sm font-semibold text-slate-600 dark:text-slate-300 rounded-lg active:bg-slate-100 dark:active:bg-slate-800"
                >
                  {words.cancel}
                </button>
                <button
                  type="submit"
                  disabled={savingCustomer}
                  className="min-h-10 px-4 text-sm font-semibold bg-emerald-700 active:bg-emerald-800 text-white rounded-lg disabled:opacity-50"
                >
                  {words.save}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
