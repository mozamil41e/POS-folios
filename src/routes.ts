import { hasAnyPermission, hasPermission } from '../shared/permissions';
import type { AuthUser } from '../shared/types';
import type { NavSection } from './components/AppNavRail';
import type { ReportsSettingsSubTab } from './features/settings/InvoicesSettingsView';

/**
 * One link per screen (R4.2, owner 2026-11-30: short English paths). The
 * public invoice page keeps /i/<uuid>, so printed QR codes still open.
 * Who may open a screen is decided here, by the same permissions as the
 * side navigation; the server still checks every request.
 */
export interface ScreenRoute {
  path: string;
  section: NavSection;
  /** The tab of "Reports & Settings" this path opens. */
  tab?: ReportsSettingsSubTab;
  allowed: (user: AuthUser) => boolean;
}

export const SCREEN_ROUTES: readonly ScreenRoute[] = [
  // First, so it opens after signing in for everyone who reads the reports
  // (owner's option 1a, 2026-12-06); the cashier still starts at the till.
  { path: '/dashboard', section: 'dashboard', allowed: (u) => hasPermission(u, 'reports.view') },
  { path: '/pos', section: 'pos', allowed: (u) => hasPermission(u, 'pos.access') },
  { path: '/sales', section: 'sales', allowed: (u) => hasAnyPermission(u, ['sales.view', 'sales.return', 'customers.manage']) },
  // The drawer's shifts, reviewed by the manager (owner, 2026-12-16); the till opens and closes them.
  { path: '/shifts', section: 'shifts', allowed: (u) => hasPermission(u, 'shifts.manage') },
  {
    path: '/inventory',
    section: 'inventory',
    allowed: (u) => hasAnyPermission(u, ['inventory.view', 'inventory.manage', 'inventory.adjust']),
  },
  { path: '/purchases', section: 'purchases', allowed: (u) => hasAnyPermission(u, ['purchases.view', 'purchases.manage']) },
  // Batches and recipes of prepared products (owner, 2026-12-13, stage B, decision 3a).
  { path: '/production', section: 'production', allowed: (u) => hasPermission(u, 'production.manage') },
  { path: '/reports', section: 'invoices', tab: 'reports', allowed: (u) => hasPermission(u, 'reports.view') },
  { path: '/settings', section: 'invoices', tab: 'settings', allowed: (u) => hasPermission(u, 'settings.manage') },
  { path: '/users', section: 'invoices', tab: 'users', allowed: (u) => hasPermission(u, 'users.manage') },
  { path: '/audit', section: 'invoices', tab: 'audit', allowed: (u) => hasPermission(u, 'audit.view') },
];

/** The screen a path opens, if it is one of ours (a trailing slash is fine). */
export function routeFor(pathname: string): ScreenRoute | undefined {
  const path = pathname.replace(/\/+$/, '') || '/';
  return SCREEN_ROUTES.find((r) => r.path === path);
}

/** The screens this user may open, in navigation order. */
export const allowedRoutes = (user: AuthUser): ScreenRoute[] => SCREEN_ROUTES.filter((r) => r.allowed(user));

/** The sections of the side navigation this user may open, in order (one per section, R4.6e). */
export const allowedSections = (user: AuthUser): NavSection[] => [...new Set(allowedRoutes(user).map((r) => r.section))];

/** Where a section starts for this user: its first screen they may open. */
export function pathForSection(user: AuthUser, section: NavSection): string | undefined {
  return allowedRoutes(user).find((r) => r.section === section)?.path;
}

export const pathForTab = (tab: ReportsSettingsSubTab): string => SCREEN_ROUTES.find((r) => r.tab === tab)?.path ?? '/reports';
