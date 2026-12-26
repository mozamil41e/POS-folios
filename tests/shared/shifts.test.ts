import { describe, expect, it } from 'vitest';
import { shiftHasEnded } from '../../shared/shifts.ts';

// A shift of 23 December (Riyadh, UTC+3).
const ended = (riyadhTime: string, midnightClose: boolean) => shiftHasEnded('2026-12-23', midnightClose, new Date(`${riyadhTime}+03:00`));

describe('shiftHasEnded', () => {
  it('ends at midnight with the midnight close on', () => {
    expect(ended('2026-12-23T23:59:59', true)).toBe(false);
    expect(ended('2026-12-24T00:00:00', true)).toBe(true);
  });

  it('goes on until 12 noon of the next day with it off', () => {
    expect(ended('2026-12-24T00:00:00', false)).toBe(false);
    expect(ended('2026-12-24T11:59:59', false)).toBe(false);
    expect(ended('2026-12-24T12:00:00', false)).toBe(true);
    expect(ended('2026-12-27T01:00:00', false)).toBe(true);
  });
});
