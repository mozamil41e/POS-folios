import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/**
 * A page left open across a deploy (2026-11-30): the screens load on demand
 * (R4.2), and the deploy deleted the previous build's files, so opening a
 * screen fails until the page is reloaded. The page reloads itself once to
 * take the new build; a second failure within a minute is real and shown.
 */

/** What the browsers say when a screen's file cannot be loaded (Chrome, Firefox, Safari, Vite's CSS preload). */
const MISSING_FILE =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i;

export function isMissingBuildFile(error: unknown): boolean {
  return error instanceof Error && MISSING_FILE.test(error.message);
}

const RELOADED_AT = 'mizan:reloaded-for-new-build';
const RELOAD_GAP_MS = 60_000;

/** The page's reload; tests replace it (jsdom cannot reload). */
export const page = { reload: (): void => window.location.reload() };

/** Reloads to take the new build, at most once a minute; false when it already did. */
export function reloadForNewBuild(now = Date.now()): boolean {
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(RELOADED_AT)) || 0;
  } catch {
    // Storage unavailable (private mode): reload anyway, the gap cannot be kept.
  }
  if (now - last < RELOAD_GAP_MS) return false;
  try {
    sessionStorage.setItem(RELOADED_AT, String(now));
  } catch {
    // As above.
  }
  page.reload();
  return true;
}

/** React.lazy for a screen, reloading into the new build when its file is gone. */
export function lazyScreen<P extends object>(load: () => Promise<ComponentType<P>>): LazyExoticComponent<ComponentType<P>> {
  return lazy(async () => {
    try {
      return { default: await load() };
    } catch (error) {
      // The page is reloading: keep the loading state until it does.
      if (isMissingBuildFile(error) && reloadForNewBuild()) return new Promise<never>(() => {});
      throw error;
    }
  });
}
