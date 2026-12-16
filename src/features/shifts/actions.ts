import type { ShiftFilter } from '../../../shared/schemas/shifts';
import type { Shift, ShiftDetails, ShiftMovementKind } from '../../../shared/types';
import type { WorkspaceApi } from '../../app/workspace';
import { translations } from '../../i18n';

/** A page of the shifts screen's list. */
export interface ShiftListQuery extends ShiftFilter {
  page: number;
  pageSize: number;
}

export interface ShiftListPage {
  rows: Shift[];
  total: number;
}

/**
 * The shifts' requests (owner, 2026-12-16): the till opens and closes the
 * drawer's shift (shifts.operate); the shifts screen lists them, records a
 * withdrawal or a deposit and the manager's note (shifts.manage). A failure
 * is said by the API client and the caller gets null.
 */
export function shiftsActions(api: WorkspaceApi) {
  const t = translations[api.lang];
  const json = (method: string, body: object): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  return {
    /** The open shift, null when none; undefined after a failure (said, unless quiet: a read again in the background). */
    loadCurrentShift: async (options?: { quiet?: boolean }): Promise<Shift | null | undefined> => {
      const body = await api.call<{ data: Shift | null }>('/api/v1/shifts/current', {}, t.shiftLoadFailed, options);
      return body ? body.data : undefined;
    },

    openShift: async (openingFloat: number): Promise<ShiftDetails | null> => {
      const body = await api.call<{ data: ShiftDetails }>('/api/v1/shifts', json('POST', { opening_float: openingFloat }), t.shiftOpenFailed);
      if (!body) return null;
      api.notify(t.shiftOpened(body.data.shift_number));
      return body.data;
    },

    /** The blind count: what the cashier counted and, if typed, the card terminal's total; the answer is the report. */
    closeShift: async (id: number, countedCash: number, terminalTotal: number | null): Promise<ShiftDetails | null> => {
      const body = await api.call<{ data: ShiftDetails }>(
        `/api/v1/shifts/${id}/close`,
        json('POST', { counted_cash: countedCash, card_terminal_total: terminalTotal }),
        t.shiftCloseFailed
      );
      if (!body) return null;
      api.notify(t.shiftClosed(body.data.shift_number));
      return body.data;
    },

    loadShifts: async ({ page, pageSize, ...filter }: ShiftListQuery): Promise<ShiftListPage | null> => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      for (const [key, value] of Object.entries(filter)) if (value) params.set(key, value);
      const body = await api.call<{ data: Shift[]; meta: { total: number } }>(`/api/v1/shifts?${params.toString()}`, {}, t.shiftsLoadFailed);
      return body ? { rows: body.data, total: body.meta.total } : null;
    },

    loadShift: async (id: number): Promise<ShiftDetails | null> => {
      const body = await api.call<{ data: ShiftDetails }>(`/api/v1/shifts/${id}`, {}, t.shiftLoadFailed);
      return body?.data ?? null;
    },

    addCashMovement: async (id: number, kind: ShiftMovementKind, amount: number, reason: string): Promise<ShiftDetails | null> => {
      const body = await api.call<{ data: ShiftDetails }>(`/api/v1/shifts/${id}/cash-movements`, json('POST', { kind, amount, reason }), t.shiftMovementFailed);
      if (!body) return null;
      api.notify(t.shiftMovementSaved);
      return body.data;
    },

    saveShiftNote: async (id: number, notes: string): Promise<ShiftDetails | null> => {
      const body = await api.call<{ data: ShiftDetails }>(`/api/v1/shifts/${id}`, json('PATCH', { notes }), t.shiftNoteFailed);
      if (!body) return null;
      api.notify(t.shiftNoteSaved);
      return body.data;
    },
  };
}

export type ShiftsActions = ReturnType<typeof shiftsActions>;
