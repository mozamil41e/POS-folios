// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { riyadhDayOf } from '../../shared/dates.ts';
import { ErrorBoundary } from '../../src/components/ErrorBoundary.tsx';
import { formatDateTime, translations } from '../../src/i18n.ts';
import { LanguageContext, useT } from '../../src/i18n-context.ts';
import { usersMessages } from '../../src/features/users/messages.ts';
import { inventoryMessages } from '../../src/features/inventory/messages.ts';
import { purchasesMessages } from '../../src/features/purchases/messages.ts';
import { salesMessages } from '../../src/features/sales/messages.ts';
import { settingsMessages } from '../../src/features/settings/messages.ts';
import { dashboardMessages } from '../../src/features/dashboard/messages.ts';
import { salesReportsMessages } from '../../src/features/reports/sales-reports-messages.ts';
import { purchaseReportsMessages } from '../../src/features/reports/purchase-reports-messages.ts';
import { movementReportsMessages } from '../../src/features/reports/movement-report-tables.ts';
import { financialReportsMessages } from '../../src/features/reports/financial-reports-messages.ts';
import { productionMessages } from '../../src/features/production/messages.ts';
import { shiftMessages } from '../../src/features/shifts/messages.ts';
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
  // Every word and its kind (text or a function that builds the text).
  const paths = (words: object, prefix = ''): string[] =>
    Object.entries(words).flatMap(([key, value]) =>
      typeof value === 'object' && value !== null ? paths(value, `${prefix}${key}.`) : [`${prefix}${key}:${typeof value}`]
    );

  it('has the same words in Arabic and English', () => {
    expect(paths(translations.en).sort()).toEqual(paths(translations.ar).sort());
  });

  // A split screen keeps its own words, loaded with it (R4.6): list each one here.
  it.each([
    ['users', usersMessages],
    ['inventory', inventoryMessages],
    ['purchases', purchasesMessages],
    ['sales', salesMessages],
    ['settings', settingsMessages],
    ['dashboard', dashboardMessages],
    ['sales reports', salesReportsMessages],
    ['purchase reports', purchaseReportsMessages],
    ['movement reports', movementReportsMessages],
    ['financial reports', financialReportsMessages],
    ['production', productionMessages],
    ['shifts', shiftMessages],
  ])("has the same words in both languages on the %s screen", (_name, words) => {
    expect(paths(words.en).sort()).toEqual(paths(words.ar).sort());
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
