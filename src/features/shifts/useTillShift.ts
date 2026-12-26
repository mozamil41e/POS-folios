import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { hasPermission } from '../../../shared/permissions';
import { shiftHasEnded } from '../../../shared/shifts';
import type { AuthUser, Shift, ShiftDetails } from '../../../shared/types';
import type { ShiftsActions } from './actions';
import type { ShiftPaper } from './ShiftReport';

/** The shifts' server reads; the shifts screen's list is asked again after a change at the till. */
export const SHIFT_KEYS = {
  all: ['shifts'] as const,
  current: ['shifts', 'current'] as const,
  list: ['shifts', 'list'] as const,
};

/** What the till needs of the drawer's shift (owner, 2026-12-16): nothing is sold without an open one. */
export interface TillShift {
  /** The open shift, or null. */
  current: Shift | null;
  status: 'loading' | 'ready' | 'failed';
  /** shifts.operate: may open and close it. Without it the till leaves the shift to the server. */
  canOperate: boolean;
  onReload: () => void;
  onOpen: (openingFloat: number) => Promise<boolean>;
  /** The blind count of this shift; the answer is the shift report, or null after a failure (already said). */
  onClose: (shiftId: number, countedCash: number, terminalTotal: number | null) => Promise<ShiftDetails | null>;
  paper: ShiftPaper;
  restaurantName: string;
}

/**
 * The open shift for the till, from the server (GET /api/v1/shifts/current),
 * asked while the till is on screen. After a failed open or close it is asked
 * again: another device may have opened or closed it meanwhile.
 */
export function useTillShift(options: {
  user: AuthUser;
  enabled: boolean;
  actions: Pick<ShiftsActions, 'loadCurrentShift' | 'openShift' | 'closeShift'>;
  paper: ShiftPaper;
  restaurantName: string;
  /** The settings' midnight close (owner, 2026-12-20). */
  midnightClose: boolean;
}): TillShift {
  const { user, enabled, actions, paper, restaurantName, midnightClose } = options;
  const canOperate = hasPermission(user, 'shifts.operate');
  const client = useQueryClient();
  const query = useQuery({
    queryKey: SHIFT_KEYS.current,
    queryFn: async () => {
      // Read again (after a refused sale, say), a failure is not said: the bar keeps
      // what it read, and the sale's own message stays in view.
      const quiet = client.getQueryData(SHIFT_KEYS.current) !== undefined;
      const shift = await actions.loadCurrentShift({ quiet });
      // A first failure is said by the API client; the query keeps it as an error.
      if (shift === undefined) throw new Error('The open shift could not be read.');
      return shift;
    },
    enabled: enabled && canOperate,
    retry: false,
  });
  // The server says when the shift has ended (`expired`): at midnight with the
  // settings' switch on (owner, 2026-12-20), at the next noon with it off (owner,
  // 2026-12-23). Checked once a minute, so the bar turns red then
  // without a reload, and asked at once when the switch changes. Never on every
  // answer: should the server and the switch disagree, it asks once a minute,
  // not in a loop.
  const refetch = query.refetch;
  const active = enabled && canOperate;
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      const shift = client.getQueryData<Shift | null>(SHIFT_KEYS.current);
      if (!shift) return;
      if (shift.expired !== shiftHasEnded(shift.business_date, midnightClose)) void refetch();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [active, client, midnightClose, refetch]);
  const switchSeen = useRef(midnightClose);
  useEffect(() => {
    if (switchSeen.current === midnightClose) return;
    switchSeen.current = midnightClose;
    if (active && client.getQueryData(SHIFT_KEYS.current)) void refetch();
  }, [active, client, midnightClose, refetch]);
  const settle = (shift: Shift | null) => {
    client.setQueryData(SHIFT_KEYS.current, shift);
    void client.invalidateQueries({ queryKey: SHIFT_KEYS.list });
  };

  return {
    current: query.data ?? null,
    // Failed only when nothing was ever read: a later failure keeps the shift last read.
    status: query.data !== undefined ? 'ready' : query.isError ? 'failed' : 'loading',
    canOperate,
    onReload: () => void query.refetch(),
    onOpen: async (openingFloat) => {
      const opened = await actions.openShift(openingFloat);
      if (!opened) {
        void query.refetch();
        return false;
      }
      settle(opened);
      return true;
    },
    onClose: async (shiftId, countedCash, terminalTotal) => {
      const report = await actions.closeShift(shiftId, countedCash, terminalTotal);
      if (report) settle(null);
      else void query.refetch();
      return report;
    },
    paper,
    restaurantName,
  };
}
