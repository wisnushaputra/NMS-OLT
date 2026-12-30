import type {
  ConnectionTestResult,
  CreateOltInput,
  DuplicateDetectionResponse,
  DuplicateFieldType,
  OltBrand,
  OltPonOverviewResponse,
  OltSummary,
  OltSyncTriggerResult,
  OnuHistoryResponse,
  OnuListResponse,
  OnuRecord,
  OnuStatus,
  OpticalHealth,
  PonPortHealth,
  SyncLogRecord,
  UnconfiguredOnuResponse,
  UpdateOltInput
} from '@nms-olt/shared';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers
    }
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const errObj = data as { error?: string; issues?: Array<{ message?: string }> } | null;
    const issueMsg = errObj?.issues?.map((i) => i.message).filter(Boolean).join(', ');
    throw new Error(issueMsg || errObj?.error || `HTTP ${res.status}`);
  }

  return data as T;
}

export interface OnuListParams {
  search?: string;
  oltId?: number;
  brand?: OltBrand;
  status?: OnuStatus;
  opticalHealth?: OpticalHealth;
  sortBy?: 'updatedAt' | 'name' | 'onuKey' | 'rxPowerDbm' | 'status';
  sortDir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export const apiClient = {
  listOnus(params: OnuListParams): Promise<OnuListResponse> {
    const sp = new URLSearchParams();
    if (params.search) sp.set('search', params.search);
    if (params.oltId) sp.set('oltId', String(params.oltId));
    if (params.brand) sp.set('brand', params.brand);
    if (params.status) sp.set('status', params.status);
    if (params.opticalHealth) sp.set('opticalHealth', params.opticalHealth);
    if (params.sortBy) sp.set('sortBy', params.sortBy);
    if (params.sortDir) sp.set('sortDir', params.sortDir);
    if (params.page) sp.set('page', String(params.page));
    if (params.pageSize) sp.set('pageSize', String(params.pageSize));
    return requestJson<OnuListResponse>(`/api/onus?${sp.toString()}`);
  },

  refreshSingleOnu(id: number): Promise<{ item: OnuRecord }> {
    return requestJson<{ item: OnuRecord }>(`/api/onus/${id}/refresh`, { method: 'POST' });
  },

  restartOnu(id: number, onuKey: string): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>(`/api/onus/${id}/restart`, {
      method: 'POST',
      body: JSON.stringify({ onuKey })
    });
  },

  getOnuHistory(id: number, days: 7 | 14 | 30 = 7): Promise<OnuHistoryResponse> {
    return requestJson<OnuHistoryResponse>(`/api/onus/${id}/history?days=${days}`);
  },

  listOlts(): Promise<{ items: OltSummary[] }> {
    return requestJson<{ items: OltSummary[] }>('/api/olts');
  },

  createOlt(input: CreateOltInput): Promise<{ item: OltSummary }> {
    return requestJson<{ item: OltSummary }>('/api/olts', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  updateOlt(id: number, input: UpdateOltInput): Promise<{ item: OltSummary }> {
    return requestJson<{ item: OltSummary }>(`/api/olts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input)
    });
  },

  deleteOlt(id: number): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>(`/api/olts/${id}`, { method: 'DELETE' });
  },

  testOltConnection(id: number): Promise<ConnectionTestResult> {
    return requestJson<ConnectionTestResult>(`/api/olts/${id}/test`, { method: 'POST' });
  },

  syncOltNow(id: number): Promise<OltSyncTriggerResult> {
    return requestJson<OltSyncTriggerResult>(`/api/olts/${id}/sync`, { method: 'POST' });
  },

  seedMockOlts(): Promise<{ createdCount: number; syncedOnus: number }> {
    return requestJson<{ createdCount: number; syncedOnus: number }>('/api/olts/seed-mock', {
      method: 'POST'
    });
  },

  listSyncLogs(filters: Record<'oltId' | 'syncType' | 'status' | 'search', string>): Promise<{
    items: SyncLogRecord[];
  }> {
    const params = new URLSearchParams({ limit: '100' });
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    return requestJson<{ items: SyncLogRecord[] }>(`/api/sync-logs?${params}`);
  },

  getOltPonStatus(params?: {
    oltId?: number;
    brand?: OltBrand;
    ponHealth?: PonPortHealth;
  }): Promise<OltPonOverviewResponse> {
    const sp = new URLSearchParams();
    if (params?.oltId) sp.set('oltId', String(params.oltId));
    if (params?.brand) sp.set('brand', params.brand);
    if (params?.ponHealth) sp.set('ponHealth', params.ponHealth);
    const qs = sp.toString();
    return requestJson<OltPonOverviewResponse>(`/api/olts/pon-status${qs ? `?${qs}` : ''}`);
  },

  listUnconfiguredOnus(): Promise<UnconfiguredOnuResponse> {
    return requestJson<UnconfiguredOnuResponse>('/api/unconfigured-onus');
  },

  scanUnconfiguredOnus(oltId?: number): Promise<UnconfiguredOnuResponse> {
    return requestJson<UnconfiguredOnuResponse>('/api/unconfigured-onus/scan', {
      method: 'POST',
      body: JSON.stringify(oltId ? { oltId } : {})
    });
  },

  getDuplicates(params?: {
    type?: DuplicateFieldType;
    search?: string;
    crossOltOnly?: boolean;
    page?: number;
    pageSize?: number;
  }): Promise<DuplicateDetectionResponse> {
    const sp = new URLSearchParams();
    if (params?.type) sp.set('type', params.type);
    if (params?.search) sp.set('search', params.search);
    if (params?.crossOltOnly) sp.set('crossOltOnly', 'true');
    if (params?.page) sp.set('page', String(params.page));
    if (params?.pageSize) sp.set('pageSize', String(params.pageSize));
    const qs = sp.toString();
    return requestJson<DuplicateDetectionResponse>(`/api/duplicates${qs ? `?${qs}` : ''}`);
  }
};
