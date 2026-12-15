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
    brand: 'RahmaPoint',
    navLabel: 'Main navigation',
    items: [
      ['pos', 'POS Terminal'],
      ['sales', 'Sales'],
    ],
    active: 'sales',
    onSelect: vi.fn<(section: NavSection) => void>(),
    userName: 'Sara',
    userDetail: 'Cashier · 4',
    accountLabel: 'Account',
    userOpensSettings: false,
    usersLabel: 'Users & Permissions',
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

const openAccountMenu = () => {
  const toggle = screen.getByRole('button', { name: 'Sara' });
  fireEvent.click(toggle);
  return { toggle, menu: screen.getByRole('group', { name: 'Account' }) };
};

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
    fireEvent.click(screen.getByRole('link', { name: 'RahmaPoint' }));
    expect(props.onSelect).toHaveBeenLastCalledWith('pos');
  });
});

describe('account menu', () => {
  it('keeps sign-out, theme and language behind the user button until it is tapped', () => {
    renderRail();
    const toggle = screen.getByRole('button', { name: 'Sara' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('title')).toBe('Sara · Cashier · 4');
    expect(screen.queryByRole('button', { name: 'Logout' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dark Mode' })).toBeNull();

    const { menu } = openAccountMenu();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(within(menu).getByText('Cashier · 4')).toBeTruthy();
    expect(within(menu).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Dark Mode',
      'العربية',
      'Logout',
    ]);
  });

  it('runs the chosen action and closes', () => {
    const props = renderRail();
    fireEvent.click(within(openAccountMenu().menu).getByRole('button', { name: 'Dark Mode' }));
    expect(props.onToggleDarkMode).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('group', { name: 'Account' })).toBeNull();

    fireEvent.click(within(openAccountMenu().menu).getByRole('button', { name: 'العربية' }));
    expect(props.onToggleLang).toHaveBeenCalledTimes(1);

    fireEvent.click(within(openAccountMenu().menu).getByRole('button', { name: 'Logout' }));
    expect(props.onLogout).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('group', { name: 'Account' })).toBeNull();
  });

  it('offers the users screen only to someone who may manage users', () => {
    renderRail();
    expect(within(openAccountMenu().menu).queryByRole('button', { name: 'Users & Permissions' })).toBeNull();
  });

  it('opens the users screen for an administrator', () => {
    const props = renderRail({ userOpensSettings: true });
    fireEvent.click(within(openAccountMenu().menu).getByRole('button', { name: 'Users & Permissions' }));
    expect(props.onUserClick).toHaveBeenCalledTimes(1);
  });

  it('closes on a tap outside it, on Escape, and on a second tap of the user button', () => {
    renderRail();
    openAccountMenu();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Sales' }));
    expect(screen.queryByRole('group', { name: 'Account' })).toBeNull();

    openAccountMenu();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Account' })).toBeNull();

    const { toggle } = openAccountMenu();
    fireEvent.click(toggle);
    expect(screen.queryByRole('group', { name: 'Account' })).toBeNull();
  });

  it('stays open while tapping inside it', () => {
    renderRail();
    const { menu } = openAccountMenu();
    fireEvent.pointerDown(within(menu).getByText('Cashier · 4'));
    expect(screen.getByRole('group', { name: 'Account' })).toBeTruthy();
  });

  it('offers the light theme while the dark one is on', () => {
    renderRail({ darkMode: true, themeLabel: 'Light Mode' });
    expect(within(openAccountMenu().menu).getByRole('button', { name: 'Light Mode' })).toBeTruthy();
  });
});
