import type { OltSummary } from '@nms-olt/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from './api/client';
import { AppShell, TABS, type ActiveTab } from './components/AppShell';
import { ToastViewport, type ToastInput, type ToastItem } from './components/ToastViewport';
import { ViewSwitch } from './components/ui';
import { DuplicatesPage } from './pages/DuplicatesPage';
import { OltManagementPage } from './pages/OltManagementPage';
import { OltPonStatusPage } from './pages/OltPonStatusPage';
import { OnuDashboardPage, type OnuPresetFilter } from './pages/OnuDashboardPage';
import { SyncLogsPage } from './pages/SyncLogsPage';
import { UnconfiguredPage } from './pages/UnconfiguredPage';
import { TopologyPage } from './pages/TopologyPage';

/** The open page lives in the URL, so reload, back and shared links work. */
function tabFromUrl(): ActiveTab {
  const id = window.location.hash.slice(1) as ActiveTab;
  return TABS.includes(id) ? id : 'onus';
}

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>(tabFromUrl);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('nms-olt-theme-v2');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [olts, setOlts] = useState<OltSummary[]>([]);
  const [oltsLoading, setOltsLoading] = useState(true);
  const [oltsError, setOltsError] = useState<string | null>(null);
  const [seedingSimulator, setSeedingSimulator] = useState(false);
  const [dataRevision, setDataRevision] = useState(0);
  const [downPonCount, setDownPonCount] = useState(0);
  const [unconfiguredCount, setUnconfiguredCount] = useState(0);
  const [onuPresetFilter, setOnuPresetFilter] = useState<OnuPresetFilter | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimersRef = useRef<Map<number, number>>(new Map());
  const nextToastIdRef = useRef(1);

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (input: ToastInput) => {
      const id = nextToastIdRef.current;
      nextToastIdRef.current += 1;
      setToasts((prev) => [...prev.slice(-2), { ...input, id }]);

      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => {
    return () => {
      for (const timer of toastTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      toastTimersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('nms-olt-theme-v2', theme);
  }, [theme]);

  const refreshOlts = useCallback(async () => {
    setOltsLoading(true);
    setOltsError(null);
    try {
      const [oltRes, ponRes, newRes] = await Promise.all([
        apiClient.listOlts(),
        apiClient.getOltPonStatus().catch(() => null),
        apiClient.listUnconfiguredOnus().catch(() => null)
      ]);
      setOlts(oltRes.items);
      if (ponRes) {
        setDownPonCount(ponRes.summary.downPons);
      }
      if (newRes) {
        setUnconfiguredCount(newRes.items.length);
      }
    } catch (err) {
      setOltsError((err as Error).message);
    } finally {
      setOltsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshOlts();
  }, [refreshOlts]);

  // Keep counts and sync times current while the page stays open.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) void refreshOlts();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [refreshOlts]);

  useEffect(() => {
    const onHashChange = () => setActiveTab(tabFromUrl());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const goTo = (tab: ActiveTab, preset: OnuPresetFilter | null = null) => {
    setOnuPresetFilter(preset);
    setActiveTab(tab);
    if (tabFromUrl() !== tab) window.location.hash = tab;
    window.scrollTo({ top: 0 });
  };

  const handleSeedSimulator = async () => {
    setSeedingSimulator(true);
    try {
      await apiClient.seedMockOlts();
      await refreshOlts();
      setDataRevision((r) => r + 1);
    } finally {
      setSeedingSimulator(false);
    }
  };

  const inspectPonOnus = (oltId: number, ponKey: string) =>
    goTo('onus', { oltId, search: `${ponKey}:`, nonce: Date.now() });

  const inspectOnu = (oltId: number, onuKey: string) =>
    goTo('onus', { oltId, search: onuKey, openOnuKey: onuKey, nonce: Date.now() });

  const noOltActions = {
    onGoToOlts: () => goTo('olts'),
    onSeedSimulator: handleSeedSimulator,
    seedingSimulator
  };

  const ponViews = (
    <ViewSwitch<ActiveTab>
      label="Tampilan status PON"
      value={activeTab}
      onChange={goTo}
      items={[
        { id: 'pon-status', label: 'Daftar' },
        { id: 'topology', label: 'Topologi' }
      ]}
    />
  );
  const oltViews = (
    <ViewSwitch<ActiveTab>
      label="Tampilan OLT"
      value={activeTab}
      onChange={goTo}
      items={[
        { id: 'olts', label: 'OLT' },
        { id: 'logs', label: 'Riwayat sync' }
      ]}
    />
  );

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={goTo}
      theme={theme}
      onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
      downPonCount={downPonCount}
      unconfiguredCount={unconfiguredCount}
    >
      {activeTab === 'onus' && (
        <OnuDashboardPage
          key={onuPresetFilter?.nonce ?? 'onus'}
          olts={olts}
          dataRevision={dataRevision}
          presetFilter={onuPresetFilter}
          onNotify={pushToast}
          {...noOltActions}
        />
      )}

      {activeTab === 'unconfigured' && (
        <UnconfiguredPage
          onCountChange={setUnconfiguredCount}
          onInspectOnu={inspectOnu}
          onGoToOlts={() => goTo('olts')}
          onNotify={pushToast}
        />
      )}

      {activeTab === 'pon-status' && (
        <OltPonStatusPage
          olts={olts}
          dataRevision={dataRevision}
          viewSwitch={ponViews}
          onInspectPonOnus={inspectPonOnus}
          onSyncedOlt={refreshOlts}
          onNotify={pushToast}
          {...noOltActions}
        />
      )}

      {activeTab === 'topology' && (
        <TopologyPage
          olts={olts}
          oltsLoading={oltsLoading}
          dataRevision={dataRevision}
          viewSwitch={ponViews}
          onInspectPonOnus={inspectPonOnus}
          onInspectOnu={inspectOnu}
          {...noOltActions}
        />
      )}

      {activeTab === 'duplicates' && (
        <DuplicatesPage olts={olts} dataRevision={dataRevision} onInspectOnu={inspectOnu} {...noOltActions} />
      )}

      {activeTab === 'olts' && (
        <OltManagementPage
          olts={olts}
          loading={oltsLoading}
          error={oltsError}
          viewSwitch={oltViews}
          onRefreshOlts={refreshOlts}
          onSeedSimulator={handleSeedSimulator}
          seedingSimulator={seedingSimulator}
          onNotify={pushToast}
        />
      )}

      {activeTab === 'logs' && <SyncLogsPage olts={olts} viewSwitch={oltViews} />}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </AppShell>
  );
}
