import type { OltSummary } from '@nms-olt/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from './api/client';
import { AppShell, type ActiveTab } from './components/AppShell';
import { ToastViewport, type ToastInput, type ToastItem } from './components/ToastViewport';
import { DuplicatesPage } from './pages/DuplicatesPage';
import { OltManagementPage } from './pages/OltManagementPage';
import { OltPonStatusPage } from './pages/OltPonStatusPage';
import { OnuDashboardPage, type OnuPresetFilter } from './pages/OnuDashboardPage';
import { SyncLogsPage } from './pages/SyncLogsPage';
import { TopologyPage } from './pages/TopologyPage';

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('onus');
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
  const [duplicateCount, setDuplicateCount] = useState(0);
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
      const [oltRes, ponRes, dupRes] = await Promise.all([
        apiClient.listOlts(),
        apiClient.getOltPonStatus().catch(() => null),
        apiClient.getDuplicates({ page: 1, pageSize: 1 }).catch(() => null)
      ]);
      setOlts(oltRes.items);
      if (ponRes) {
        setDownPonCount(ponRes.summary.downPons);
      }
      if (dupRes) {
        setDuplicateCount(dupRes.summary.totalGroups);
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

  const handleInspectPonOnus = (oltId: number, ponKey: string) => {
    setOnuPresetFilter({
      oltId,
      search: `${ponKey}:`,
      nonce: Date.now()
    });
    setActiveTab('onus');
  };

  const handleInspectOnu = (oltId: number, onuKey: string) => {
    setOnuPresetFilter({
      oltId,
      search: onuKey,
      nonce: Date.now()
    });
    setActiveTab('onus');
  };

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      theme={theme}
      onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
      oltCount={olts.length}
      downPonCount={downPonCount}
      duplicateCount={duplicateCount}
    >
      {activeTab === 'onus' && (
        <OnuDashboardPage
          olts={olts}
          dataRevision={dataRevision}
          presetFilter={onuPresetFilter}
          onGoToOlts={() => setActiveTab('olts')}
          onSeedSimulator={handleSeedSimulator}
          seedingSimulator={seedingSimulator}
          onNotify={pushToast}
        />
      )}

      {activeTab === 'pon-status' && (
        <OltPonStatusPage
          olts={olts}
          dataRevision={dataRevision}
          onInspectPonOnus={handleInspectPonOnus}
          onGoToOlts={() => setActiveTab('olts')}
          onSeedSimulator={handleSeedSimulator}
          seedingSimulator={seedingSimulator}
          onSyncedOlt={refreshOlts}
          onNotify={pushToast}
        />
      )}

      {activeTab === 'topology' && (
        <TopologyPage
          olts={olts}
          dataRevision={dataRevision}
          onInspectPonOnus={handleInspectPonOnus}
          onInspectOnu={handleInspectOnu}
          onGoToOlts={() => setActiveTab('olts')}
          onSeedSimulator={handleSeedSimulator}
          seedingSimulator={seedingSimulator}
          onSyncedOlt={refreshOlts}
          onNotify={pushToast}
        />
      )}

      {activeTab === 'duplicates' && (
        <DuplicatesPage
          olts={olts}
          dataRevision={dataRevision}
          onInspectOnu={handleInspectOnu}
          onGoToOlts={() => setActiveTab('olts')}
          onSeedSimulator={handleSeedSimulator}
          seedingSimulator={seedingSimulator}
        />
      )}

      {activeTab === 'olts' && (
        <OltManagementPage
          olts={olts}
          loading={oltsLoading}
          error={oltsError}
          onRefreshOlts={refreshOlts}
          onSeedSimulator={handleSeedSimulator}
          seedingSimulator={seedingSimulator}
          onNotify={pushToast}
        />
      )}

      {activeTab === 'logs' && <SyncLogsPage olts={olts} />}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </AppShell>
  );
}
