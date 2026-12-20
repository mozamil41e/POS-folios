// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTillShift } from '../../src/features/shifts/useTillShift.ts';
import type { Shift } from '../../shared/types.ts';
import { cashier, SHIFT, withQueries } from './fixtures.ts';

// The midnight close (owner, 2026-12-20): the till asks for its shift again
// once a minute while the shift's day is over, so the bar turns red at midnight
// without a reload; and at once when the settings' switch changes. SHIFT is
// dated 2026-12-16, an earlier day than any day these tests run on.

afterEach(() => {
  vi.useRealTimers();
});

/** Lets the query's answer arrive (setTimeout stays real). */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));

function renderTill(answers: Shift[], midnightClose: boolean) {
  // Each read answers the next shift of the list; the last one stays.
  let reads = 0;
  const loadCurrentShift = vi.fn<() => Promise<Shift | null>>(async () => answers[Math.min(reads++, answers.length - 1)] ?? null);
  const wrap = withQueries();
  const view = renderHook(
    ({ on }: { on: boolean }) =>
      useTillShift({
        user: cashier(),
        enabled: true,
        actions: { loadCurrentShift, openShift: vi.fn<() => Promise<null>>(async () => null), closeShift: vi.fn<() => Promise<null>>(async () => null) },
        paper: 'thermal80',
        restaurantName: '',
        midnightClose: on,
      }),
    { initialProps: { on: midnightClose }, wrapper: ({ children }) => wrap(<>{children}</>) }
  );
  return { ...view, loadCurrentShift };
}

describe('the till after midnight', () => {
  it('asks again after a minute when the switch is on, then stops once the server says expired', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { result, loadCurrentShift } = renderTill([SHIFT, { ...SHIFT, expired: true }], true);
    await settle();
    expect(result.current.current?.id).toBe(SHIFT.id);
    expect(loadCurrentShift).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    await settle();
    expect(result.current.current?.expired).toBe(true);
    expect(loadCurrentShift).toHaveBeenCalledTimes(2);

    // Expired already: nothing more to ask.
    await act(async () => {
      vi.advanceTimersByTime(180_000);
    });
    expect(loadCurrentShift).toHaveBeenCalledTimes(2);
  });

  it('never asks again with the switch off, and asks at once when it is turned on', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { result, rerender, loadCurrentShift } = renderTill([SHIFT, { ...SHIFT, expired: true }], false);
    await settle();
    expect(result.current.current?.id).toBe(SHIFT.id);
    await act(async () => {
      vi.advanceTimersByTime(180_000);
    });
    expect(loadCurrentShift).toHaveBeenCalledTimes(1);

    rerender({ on: true });
    await settle();
    expect(result.current.current?.expired).toBe(true);
    expect(loadCurrentShift).toHaveBeenCalledTimes(2);
  });
});
