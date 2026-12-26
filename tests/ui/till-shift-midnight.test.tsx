// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTillShift } from '../../src/features/shifts/useTillShift.ts';
import type { Shift } from '../../shared/types.ts';
import { cashier, SHIFT, withQueries } from './fixtures.ts';

// The till asks for its shift again once a minute when the shift has ended, so
// the bar turns red without a reload: at midnight with the settings' switch on
// (owner, 2026-12-20), at the next noon with it off (owner, 2026-12-23); and at
// once when the switch changes. SHIFT is dated 2026-12-16; the clock is set.
const clock = (riyadhTime: string) => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date(`${riyadhTime}:00+03:00`));
};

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
    clock('2026-12-17T00:05');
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

  it('with the switch off, asks only once 12 noon has come', async () => {
    clock('2026-12-17T11:50');
    const { result, loadCurrentShift } = renderTill([SHIFT, { ...SHIFT, expired: true }], false);
    await settle();
    await act(async () => {
      vi.advanceTimersByTime(9 * 60_000);
    });
    expect(loadCurrentShift).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    await settle();
    expect(result.current.current?.expired).toBe(true);
    expect(loadCurrentShift).toHaveBeenCalledTimes(2);
  });

  it('does not ask again in the night with the switch off, and asks at once when it is turned on', async () => {
    clock('2026-12-17T00:05');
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
