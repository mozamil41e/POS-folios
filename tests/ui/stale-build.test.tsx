// @vitest-environment jsdom
import { Suspense } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../../src/components/ErrorBoundary.tsx';
import { isMissingBuildFile, lazyScreen, page, reloadForNewBuild } from '../../src/stale-build.ts';
import './fixtures.ts';

// 2026-11-30: a page left open across a deploy could not open the sales
// screen, whose file the deploy had deleted. It now reloads itself once into
// the new build; a second failure within a minute is shown.
const gone = () => new TypeError('Failed to fetch dynamically imported module: https://pos.example/assets/SalesView-OLD.js');

let reload: ReturnType<typeof vi.fn<() => void>>;
const realReload = page.reload;
beforeEach(() => {
  sessionStorage.clear();
  reload = vi.fn<() => void>();
  page.reload = reload;
});
afterEach(() => {
  page.reload = realReload;
});

describe('a screen file gone after a deploy', () => {
  it('is told apart from other errors, in the words of each browser', () => {
    expect(isMissingBuildFile(gone())).toBe(true);
    expect(isMissingBuildFile(new TypeError('error loading dynamically imported module'))).toBe(true); // Firefox
    expect(isMissingBuildFile(new TypeError('Importing a module script failed.'))).toBe(true); // Safari
    expect(isMissingBuildFile(new Error('Unable to preload CSS for /assets/SalesView-OLD.css'))).toBe(true); // Vite
    expect(isMissingBuildFile(new TypeError("Cannot read properties of undefined (reading 'items')"))).toBe(false);
    expect(isMissingBuildFile('not an error')).toBe(false);
  });

  it('reloads the page at most once a minute', () => {
    expect(reloadForNewBuild(1_000_000)).toBe(true);
    expect(reloadForNewBuild(1_030_000)).toBe(false); // 30 s later: the reload did not help
    expect(reloadForNewBuild(1_061_000)).toBe(true); // a minute later: a newer deploy
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('reloads instead of showing an error when the screen opens', async () => {
    const Sales = lazyScreen<object>(() => Promise.reject(gone()));
    render(
      <ErrorBoundary lang="ar">
        <Suspense fallback={<p>جاري التحميل...</p>}>
          <Sales />
        </Suspense>
      </ErrorBoundary>
    );
    await act(async () => {});
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('حدث خطأ في هذه الشاشة')).toBeNull();
    expect(screen.getByText('جاري التحميل...')).toBeTruthy();
  });

  it('shows the error when it fails again right after the reload, and "try again" reloads', async () => {
    reloadForNewBuild(); // the reload that already happened
    reload.mockClear();
    const Sales = lazyScreen<object>(() => Promise.reject(gone()));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary lang="ar">
        <Suspense fallback={<p>جاري التحميل...</p>}>
          <Sales />
        </Suspense>
      </ErrorBoundary>
    );
    expect(await screen.findByText('حدث خطأ في هذه الشاشة')).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('leaves other screen errors to "try again" as before', async () => {
    let broken = true;
    function Screen() {
      if (broken) throw new Error('something else');
      return <p>screen works</p>;
    }
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary lang="ar">
        <Screen />
      </ErrorBoundary>
    );
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(screen.getByText('screen works')).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });
});
