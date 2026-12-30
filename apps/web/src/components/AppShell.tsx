import { useState, type ReactNode } from 'react';

export const TABS = ['onus', 'pon-status', 'topology', 'unconfigured', 'duplicates', 'olts', 'logs'] as const;
export type ActiveTab = (typeof TABS)[number];

interface AppShellProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  downPonCount: number;
  unconfiguredCount: number;
  children: ReactNode;
}

function NavIcon({ id }: { id: ActiveTab }) {
  if (id === 'onus') {
    return (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <rect x="2.5" y="4" width="15" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.6" />
        <rect x="2.5" y="11" width="15" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="5.8" cy="6.5" r="1" fill="currentColor" />
        <circle cx="5.8" cy="13.5" r="1" fill="currentColor" />
        <line x1="9" y1="6.5" x2="14.5" y2="6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="9" y1="13.5" x2="14.5" y2="13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === 'unconfigured') {
    return (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <rect x="2.5" y="10" width="15" height="6.5" rx="1.2" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="5.8" cy="13.25" r="1" fill="currentColor" />
        <path d="M10 2.5V7.5M7.5 5H12.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === 'pon-status') {
    return (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path
          d="M2.5 11H5.8L8 5.2L11.6 15L14 9.5L15.4 11H17.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (id === 'topology') {
    return (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <rect x="7" y="2.5" width="6" height="4" rx="1" stroke="currentColor" strokeWidth="1.6" />
        <path
          d="M10 6.5V10.5M4.5 10.5H15.5M4.5 10.5V13.5M10 10.5V13.5M15.5 10.5V13.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <rect x="2.5" y="13.5" width="4" height="4" rx="0.9" stroke="currentColor" strokeWidth="1.5" />
        <rect x="8" y="13.5" width="4" height="4" rx="0.9" stroke="currentColor" strokeWidth="1.5" />
        <rect x="13.5" y="13.5" width="4" height="4" rx="0.9" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    );
  }
  if (id === 'duplicates') {
    return (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <rect x="6.5" y="6.5" width="10.5" height="10.5" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
        <path
          d="M13.5 4.2V3.8C13.5 3 12.8 2.5 12 2.5H4C3.2 2.5 2.5 3.2 2.5 4V12C2.5 12.8 3.2 13.5 4 13.5H4.4"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (id === 'olts') {
    return (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <rect x="3" y="3" width="6" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.6" />
        <rect x="11" y="3" width="6" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.6" />
        <rect x="3" y="11" width="6" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.6" />
        <rect x="11" y="11" width="6" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  }
  return (
    <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M5 3.5H13.5L16.5 6.5V16.5C16.5 17 16.1 17.5 15.5 17.5H5C4.4 17.5 4 17 4 16.5V4.5C4 4 4.4 3.5 5 3.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <line x1="7" y1="10" x2="13.5" y2="10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="7" y1="13.5" x2="11.5" y2="13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Pages that are a second view of another menu entry. */
const PARENT_TAB: Partial<Record<ActiveTab, ActiveTab>> = { topology: 'pon-status', logs: 'olts' };

export function AppShell({
  activeTab,
  onSelectTab,
  theme,
  onToggleTheme,
  downPonCount,
  unconfiguredCount,
  children
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('nms-olt-sidebar') === 'collapsed');

  const toggleCollapsed = () => {
    localStorage.setItem('nms-olt-sidebar', collapsed ? 'open' : 'collapsed');
    setCollapsed(!collapsed);
  };

  // Only things that need action get a badge.
  const navItems: { id: ActiveTab; label: string; badge?: { count: number; tone: 'crit' | 'warn'; hint: string } }[] = [
    { id: 'onus', label: 'Data ONU' },
    { id: 'pon-status', label: 'Status PON', badge: { count: downPonCount, tone: 'crit', hint: 'port PON mati' } },
    {
      id: 'unconfigured',
      label: 'Modem Baru',
      badge: { count: unconfiguredCount, tone: 'warn', hint: 'modem belum terkonfigurasi' }
    },
    { id: 'duplicates', label: 'Duplikat' },
    { id: 'olts', label: 'Daftar OLT' }
  ];
  const current = PARENT_TAB[activeTab] ?? activeTab;

  const badgeFor = (item: (typeof navItems)[number]) =>
    item.badge && item.badge.count > 0 ? (
      <span
        className="min-w-[20px] h-5 px-1.5 inline-flex items-center justify-center rounded-full text-[11px] font-semibold tabular-nums"
        style={{
          backgroundColor: `var(--badge-${item.badge.tone}-bg)`,
          color: `var(--badge-${item.badge.tone}-fg)`
        }}
        title={`${item.badge.count} ${item.badge.hint}`}
      >
        {item.badge.count}
      </span>
    ) : null;

  const themeLabel = theme === 'light' ? 'Mode gelap' : 'Mode terang';
  const themeIcon = (
    <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {theme === 'light' ? (
        <path d="M16.5 11.8A7 7 0 0 1 8.2 3.5a7 7 0 1 0 8.3 8.3Z" />
      ) : (
        <>
          <circle cx="10" cy="10" r="3.2" />
          <path d="M10 2.5v1.7M10 15.8v1.7M2.5 10h1.7M15.8 10h1.7M4.7 4.7l1.2 1.2M14.1 14.1l1.2 1.2M15.3 4.7l-1.2 1.2M5.9 14.1l-1.2 1.2" />
        </>
      )}
    </svg>
  );

  return (
    <div className="min-h-screen lg:flex">
      <a
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:px-3 focus:py-2 focus:rounded focus:font-semibold"
        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text-on)' }}
      >
        Lewati ke konten utama
      </a>

      <aside
        className={`hidden lg:flex flex-col shrink-0 sticky top-0 h-screen border-r p-3 ${collapsed ? 'w-[68px]' : 'w-[208px]'}`}
        style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="h-11 px-3 mb-3 flex items-center font-bold whitespace-nowrap">
          {collapsed ? 'P' : 'Passnet NMS'}
        </div>
        <nav aria-label="Navigasi utama" className="space-y-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className="nav-item relative"
              onClick={() => onSelectTab(item.id)}
              aria-current={current === item.id ? 'page' : undefined}
              aria-label={collapsed ? item.label : undefined}
              title={collapsed ? item.label : undefined}
            >
              <NavIcon id={item.id} />
              {!collapsed && <span className="flex-1 text-left">{item.label}</span>}
              {collapsed ? (
                <span className="absolute top-0 right-0">{badgeFor(item)}</span>
              ) : (
                badgeFor(item)
              )}
            </button>
          ))}
        </nav>
        <div className="mt-auto space-y-1">
          <button type="button" className="nav-item" onClick={onToggleTheme} aria-label={themeLabel} title={themeLabel}>
            {themeIcon}
            {!collapsed && themeLabel}
          </button>
          <button
            type="button"
            className="nav-item"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Lebarkan menu' : 'Ciutkan menu'}
            title={collapsed ? 'Lebarkan menu' : 'Ciutkan menu'}
          >
            <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
              <path d={collapsed ? 'M7.5 3.5v13M11 8l2 2-2 2' : 'M7.5 3.5v13M13 8l-2 2 2 2'} />
            </svg>
            {!collapsed && 'Ciutkan menu'}
          </button>
        </div>
      </aside>

      <header
        className="lg:hidden h-13 px-4 flex items-center justify-between border-b"
        style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
      >
        <span className="font-bold">Passnet NMS</span>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={themeLabel}
          className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center -mr-2"
        >
          {themeIcon}
        </button>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 min-w-0 max-w-[1500px] w-full mx-auto px-4 sm:px-7 pt-5 pb-24 lg:py-7 outline-none"
      >
        {children}
      </main>

      <nav
        aria-label="Navigasi utama"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 grid grid-cols-5 border-t"
        style={{
          backgroundColor: 'var(--bg-sidebar)',
          borderColor: 'var(--border-subtle)',
          paddingBottom: 'env(safe-area-inset-bottom)'
        }}
      >
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            aria-current={current === item.id ? 'page' : undefined}
            className="relative min-h-[58px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium"
            style={{ color: current === item.id ? 'var(--accent-link)' : 'var(--text-secondary)' }}
          >
            <NavIcon id={item.id} />
            {item.label}
            <span className="absolute top-1 left-1/2 ml-1.5">{badgeFor(item)}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
