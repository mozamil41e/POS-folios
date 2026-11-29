// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppNavRail, type AppNavRailProps, type NavSection } from '../../src/components/AppNavRail.tsx';
// Imported for its afterEach(cleanup): Vitest globals are off.
import './fixtures.ts';

// The side navigation of the till (owner, 2026-11-29). Which sections a user
// may open is decided in App.tsx from the permissions, as before; the rail
// shows exactly the list it is given.
function renderRail(overrides: Partial<AppNavRailProps> = {}) {
  const props: AppNavRailProps = {
    brand: 'Mizan POS',
    navLabel: 'Main navigation',
    items: [
      ['pos', 'POS Terminal'],
      ['sales', 'Sales'],
    ],
    active: 'sales',
    onSelect: vi.fn<(section: NavSection) => void>(),
    userName: 'Sara',
    userTitle: 'Sara · Cashier · 4',
    userOpensSettings: false,
    onUserClick: vi.fn<() => void>(),
    darkMode: false,
    themeLabel: 'Dark Mode',
    onToggleDarkMode: vi.fn<() => void>(),
    langLabel: 'العربية',
    onToggleLang: vi.fn<() => void>(),
    logoutLabel: 'Logout',
    onLogout: vi.fn<() => void>(),
    ...overrides,
  };
  render(<AppNavRail {...props} />);
  return props;
}

describe('side navigation', () => {
  it('shows only the sections it is given and marks the open one', () => {
    renderRail();
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    const buttons = within(nav).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['POS Terminal', 'Sales']);
    expect(within(nav).getByRole('button', { name: 'Sales' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('button', { name: 'POS Terminal' }).hasAttribute('aria-current')).toBe(false);
    expect(within(nav).queryByRole('button', { name: 'Inventory' })).toBeNull();
  });

  it('opens a section when tapped, and the first one from the name', () => {
    const props = renderRail();
    fireEvent.click(screen.getByRole('button', { name: 'POS Terminal' }));
    expect(props.onSelect).toHaveBeenLastCalledWith('pos');
    fireEvent.click(screen.getByRole('button', { name: 'Sales' }));
    expect(props.onSelect).toHaveBeenLastCalledWith('sales');
    fireEvent.click(screen.getByRole('link', { name: 'Mizan POS' }));
    expect(props.onSelect).toHaveBeenLastCalledWith('pos');
  });

  it('keeps the theme, language, sign-out and user controls of the old top bar', () => {
    const props = renderRail();
    fireEvent.click(screen.getByRole('button', { name: 'Dark Mode' }));
    expect(props.onToggleDarkMode).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'العربية' }));
    expect(props.onToggleLang).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Logout' }));
    expect(props.onLogout).toHaveBeenCalledTimes(1);
    const user = screen.getByRole('button', { name: /Sara/ });
    expect(user.getAttribute('title')).toBe('Sara · Cashier · 4');
    fireEvent.click(user);
    expect(props.onUserClick).toHaveBeenCalledTimes(1);
  });

  it('offers the light theme while the dark one is on', () => {
    renderRail({ darkMode: true, themeLabel: 'Light Mode' });
    expect(screen.getByRole('button', { name: 'Light Mode' })).toBeTruthy();
  });
});
