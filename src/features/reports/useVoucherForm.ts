import { useState, type FormEvent } from 'react';
import { riyadhToday } from '../../../shared/dates';
import type { VoucherChannel, VoucherType } from '../../../shared/types';

/** A receipt or payment voucher as the screen sends it. */
export interface VoucherPayload {
  voucher_type: VoucherType;
  payment_channel: VoucherChannel;
  party_name: string;
  category: string;
  amount: number;
  notes: string;
  voucher_date: string;
}

/** The voucher window's fields: the amount as typed. */
export type VoucherForm = Omit<VoucherPayload, 'amount'> & { amount: string };

/**
 * The voucher window's state, held by the reports screen (R6.3b): what was
 * typed stays when the window is closed without saving, or the voucher is
 * refused; once saved the words and the amount are emptied, the type,
 * channel and date kept.
 */
export function useVoucherForm(onCreateVoucher: (payload: VoucherPayload) => Promise<boolean>, onSaved: () => void) {
  const [isOpen, setIsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<VoucherForm>({
    voucher_type: 'receipt',
    payment_channel: 'cash',
    party_name: '',
    category: '',
    amount: '',
    notes: '',
    // The Riyadh day, not UTC: between 00:00 and 03:00 UTC is still yesterday (R2.4b).
    voucher_date: riyadhToday(),
  });

  const change = (patch: Partial<VoucherForm>) => setForm((prev) => ({ ...prev, ...patch }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const amt = Number(form.amount);
    if (!form.party_name.trim() || !Number.isFinite(amt) || amt <= 0) return;
    if (saving) return;
    setSaving(true);
    try {
      const ok = await onCreateVoucher({
        voucher_type: form.voucher_type,
        payment_channel: form.payment_channel,
        party_name: form.party_name.trim(),
        category: form.category.trim(),
        amount: amt,
        notes: form.notes.trim(),
        voucher_date: form.voucher_date,
      });
      // Keep what was typed when the voucher was not saved.
      if (!ok) return;
      onSaved();
      setForm((prev) => ({
        ...prev,
        party_name: '',
        category: '',
        amount: '',
        notes: '',
      }));
      setIsOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return { isOpen, open: () => setIsOpen(true), close: () => setIsOpen(false), form, change, saving, submit };
}

export type VoucherFormControl = ReturnType<typeof useVoucherForm>;
