// The light/dark choice is remembered by each device (owner, 2026-11-28): the
// SUNMI till stays dark while an office computer can stay light. It is a
// display preference only, so it lives in the browser, not on the server.
export const THEME_STORAGE_KEY = 'mizan.theme';

/** The choice this browser saved, light when none was saved or storage is blocked. */
export function readStoredDarkMode(): boolean {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
  } catch {
    return false;
  }
}

/** Saves the choice; a browser that refuses storage simply forgets it. */
export function storeDarkMode(dark: boolean): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, dark ? 'dark' : 'light');
  } catch {
    // Private mode or storage disabled: the theme still works for this visit.
  }
}
