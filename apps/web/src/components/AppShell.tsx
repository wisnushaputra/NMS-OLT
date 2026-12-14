import { useEffect, useState, type ReactNode } from 'react';

export type ActiveTab = 'onus' | 'pon-status' | 'topology' | 'duplicates' | 'olts' | 'logs';

interface AppShellProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  oltCount: number;
  downPonCount: number;
  duplicateCount: number;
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

export function AppShell({
  activeTab,
  onSelectTab,
  theme,
  onToggleTheme,
  oltCount,
  downPonCount,
  duplicateCount,
  children
}: AppShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    count?: number;
    alertCount?: number;
    warnCount?: number;
  }> = [
    { id: 'onus', label: 'Data ONU' },
    { id: 'pon-status', label: 'Status OLT & PON', alertCount: downPonCount },
    { id: 'topology', label: 'Topologi OLT' },
    { id: 'duplicates', label: 'Duplikat', warnCount: duplicateCount },
    { id: 'olts', label: 'Daftar OLT', count: oltCount },
    { id: 'logs', label: 'Log Sync' }
  ];

  const handleSelectNav = (id: ActiveTab) => {
    onSelectTab(id);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = (isMobile: boolean) => (
    <div className="h-full flex flex-col justify-between">
      <div>
        {/* Brand Block */}
        <div
          className="h-14 px-4 flex items-center justify-between border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--accent-soft-bg)',
                color: 'var(--accent-link)',
                border: '1px solid var(--accent-soft-border)'
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
                <ellipse cx="12" cy="12" rx="4.2" ry="9" stroke="currentColor" strokeWidth="1.5" />
                <line x1="3.5" y1="9" x2="20.5" y2="9" stroke="currentColor" strokeWidth="1.5" />
                <line x1="3.5" y1="15" x2="20.5" y2="15" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </span>
            <div className="min-w-0 leading-tight">
              <span className="font-bold text-sm tracking-wide block">PASSNET</span>
              <span
                className="text-[11px] font-semibold tracking-wider block"
                style={{ color: 'var(--accent-link)' }}
              >
                NMS
              </span>
            </div>
          </div>

          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Tutup menu navigasi"
              className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded border"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M4 4L12 12M12 4L4 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav aria-label="Navigasi utama" className="p-3 space-y-1">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className="w-full min-h-[42px] px-3 py-2 rounded-md text-sm font-medium flex items-center justify-between gap-2 transition-colors border"
                style={
                  isActive
                    ? {
                        backgroundColor: 'var(--accent-soft-bg)',
                        color: 'var(--text-primary)',
                        borderColor: 'var(--accent-soft-border)'
                      }
                    : {
                        backgroundColor: 'transparent',
                        color: 'var(--text-secondary)',
                        borderColor: 'transparent'
                      }
                }
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span style={{ color: isActive ? 'var(--accent-link)' : 'inherit' }}>
                    <NavIcon id={item.id} />
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>

                {item.alertCount !== undefined && item.alertCount > 0 && (
                  <span
                    className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold font-mono-telemetry border"
                    style={{
                      backgroundColor: 'var(--badge-crit-bg)',
                      color: 'var(--badge-crit-fg)',
                      borderColor: 'var(--badge-crit-border)'
                    }}
                    title={`${item.alertCount} PON Mati`}
                  >
                    {item.alertCount}
                  </span>
                )}

                {item.warnCount !== undefined && item.warnCount > 0 && (
                  <span
                    className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold font-mono-telemetry border"
                    style={{
                      backgroundColor: 'var(--badge-warn-bg)',
                      color: 'var(--badge-warn-fg)',
                      borderColor: 'var(--badge-warn-border)'
                    }}
                    title={`${item.warnCount} grup duplikat`}
                  >
                    {item.warnCount}
                  </span>
                )}

                {item.count !== undefined && (
                  <span
                    className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-semibold font-mono-telemetry"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-secondary)'
                    }}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Sidebar Footer */}
      <div
        className="p-4 border-t text-[11px] space-y-0.5"
        style={{
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)'
        }}
      >
        <div className="font-semibold">Passnet NMS v1.0.0</div>
        <div>Read-Only (SNMPv2c RO + Telnet)</div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:px-3 focus:py-2 focus:rounded focus:font-semibold"
        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text-on)' }}
      >
        Lewati ke konten utama
      </a>

      {/* Desktop Left Sidebar */}
      {!sidebarCollapsed && (
        <aside
          aria-label="Sidebar navigasi"
          className="hidden lg:block w-[232px] shrink-0 border-r sticky top-0 h-screen"
          style={{
            backgroundColor: 'var(--bg-sidebar)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          {renderSidebarContent(false)}
        </aside>
      )}

      {/* Mobile Slide-over Sidebar */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          style={{ backgroundColor: 'rgba(10, 14, 22, 0.6)' }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside
            aria-label="Sidebar navigasi mobile"
            className="w-[260px] max-w-[82vw] h-full border-r shadow-xl"
            style={{
              backgroundColor: 'var(--bg-sidebar)',
              borderColor: 'var(--border-subtle)'
            }}
          >
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Right Workspace Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          className="h-14 border-b sticky top-0 z-30 px-4 sm:px-6 flex items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--bg-sidebar)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth >= 1024) {
                  setSidebarCollapsed((prev) => !prev);
                } else {
                  setMobileMenuOpen((prev) => !prev);
                }
              }}
              aria-label="Toggle menu navigasi"
              className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-md border"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)'
              }}
            >
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                <line x1="2.5" y1="4.5" x2="15.5" y2="4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <line x1="2.5" y1="9" x2="15.5" y2="9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <line x1="2.5" y1="13.5" x2="15.5" y2="13.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>

            <span className="lg:hidden font-bold text-sm tracking-wide truncate">
              PASSNET NMS
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectTab('pon-status')}
              aria-label={
                downPonCount > 0
                  ? `${downPonCount} port PON mati, buka Status OLT & PON`
                  : 'Buka Status OLT & PON'
              }
              title={downPonCount > 0 ? `${downPonCount} PON Mati` : 'Status OLT & PON'}
              className="relative min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-md border"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)'
              }}
            >
              <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path
                  d="M15 7.5C15 4.7 12.8 2.5 10 2.5C7.2 2.5 5 4.7 5 7.5C5 12 3 13.8 3 13.8H17C17 13.8 15 12 15 7.5Z"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <path d="M8.5 16.5C8.9 17.2 9.4 17.5 10 17.5C10.6 17.5 11.1 17.2 11.5 16.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              {downPonCount > 0 && (
                <span
                  className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center border"
                  style={{
                    backgroundColor: 'var(--badge-crit-bg)',
                    color: 'var(--badge-crit-fg)',
                    borderColor: 'var(--badge-crit-border)'
                  }}
                >
                  {downPonCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'light' ? 'Aktifkan mode gelap' : 'Aktifkan mode terang'}
              className="min-h-[40px] px-3 py-1.5 rounded-md text-xs font-semibold border inline-flex items-center gap-1.5"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                borderColor: 'var(--border-subtle)'
              }}
            >
              {theme === 'light' ? 'Mode Gelap' : 'Mode Terang'}
            </button>

            <div
              className="hidden sm:flex items-center gap-2 pl-2 border-l"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <span
                className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-text-on)'
                }}
              >
                NOC
              </span>
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Read-Only
              </span>
            </div>
          </div>
        </header>

        <main id="main-content" className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-5">
          {children}
        </main>
      </div>
    </div>
  );
}
