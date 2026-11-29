import type { ReactNode } from 'react';
import {
  ChartColumn,
  Globe,
  LogOut,
  Moon,
  Package,
  Receipt,
  ShoppingCart,
  Sun,
  Truck,
  User,
  type LucideIcon,
} from 'lucide-react';

export type NavSection = 'pos' | 'sales' | 'inventory' | 'purchases' | 'invoices';

const SECTION_ICONS: Record<NavSection, LucideIcon> = {
  pos: ShoppingCart,
  sales: Receipt,
  inventory: Package,
  purchases: Truck,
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
  /** Shown on long press / hover: name, role and permission count, as the old toolbar showed them. */
  userTitle: string;
  /** Whether tapping the user opens the users screen (needs users.manage). */
  userOpensSettings: boolean;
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
 */
export function AppNavRail({
  brand,
  navLabel,
  items,
  active,
  onSelect,
  userName,
  userTitle,
  userOpensSettings,
  onUserClick,
  darkMode,
  themeLabel,
  onToggleDarkMode,
  langLabel,
  onToggleLang,
  logoutLabel,
  onLogout,
}: AppNavRailProps) {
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

      <div className="flex gap-1 md:mt-auto md:flex-col md:gap-0.5 md:pt-1.5 md:border-t md:border-slate-200 md:dark:border-slate-800">
        <RailControl
          title={userTitle}
          onClick={onUserClick}
          className={userOpensSettings ? ITEM_IDLE : 'text-slate-600 dark:text-slate-300 cursor-default'}
          icon={<User className="w-5 h-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />}
        >
          <span className="block max-w-full truncate font-semibold">{userName}</span>
        </RailControl>
        <RailControl
          onClick={onToggleDarkMode}
          className={ITEM_IDLE}
          icon={
            darkMode ? (
              <Sun className="w-5 h-5 shrink-0" aria-hidden="true" />
            ) : (
              <Moon className="w-5 h-5 shrink-0" aria-hidden="true" />
            )
          }
        >
          {themeLabel}
        </RailControl>
        <RailControl
          onClick={onToggleLang}
          className={ITEM_IDLE}
          icon={<Globe className="w-5 h-5 shrink-0" aria-hidden="true" />}
        >
          {langLabel}
        </RailControl>
        <RailControl
          onClick={onLogout}
          className="text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 active:bg-red-100 dark:active:bg-red-950/60"
          icon={<LogOut className="w-5 h-5 shrink-0" aria-hidden="true" />}
        >
          {logoutLabel}
        </RailControl>
      </div>
    </aside>
  );
}

function RailControl({
  title,
  onClick,
  className,
  icon,
  children,
}: {
  title?: string;
  onClick: () => void;
  className: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`${ITEM_BASE} min-h-12 py-1 text-[11px] font-medium ${className}`}
    >
      {icon}
      <span className="block w-full min-w-0">{children}</span>
    </button>
  );
}
