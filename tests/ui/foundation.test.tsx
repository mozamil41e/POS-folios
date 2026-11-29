// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { riyadhDayOf } from '../../shared/dates.ts';
import { ErrorBoundary } from '../../src/components/ErrorBoundary.tsx';
import { formatDateTime, translations } from '../../src/i18n.ts';
import { LanguageContext, useT } from '../../src/i18n-context.ts';
// Imported for its afterEach(cleanup): Vitest globals are off.
import './fixtures.ts';

// R4.5: Riyadh time whatever the device says, a message instead of a blank
// page when a screen fails, and one dictionary for both languages.

describe('dates in Riyadh time (R4.5)', () => {
  // 22:30 UTC on the 29th is 01:30 on the 30th in Riyadh (UTC+3, no daylight saving).
  const lateNight = '2026-11-29T22:30:00.000Z';

  it('prints a time stamp in Riyadh time, not the device time zone', () => {
    expect(formatDateTime(lateNight, 'en')).toBe('30/11/2026, 01:30');
  });

  it("takes a sale's day in Riyadh, and leaves a plain date as it is", () => {
    expect(riyadhDayOf(lateNight)).toBe('2026-11-30');
    expect(riyadhDayOf('2026-11-29T20:59:59.999Z')).toBe('2026-11-29');
    expect(riyadhDayOf('2026-11-29')).toBe('2026-11-29');
  });
});

describe('a screen that fails (R4.5)', () => {
  let broken = true;
  function Fragile() {
    if (broken) throw new Error('boom');
    return <p>screen works</p>;
  }

  it('shows a message with a way back to the till instead of a blank page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const goHome = vi.fn<() => void>();
    render(
      <ErrorBoundary lang="ar" onGoHome={goHome}>
        <Fragile />
      </ErrorBoundary>
    );
    expect(screen.getByRole('alert').textContent).toContain('حدث خطأ في هذه الشاشة');
    fireEvent.click(screen.getByRole('button', { name: 'العودة لشاشة البيع' }));
    expect(goHome).toHaveBeenCalledTimes(1);
  });

  it('offers no way to the till where there is none, and recovers on retry', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    broken = true;
    render(
      <ErrorBoundary lang="ar">
        <Fragile />
      </ErrorBoundary>
    );
    expect(screen.queryByRole('button', { name: 'العودة لشاشة البيع' })).toBeNull();
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(screen.getByText('screen works')).toBeTruthy();
  });
});

describe('the dictionary (R4.5)', () => {
  it('has the same words in Arabic and English', () => {
    expect(Object.keys(translations.en).sort()).toEqual(Object.keys(translations.ar).sort());
  });

  it("gives a screen the provider's language", () => {
    function Words() {
      const t = useT();
      return <p>{t.settingsSaved}</p>;
    }
    render(
      <LanguageContext.Provider value="en">
        <Words />
      </LanguageContext.Provider>
    );
    expect(screen.getByText('Settings saved')).toBeTruthy();
  });
});
