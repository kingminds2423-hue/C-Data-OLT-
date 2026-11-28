export interface MergedOltBillingRowDto {
  customerId: string;
  name: string;
  phone: string;
  pppoeUser: string;
  oltIp: string;
  ponPort: string | null;
  onuMac: string | null;
  oltStatus: string;
  rxPowerDbm: number | null;
  distanceMeters: number | null;
  packageName: string;
  dueAmount: number;
  billingStatus: string;
  lastPaidAt: string | null;
  needsAttention: boolean;
  updatedAt: string;
}

export interface OltBillingSyncMeta {
  lastSyncedAt: string | null;
  lastError: string | null;
  lastPollSource: 'snmp' | 'telnet' | 'workspace-fallback' | 'none';
  lastPollReachable: boolean;
  totalRows: number;
  totalPolledOnus: number;
  attentionCount: number;
  isSyncing: boolean;
  mode: 'snmp' | 'telnet';
  oltIp: string;
  enabled: boolean;
  intervalMs: number;
  snmpPort: number;
  telnetPort: number;
  telnetUser?: string;
}

export interface MergedOltBillingResponse {
  ok: boolean;
  meta: OltBillingSyncMeta;
  count: number;
  data: MergedOltBillingRowDto[];
  message?: string;
}

const CUSTOM_API_BASE_KEY = 'olt_billing_custom_api_base_v1';
const ISP_SYNC_CACHE_KEY = 'isp_sync_cache';

export interface IspSyncCacheSnapshot {
  updatedAt: string;
  totalCustomers: number;
  meta: OltBillingSyncMeta | null;
  data: MergedOltBillingRowDto[];
}

export function loadCachedIspSyncSnapshot(): IspSyncCacheSnapshot | null {
  try {
    const raw = localStorage.getItem(ISP_SYNC_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<IspSyncCacheSnapshot>;
    if (!parsed || !Array.isArray(parsed.data)) return null;
    return {
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      totalCustomers: parsed.data.length,
      meta: parsed.meta || null,
      data: parsed.data,
    };
  } catch {
    return null;
  }
}

export function saveCachedIspSyncSnapshot(
  meta: OltBillingSyncMeta | null,
  data: MergedOltBillingRowDto[]
): void {
  try {
    const payload: IspSyncCacheSnapshot = {
      updatedAt: meta?.lastSyncedAt || new Date().toISOString(),
      totalCustomers: data.length,
      meta,
      data: data.slice(0, 2000),
    };
    localStorage.setItem(ISP_SYNC_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota / storage errors
  }
}

export function getSavedOltBillingApiBase(): string {
  try {
    const val = localStorage.getItem(CUSTOM_API_BASE_KEY) || '';
    return val.trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function saveOltBillingApiBase(rawBase: string): string {
  const trimmed = rawBase.trim().replace(/\/+$/, '');
  if (!trimmed) {
    try {
      localStorage.removeItem(CUSTOM_API_BASE_KEY);
    } catch {
      // ignore storage errors
    }
    return '';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http:// or https:// API base URLs are supported.');
    }
    const clean = parsed.origin + parsed.pathname.replace(/\/+$/, '');
    localStorage.setItem(CUSTOM_API_BASE_KEY, clean);
    return clean;
  } catch {
    throw new Error('Invalid API Base URL format (example: http://localhost:8080)');
  }
}

function resolveApiUrl(path: string, apiBase?: string): string {
  const base = (apiBase !== undefined ? apiBase : getSavedOltBillingApiBase())
    .trim()
    .replace(/\/+$/, '');
  return base ? `${base}${path}` : path;
}

export async function loadMergedOltBilling({
  search = '',
  status = 'ALL',
  attentionOnly = false,
  apiBase,
  apiKey,
}: {
  search?: string;
  status?: string;
  attentionOnly?: boolean;
  apiBase?: string;
  apiKey?: string;
} = {}): Promise<MergedOltBillingResponse> {
  const params = new URLSearchParams({
    search,
    status,
    attentionOnly: String(attentionOnly),
  });

  const headers: Record<string, string> = {};
  if (apiKey && apiKey.trim()) {
    headers['x-api-key'] = apiKey.trim();
  }

  const res = await fetch(
    resolveApiUrl(`/api/olt-billing/merged?${params.toString()}`, apiBase),
    {
      cache: 'no-store',
      headers,
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to load merged data: ${res.status}`);
  }
  const payload = (await res.json()) as MergedOltBillingResponse;
  if (!search.trim() && status === 'ALL' && !attentionOnly && Array.isArray(payload.data)) {
    saveCachedIspSyncSnapshot(payload.meta || null, payload.data);
  }
  return payload;
}

export async function fetchOltBillingStatus(
  apiBase?: string,
  apiKey?: string
): Promise<{ ok: boolean; meta: OltBillingSyncMeta }> {
  const headers: Record<string, string> = {};
  if (apiKey && apiKey.trim()) {
    headers['x-api-key'] = apiKey.trim();
  }
  const res = await fetch(resolveApiUrl('/api/olt-billing/status', apiBase), {
    cache: 'no-store',
    headers,
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch sync status: ${res.status}`);
  }
  return (await res.json()) as { ok: boolean; meta: OltBillingSyncMeta };
}

export async function triggerOltBillingSync(
  payload?: {
    oltIp?: string;
    mode?: 'snmp' | 'telnet';
    snmpCommunity?: string;
    snmpPort?: number;
    telnetPort?: number;
    telnetUsername?: string;
    telnetPassword?: string;
    enabled?: boolean;
    intervalMs?: number;
  },
  apiBase?: string,
  apiKey?: string
): Promise<MergedOltBillingResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey && apiKey.trim()) {
    headers['x-api-key'] = apiKey.trim();
  }
  const res = await fetch(resolveApiUrl('/api/olt-billing/sync', apiBase), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload || {}),
  });
  const data = (await res.json()) as MergedOltBillingResponse;
  if (!res.ok && res.status !== 409) {
    throw new Error(data.message || `Sync failed: ${res.status}`);
  }
  if (res.ok && Array.isArray(data.data)) {
    saveCachedIspSyncSnapshot(data.meta || null, data.data);
  }
  return data;
}
