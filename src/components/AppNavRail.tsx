import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  ChartColumn,
  ChefHat,
  CircleUser,
  Globe,
  LayoutDashboard,
  LogOut,
  Moon,
  Package,
  Receipt,
  ShoppingCart,
  Sun,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export type NavSection = 'dashboard' | 'pos' | 'sales' | 'shifts' | 'inventory' | 'purchases' | 'production' | 'invoices';

const SECTION_ICONS: Record<NavSection, LucideIcon> = {
  dashboard: LayoutDashboard,
  pos: ShoppingCart,
  sales: Receipt,
  shifts: Wallet,
  inventory: Package,
  purchases: Truck,
  production: ChefHat,
  invoices: ChartColumn,
};

export interface AppNavRailProps {
  brand: string;
  navLabel: string;
  /** Only the sections the signed-in user may open, in display order. */
  items: ReadonlyArray<readonly [NavSection, string]>;
  active: NavSection;
  onSelect: (section: NavSection) => void;
  userName: string;
  /** Role and permission count, as the old toolbar showed them. */
  userDetail: string;
  accountLabel: string;
  /** Whether the account menu offers the users screen (needs users.manage). */
  userOpensSettings: boolean;
  usersLabel: string;
  onUserClick: () => void;
  darkMode: boolean;
  themeLabel: string;
  onToggleDarkMode: () => void;
  langLabel: string;
  onToggleLang: () => void;
  logoutLabel: string;
  onLogout: () => void;
}

const ITEM_BASE =
  'flex flex-col items-center justify-center gap-1 rounded-xl px-1.5 text-center leading-tight transition-colors shrink-0 min-w-18 md:min-w-0 md:w-full';
const ITEM_IDLE =
  'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 dark:active:bg-slate-700';

/**
 * The app's navigation for the restaurant's touch till (owner, 2026-11-29):
 * a column of large icon buttons on the start side of the screen, replacing
 * the old top bar, so the till keeps its full height for products and cart.
 * Narrow screens get the same buttons as a row across the top.
 *
 * The user, theme, language and sign-out sit in one account menu at the
 * bottom (owner, 2026-11-29): four separate buttons did not fit the till's
 * height with the large font setting, and sign-out is now two taps away
 * from a stray touch.
 */
export function AppNavRail({
  brand,
  navLabel,
  items,
  active,
  onSelect,
  userName,
  userDetail,
  accountLabel,
  userOpensSettings,
  usersLabel,
  onUserClick,
  darkMode,
  themeLabel,
  onToggleDarkMode,
  langLabel,
  onToggleLang,
  logoutLabel,
  onLogout,
}: AppNavRailProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  // A tap anywhere else, or Escape, closes the menu.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !accountRef.current?.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const choose = (action: () => void) => () => {
    setMenuOpen(false);
    action();
  };

  return (
    <aside className="sticky top-0 z-30 flex items-stretch gap-1 overflow-x-auto bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 p-2 md:fixed md:inset-y-0 md:start-0 md:w-22 md:flex-col md:gap-1.5 md:overflow-x-hidden md:overflow-y-auto md:overscroll-contain md:border-b-0 md:border-e">
      <a
        href="#pos"
        onClick={(e) => {
          e.preventDefault();
          if (items.length > 0) onSelect(items[0][0]);
        }}
        className="shrink-0 self-center px-1 py-1 text-xs font-bold leading-tight text-center whitespace-nowrap text-emerald-700 dark:text-emerald-400 md:py-1"
      >
        {brand}
      </a>

      <nav aria-label={navLabel} className="flex gap-1 md:flex-col md:gap-1.5">
        {items.map(([key, label]) => {
          const Icon = SECTION_ICONS[key];
          const isActive = key === active;
          return (
            <button
              key={key}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelect(key)}
              className={`${ITEM_BASE} min-h-15 py-1.5 text-xs font-semibold ${
                isActive ? 'bg-emerald-600 text-white active:bg-emerald-700' : ITEM_IDLE
              }`}
            >
              <Icon className="w-6 h-6 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      <div
        ref={accountRef}
        className="flex shrink-0 md:mt-auto md:pt-1.5 md:border-t md:border-slate-200 md:dark:border-slate-800"
      >
        <button
          type="button"
          aria-expanded={menuOpen}
          aria-controls={menuId}
          title={`${userName} · ${userDetail}`}
          onClick={() => setMenuOpen((open) => !open)}
          className={`${ITEM_BASE} min-h-15 py-1.5 text-[11px] font-semibold ${
            menuOpen ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white' : ITEM_IDLE
          }`}
        >
          <CircleUser className="w-6 h-6 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <span className="block w-full min-w-0 truncate">{userName}</span>
        </button>

        {/* Fixed, so the rail's own scrolling never clips it: beside the rail
            on wide screens, under the top row on narrow ones. */}
        {menuOpen && (
          <div
            id={menuId}
            role="group"
            aria-label={accountLabel}
            className="fixed z-40 top-20 end-2 w-64 md:top-auto md:end-auto md:bottom-2 md:start-24 p-2 space-y-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-lg"
          >
            <div className="px-3 pt-1 pb-2 mb-1 border-b border-slate-200 dark:border-slate-800">
              <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">{userName}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{userDetail}</div>
            </div>
            {userOpensSettings && (
              <MenuItem icon={<Users className="w-5 h-5 shrink-0" aria-hidden="true" />} onClick={choose(onUserClick)}>
                {usersLabel}
              </MenuItem>
            )}
            <MenuItem
              icon={
                darkMode ? (
                  <Sun className="w-5 h-5 shrink-0" aria-hidden="true" />
                ) : (
                  <Moon className="w-5 h-5 shrink-0" aria-hidden="true" />
                )
              }
              onClick={choose(onToggleDarkMode)}
            >
              {themeLabel}
            </MenuItem>
            <MenuItem icon={<Globe className="w-5 h-5 shrink-0" aria-hidden="true" />} onClick={choose(onToggleLang)}>
              {langLabel}
            </MenuItem>
            <MenuItem
              danger
              icon={<LogOut className="w-5 h-5 shrink-0" aria-hidden="true" />}
              onClick={choose(onLogout)}
            >
              {logoutLabel}
            </MenuItem>
          </div>
        )}
      </div>
    </aside>
  );
}

function MenuItem({
  icon,
  onClick,
  danger = false,
  children,
}: {
  icon: ReactNode;
  onClick: () => void;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-3 min-h-12 px-3 rounded-xl text-sm font-medium text-start transition-colors ${
        danger
          ? 'text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 active:bg-red-100 dark:active:bg-red-950/60'
          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 dark:active:bg-slate-700'
      }`}
    >
      {icon}
      <span className="min-w-0 truncate">{children}</span>
    </button>
  );
}
