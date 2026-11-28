import {
  fetchWorkspaceRecoveryChunksFromFirestore,
  type FirestoreChunkFetchResponse,
} from '../lib/firebaseSyncService';
import type { CustomerProfile, NavTab, OnuDevice, SyslogEntry } from '../types/olt';
import { applyLifetimeSpeedPrefs } from './customerSpeedDiagnostics';
import {
  classifyRecordTarget,
  extractObjectsFromCorruptJson,
  getCustomerIdentityKeys,
  getOnuIdentityKeys,
  isPlainRecord,
  mergeChunkList,
  normalizeCustomerRecord,
  normalizeOnuRecord,
} from './workspaceRecordMerge';

export const APP_STORAGE_SCHEMA_VERSION = '2026.11.24-v3';
export const STORAGE_SCHEMA_KEY = 'olt_storage_schema_version_v1';
export const DATASET_STATE_KEY = 'olt_clean_slate_v1';
export const WORKSPACE_UPDATED_AT_KEY = 'olt_workspace_updated_at_v1';
export const WORKSPACE_STATUS_KEY = 'olt_workspace_status_v1';
export const FORCE_SERVER_RESYNC_KEY = 'olt_force_server_resync_v1';
export const APP_DIAGNOSTIC_LOGS_KEY = 'olt_app_logs_v1';
export const QUARANTINE_ONUS_RAW_KEY = 'olt_quarantine_onus_raw_v1';
export const QUARANTINE_CUSTOMERS_RAW_KEY = 'olt_quarantine_customers_raw_v1';
export const QUARANTINE_CHUNK_SEPARATOR = '\n<!--CHUNK-->\n';

const LEGACY_DATASET_STATE_KEY = 'datasetState';
const LEGACY_WORKSPACE_UPDATED_AT_KEY = 'workspace_updated_at';
const MIN_VALID_EPOCH_MS = 1577836800000; // 2020-01-01T00:00:00.000Z
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000; // 5 minutes
const MAX_APP_DIAGNOSTIC_LOGS = 120;

const APP_INTEGRITY_IDB_NAME = 'olt_app_integrity_db';
const APP_INTEGRITY_IDB_VERSION = 3;
const APP_INTEGRITY_STORE_NAME = 'schema_meta';

const VALID_NAV_TABS = new Set<NavTab>([
  'my-dashboard',
  'overview',
  'bandwidth',
  'sfp-telemetry',
  'home-systems',
  'customers',
  'mac-matching',
  'deployment',
  'cable-auditor',
  'onu',
  'configuration',
  'statistics',
  'maintenance',
  'field-staff',
  'live-olt',
]);

export type WorkspaceRestoreStrategy = 'primary-snapshot' | 'chunked-restore';

export type PwaLifecycleEventCategory =
  | 'storage-eviction'
  | 'sync-failure'
  | 'version-mismatch'
  | 'schema-repair'
  | 'sw-lifecycle'
  | 'recovery';

export interface PwaLifecycleLogEntry {
  id: string;
  timestamp: string;
  severity: 'INFO' | 'NOTICE' | 'WARNING' | 'ERROR';
  category: PwaLifecycleEventCategory;
  module: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface StorageIntegrityResult {
  checkName: 'storage-integrity-check';
  schemaVersion: string;
  previousVersion: string | null;
  appUpdated: boolean;
  localStorageChecked: number;
  repairedKeys: string[];
  removedKeys: string[];
  indexedDbChecked: boolean;
  indexedDbRepaired: string[];
  forceServerResync: boolean;
  resyncReasons: string[];
  recommendedRestoreStrategy: WorkspaceRestoreStrategy;
  recoveredCleanly: boolean;
}

export interface ChunkedRestoreOptions {
  triggerReason?: string;
  fetcher?: () => Promise<FirestoreChunkFetchResponse>;
  persistToLocalStorage?: boolean;
  includeLocalQuarantine?: boolean;
}

export interface ChunkedRestoreResult {
  strategy: 'chunked-restore';
  ok: boolean;
  hydrated: boolean;
  onus: OnuDevice[];
  customers: CustomerProfile[];
  recoveredOnusCount: number;
  recoveredCustomersCount: number;
  chunksFetched: number;
  chunkSources: string[];
  updatedAtMs: number;
  triggerReason: string;
  skippedReason?: string;
  errorMessage?: string;
}

function safeGetLocalKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeRemoveLocalKey(key: string, removedKeys: string[]): void {
  try {
    if (localStorage.getItem(key) !== null) {
      localStorage.removeItem(key);
      if (!removedKeys.includes(key)) removedKeys.push(key);
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
}

function safeSetLocalKey(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore quota / private mode write errors
  }
}

function parseValidEpochMs(raw: string | null): number | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const numeric = Number(trimmed);
  const ms = Number.isFinite(numeric) ? numeric : Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  if (ms < MIN_VALID_EPOCH_MS || ms > Date.now() + MAX_CLOCK_SKEW_MS) {
    return null;
  }
  return ms;
}

function getArrayLengthIfPresent(key: string): number | null {
  const raw = safeGetLocalKey(key);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.length : null;
  } catch {
    return null;
  }
}

function quarantineCorePayload(key: string, raw: string | null): void {
  if (!raw || !raw.trim()) return;
  const targetKey =
    key === 'olt_custom_onus_v1'
      ? QUARANTINE_ONUS_RAW_KEY
      : key === 'olt_customers_v1'
      ? QUARANTINE_CUSTOMERS_RAW_KEY
      : null;
  if (!targetKey) return;
  try {
    const existing = safeGetLocalKey(targetKey);
    if (existing && existing.includes(raw)) return;
    const next = existing ? `${existing}${QUARANTINE_CHUNK_SEPARATOR}${raw}` : raw;
    // Cap quarantine snapshot at ~350KB to avoid exhausting localStorage quota
    safeSetLocalKey(targetKey, next.slice(-350_000));
  } catch {
    // Ignore storage errors
  }
}

function validateArrayKey(
  key: string,
  itemValidator: (item: Record<string, unknown>) => boolean,
  repairedKeys: string[],
  removedKeys: string[]
): void {
  const raw = safeGetLocalKey(key);
  if (raw === null) return;

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      quarantineCorePayload(key, raw);
      safeRemoveLocalKey(key, removedKeys);
      return;
    }

    const filtered = parsed.filter(
      (entry): entry is Record<string, unknown> => isPlainRecord(entry) && itemValidator(entry)
    );
    if (filtered.length !== parsed.length) {
      quarantineCorePayload(key, raw);
      if (filtered.length === 0 && parsed.length > 0) {
        safeRemoveLocalKey(key, removedKeys);
      } else {
        safeSetLocalKey(key, JSON.stringify(filtered));
        repairedKeys.push(key);
      }
    }
  } catch {
    quarantineCorePayload(key, raw);
    safeRemoveLocalKey(key, removedKeys);
  }
}

export function hasPendingServerResync(): boolean {
  return safeGetLocalKey(FORCE_SERVER_RESYNC_KEY) === '1';
}

export function clearPendingServerResync(): void {
  try {
    localStorage.removeItem(FORCE_SERVER_RESYNC_KEY);
  } catch {
    // Ignore storage errors
  }
}

function formatSyslogTimestamp(isoTimestamp: string): string {
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) return isoTimestamp;
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}:${pad(d.getSeconds())}`;
}

export function getAppDiagnosticLogs(): PwaLifecycleLogEntry[] {
  const raw = safeGetLocalKey(APP_DIAGNOSTIC_LOGS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const validSeverities = new Set(['INFO', 'NOTICE', 'WARNING', 'ERROR']);
    return parsed.filter(
      (item): item is PwaLifecycleLogEntry =>
        isPlainRecord(item) &&
        typeof item.id === 'string' &&
        typeof item.timestamp === 'string' &&
        typeof item.message === 'string' &&
        typeof item.category === 'string' &&
        typeof item.module === 'string' &&
        validSeverities.has(String(item.severity))
    );
  } catch {
    return [];
  }
}

export function recordAppDiagnosticLog(
  entry: Omit<PwaLifecycleLogEntry, 'id' | 'timestamp'> & {
    id?: string;
    timestamp?: string;
  }
): PwaLifecycleLogEntry {
  const normalized: PwaLifecycleLogEntry = {
    id:
      entry.id ||
      `pwa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: entry.timestamp || new Date().toISOString(),
    severity: entry.severity,
    category: entry.category,
    module: entry.module,
    message: entry.message,
    ...(entry.details ? { details: entry.details } : {}),
  };

  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return normalized;
  }

  try {
    const existing = getAppDiagnosticLogs();
    const next = [normalized, ...existing].slice(0, MAX_APP_DIAGNOSTIC_LOGS);
    safeSetLocalKey(APP_DIAGNOSTIC_LOGS_KEY, JSON.stringify(next));
    window.dispatchEvent(
      new CustomEvent('olt-app-logs-updated', { detail: normalized })
    );
  } catch {
    // Never throw from diagnostic logger
  }
  return normalized;
}

export function clearAppDiagnosticLogs(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(APP_DIAGNOSTIC_LOGS_KEY);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('olt-app-logs-updated'));
    }
  } catch {
    // Ignore storage access errors
  }
}

export function getAppDiagnosticLogsAsSyslog(): SyslogEntry[] {
  return getAppDiagnosticLogs().map((entry) => {
    const detailSuffix =
      entry.details && Object.keys(entry.details).length > 0
        ? ` (${Object.entries(entry.details)
            .map(([k, v]) => `${k}=${String(v)}`)
            .join(', ')})`
        : '';
    return {
      id: entry.id,
      timestamp: formatSyslogTimestamp(entry.timestamp),
      severity: entry.severity,
      module: entry.module,
      message: `[${entry.category}] ${entry.message}${detailSuffix}`,
    };
  });
}

function purgeInconsistentWorkspaceKeys(removedKeys: string[], reason: string, resyncReasons: string[]): void {
  if (!resyncReasons.includes(reason)) {
    resyncReasons.push(reason);
  }
  // Remove inconsistent local datasets & markers so App.tsx cannot render corrupt mixed state
  // and instead hydrates cleanly from /api/workspace/restore
  const keysToReset = [
    DATASET_STATE_KEY,
    WORKSPACE_UPDATED_AT_KEY,
    LEGACY_DATASET_STATE_KEY,
    LEGACY_WORKSPACE_UPDATED_AT_KEY,
    'olt_custom_onus_v1',
    'olt_customers_v1',
    'olt_billing_summary_v1',
    'olt_vlans_v1',
    'olt_dba_v1',
  ];
  for (const key of keysToReset) {
    if (key === 'olt_custom_onus_v1' || key === 'olt_customers_v1') {
      quarantineCorePayload(key, safeGetLocalKey(key));
    }
    safeRemoveLocalKey(key, removedKeys);
  }
  safeSetLocalKey(FORCE_SERVER_RESYNC_KEY, '1');
}

export function validateLocalStorageSchemas(): StorageIntegrityResult {
  const repairedKeys: string[] = [];
  const removedKeys: string[] = [];
  const resyncReasons: string[] = [];
  let previousVersion: string | null = null;
  let localStorageChecked = 0;

  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return {
      checkName: 'storage-integrity-check',
      schemaVersion: APP_STORAGE_SCHEMA_VERSION,
      previousVersion: null,
      appUpdated: false,
      localStorageChecked: 0,
      repairedKeys,
      removedKeys,
      indexedDbChecked: false,
      indexedDbRepaired: [],
      forceServerResync: false,
      resyncReasons,
      recommendedRestoreStrategy: 'primary-snapshot',
      recoveredCleanly: true,
    };
  }

  try {
    previousVersion = localStorage.getItem(STORAGE_SCHEMA_KEY);
  } catch {
    return {
      checkName: 'storage-integrity-check',
      schemaVersion: APP_STORAGE_SCHEMA_VERSION,
      previousVersion: null,
      appUpdated: false,
      localStorageChecked: 0,
      repairedKeys,
      removedKeys,
      indexedDbChecked: false,
      indexedDbRepaired: [],
      forceServerResync: false,
      resyncReasons,
      recommendedRestoreStrategy: 'primary-snapshot',
      recoveredCleanly: true,
    };
  }

  const appUpdated =
    previousVersion !== null && previousVersion !== APP_STORAGE_SCHEMA_VERSION;

  // 1. Validate core array collections against expected schema shapes
  const arraySpecs: Array<{ key: string; validate: (item: Record<string, unknown>) => boolean }> = [
    {
      key: 'olt_custom_onus_v1',
      validate: (o) =>
        typeof o.id === 'string' &&
        (typeof o.ponPortId === 'string' || typeof o.mac === 'string' || typeof o.name === 'string'),
    },
    {
      key: 'olt_customers_v1',
      validate: (c) =>
        typeof c.id === 'string' &&
        (typeof c.fullName === 'string' || typeof c.customerCode === 'string'),
    },
    {
      key: 'olt_vlans_v1',
      validate: (v) =>
        (typeof v.id === 'number' || typeof v.id === 'string') && typeof v.name === 'string',
    },
    {
      key: 'olt_dba_v1',
      validate: (d) =>
        (typeof d.id === 'number' || typeof d.id === 'string') && typeof d.name === 'string',
    },
    {
      key: 'olt_hardware_snapshots_v1',
      validate: (s) => typeof s.id === 'string' || typeof s.capturedAt === 'string',
    },
    {
      key: 'olt_customer_web_links_v1',
      validate: (l) => typeof l.id === 'string' && typeof l.url === 'string',
    },
    {
      key: 'olt_warm_reboot_schedules_v1',
      validate: (w) => typeof w.id === 'string',
    },
    {
      key: 'olt_fiber_health_alerts_v1',
      validate: (a) => typeof a.id === 'string',
    },
    {
      key: 'olt_speed_tests_v1',
      validate: (t) => typeof t.id === 'string' || typeof t.customerId === 'string',
    },
    {
      key: 'olt_cable_audit_records_v1',
      validate: (r) =>
        typeof r.id === 'string' &&
        typeof r.onuId === 'string' &&
        typeof r.auditedAtIso === 'string',
    },
    {
      key: 'olt_pending_auth_onus_v1',
      validate: (p) =>
        typeof p.id === 'string' &&
        typeof p.mac === 'string' &&
        typeof p.ponPortId === 'string',
    },
    {
      key: 'olt_fiber_splitters_v1',
      validate: (s) =>
        typeof s.id === 'string' &&
        typeof s.name === 'string' &&
        typeof s.ponPortId === 'string' &&
        typeof s.ratio === 'string',
    },
    {
      key: APP_DIAGNOSTIC_LOGS_KEY,
      validate: (l) =>
        typeof l.id === 'string' &&
        typeof l.timestamp === 'string' &&
        typeof l.message === 'string' &&
        typeof l.category === 'string',
    },
  ];

  for (const spec of arraySpecs) {
    localStorageChecked += 1;
    validateArrayKey(spec.key, spec.validate, repairedKeys, removedKeys);
  }

  // 2. Validate structured JSON object keys
  localStorageChecked += 1;
  try {
    const rawSummary = localStorage.getItem('olt_billing_summary_v1');
    if (rawSummary !== null) {
      const parsed = JSON.parse(rawSummary) as unknown;
      if (
        !isPlainRecord(parsed) ||
        (typeof parsed.totalPortalCustomers !== 'number' &&
          typeof parsed.userStatusActive !== 'number')
      ) {
        safeRemoveLocalKey('olt_billing_summary_v1', removedKeys);
      }
    }
  } catch {
    safeRemoveLocalKey('olt_billing_summary_v1', removedKeys);
  }

  localStorageChecked += 1;
  try {
    const rawThresh = localStorage.getItem('olt_pon_thresholds_v1');
    if (rawThresh !== null) {
      const parsed = JSON.parse(rawThresh) as unknown;
      if (
        !isPlainRecord(parsed) ||
        typeof parsed.defaultMinRxDbm !== 'number' ||
        !Number.isFinite(parsed.defaultMinRxDbm) ||
        typeof parsed.defaultMaxRxDbm !== 'number' ||
        !Number.isFinite(parsed.defaultMaxRxDbm) ||
        !isPlainRecord(parsed.perPon ?? {})
      ) {
        safeRemoveLocalKey('olt_pon_thresholds_v1', removedKeys);
      }
    }
  } catch {
    safeRemoveLocalKey('olt_pon_thresholds_v1', removedKeys);
  }

  localStorageChecked += 1;
  try {
    const rawSync = localStorage.getItem('olt_auto_sync_v1');
    if (rawSync !== null) {
      const parsed = JSON.parse(rawSync) as unknown;
      if (!isPlainRecord(parsed)) {
        safeRemoveLocalKey('olt_auto_sync_v1', removedKeys);
      } else {
        let changed = false;
        if (typeof parsed.enabled !== 'boolean') {
          parsed.enabled = Boolean(parsed.enabled);
          changed = true;
        }
        if (
          typeof parsed.intervalSec !== 'number' ||
          !Number.isFinite(parsed.intervalSec) ||
          parsed.intervalSec < 10
        ) {
          parsed.intervalSec = 60;
          changed = true;
        }
        if (changed) {
          safeSetLocalKey('olt_auto_sync_v1', JSON.stringify(parsed));
          repairedKeys.push('olt_auto_sync_v1');
        }
      }
    }
  } catch {
    safeRemoveLocalKey('olt_auto_sync_v1', removedKeys);
  }

  localStorageChecked += 1;
  try {
    const rawAuth = localStorage.getItem('olt_app_auth_record_v1');
    if (rawAuth !== null) {
      const parsed = JSON.parse(rawAuth) as unknown;
      if (
        !isPlainRecord(parsed) ||
        typeof parsed.username !== 'string' ||
        !parsed.username.trim() ||
        typeof parsed.passwordHash !== 'string' ||
        !parsed.passwordHash.trim()
      ) {
        safeRemoveLocalKey('olt_app_auth_record_v1', removedKeys);
      }
    }
  } catch {
    safeRemoveLocalKey('olt_app_auth_record_v1', removedKeys);
  }

  localStorageChecked += 1;
  try {
    const rawIsp = localStorage.getItem('isp_sync_cache');
    if (rawIsp !== null) {
      const parsed = JSON.parse(rawIsp) as unknown;
      if (!isPlainRecord(parsed) || !Array.isArray(parsed.data)) {
        safeRemoveLocalKey('isp_sync_cache', removedKeys);
      }
    }
  } catch {
    safeRemoveLocalKey('isp_sync_cache', removedKeys);
  }

  for (const dictKey of [
    'olt_customer_speed_links_v1',
    'olt_port_core_capacity_v1',
    'olt_personal_work_v1',
    'olt_snmp_scanner_v1',
  ]) {
    localStorageChecked += 1;
    try {
      const raw = localStorage.getItem(dictKey);
      if (raw !== null) {
        const parsed = JSON.parse(raw) as unknown;
        if (!isPlainRecord(parsed)) {
          safeRemoveLocalKey(dictKey, removedKeys);
        }
      }
    } catch {
      safeRemoveLocalKey(dictKey, removedKeys);
    }
  }

  // 3. Validate scalar / enum keys
  localStorageChecked += 1;
  try {
    const tab = localStorage.getItem('olt_active_tab_v1');
    if (tab !== null && !VALID_NAV_TABS.has(tab as NavTab)) {
      safeSetLocalKey('olt_active_tab_v1', 'overview');
      repairedKeys.push('olt_active_tab_v1');
    }
  } catch {
    // ignore
  }

  // 4. Dedicated cross-validation of `datasetState` and `workspace_updated_at` markers
  localStorageChecked += 2;
  const rawDatasetState = safeGetLocalKey(DATASET_STATE_KEY);
  const rawLegacyDatasetState = safeGetLocalKey(LEGACY_DATASET_STATE_KEY);
  const rawWorkspaceUpdatedAt = safeGetLocalKey(WORKSPACE_UPDATED_AT_KEY);
  const rawLegacyUpdatedAt = safeGetLocalKey(LEGACY_WORKSPACE_UPDATED_AT_KEY);

  const validDatasetStates = new Set(['demo', 'custom', 'cleared']);
  const parsedUpdatedMs = parseValidEpochMs(rawWorkspaceUpdatedAt);
  const parsedLegacyUpdatedMs = parseValidEpochMs(rawLegacyUpdatedAt);

  const onusCount = getArrayLengthIfPresent('olt_custom_onus_v1');
  const customersCount = getArrayLengthIfPresent('olt_customers_v1');
  const hasBillingSummary = safeGetLocalKey('olt_billing_summary_v1') !== null;
  const hasAnyNonEmptyDataset =
    (onusCount !== null && onusCount > 0) ||
    (customersCount !== null && customersCount > 0) ||
    hasBillingSummary;

  const coreCorruptedDuringCheck =
    removedKeys.includes('olt_custom_onus_v1') ||
    removedKeys.includes('olt_customers_v1') ||
    removedKeys.includes('olt_billing_summary_v1') ||
    repairedKeys.includes('olt_custom_onus_v1') ||
    repairedKeys.includes('olt_customers_v1');

  // Detect any marker inconsistency
  if (rawDatasetState !== null && !validDatasetStates.has(rawDatasetState)) {
    purgeInconsistentWorkspaceKeys(removedKeys, 'invalid-datasetState-value', resyncReasons);
  } else if (rawLegacyDatasetState !== null && !validDatasetStates.has(rawLegacyDatasetState)) {
    purgeInconsistentWorkspaceKeys(removedKeys, 'invalid-legacy-datasetState-value', resyncReasons);
  } else if (
    rawLegacyDatasetState !== null &&
    rawDatasetState !== null &&
    rawLegacyDatasetState !== rawDatasetState
  ) {
    purgeInconsistentWorkspaceKeys(removedKeys, 'datasetState-version-mismatch', resyncReasons);
  }

  if (rawWorkspaceUpdatedAt !== null && parsedUpdatedMs === null) {
    purgeInconsistentWorkspaceKeys(removedKeys, 'corrupt-or-future-workspace_updated_at', resyncReasons);
  } else if (rawLegacyUpdatedAt !== null && parsedLegacyUpdatedMs === null) {
    purgeInconsistentWorkspaceKeys(removedKeys, 'corrupt-legacy-workspace_updated_at', resyncReasons);
  } else if (
    parsedUpdatedMs !== null &&
    parsedLegacyUpdatedMs !== null &&
    Math.abs(parsedUpdatedMs - parsedLegacyUpdatedMs) > 60_000
  ) {
    purgeInconsistentWorkspaceKeys(removedKeys, 'workspace_updated_at-drift', resyncReasons);
  }

  // Re-read after potential cleanup above
  const effectiveState = safeGetLocalKey(DATASET_STATE_KEY);
  const effectiveUpdatedAt = safeGetLocalKey(WORKSPACE_UPDATED_AT_KEY);

  if (effectiveState === 'custom' && !hasAnyNonEmptyDataset) {
    purgeInconsistentWorkspaceKeys(
      removedKeys,
      'datasetState-custom-missing-core-data',
      resyncReasons
    );
  } else if (effectiveState === 'cleared' && hasAnyNonEmptyDataset) {
    purgeInconsistentWorkspaceKeys(
      removedKeys,
      'datasetState-cleared-has-stale-payload',
      resyncReasons
    );
  } else if (
    effectiveUpdatedAt !== null &&
    (effectiveState === null || effectiveState === 'demo')
  ) {
    purgeInconsistentWorkspaceKeys(
      removedKeys,
      'workspace_updated_at-orphaned-from-datasetState',
      resyncReasons
    );
  } else if (effectiveState === 'custom' && effectiveUpdatedAt === null) {
    purgeInconsistentWorkspaceKeys(
      removedKeys,
      'datasetState-custom-missing-workspace_updated_at',
      resyncReasons
    );
  } else if (appUpdated && coreCorruptedDuringCheck) {
    purgeInconsistentWorkspaceKeys(
      removedKeys,
      'app-update-core-schema-corrupted',
      resyncReasons
    );
  } else if (
    appUpdated &&
    effectiveState === null &&
    (hasAnyNonEmptyDataset || effectiveUpdatedAt !== null)
  ) {
    purgeInconsistentWorkspaceKeys(
      removedKeys,
      'app-update-missing-datasetState-marker',
      resyncReasons
    );
  }

  // Clean up any leftover unprefixed legacy markers once aligned
  if (rawLegacyDatasetState !== null) {
    safeRemoveLocalKey(LEGACY_DATASET_STATE_KEY, removedKeys);
  }
  if (rawLegacyUpdatedAt !== null) {
    safeRemoveLocalKey(LEGACY_WORKSPACE_UPDATED_AT_KEY, removedKeys);
  }

  const forceServerResync = resyncReasons.length > 0 || hasPendingServerResync();
  safeSetLocalKey(STORAGE_SCHEMA_KEY, APP_STORAGE_SCHEMA_VERSION);

  // Capture diagnostic lifecycle events in olt_app_logs_v1
  if (appUpdated) {
    recordAppDiagnosticLog({
      severity: 'NOTICE',
      category: 'version-mismatch',
      module: 'PWA/STORAGE',
      message: `Storage schema version upgraded from ${previousVersion} to ${APP_STORAGE_SCHEMA_VERSION}.`,
      details: { previousVersion, schemaVersion: APP_STORAGE_SCHEMA_VERSION },
    });
  }

  if (
    previousVersion === null &&
    (hasAnyNonEmptyDataset || effectiveUpdatedAt !== null || forceServerResync)
  ) {
    recordAppDiagnosticLog({
      severity: 'WARNING',
      category: 'storage-eviction',
      module: 'PWA/STORAGE',
      message: 'Storage schema version marker was missing or partially evicted while workspace artifacts remained.',
      details: {
        hasData: hasAnyNonEmptyDataset,
        hasUpdatedAt: effectiveUpdatedAt !== null,
      },
    });
  }

  if (resyncReasons.length > 0) {
    const hasVersionReason = resyncReasons.some((r) => r.includes('version') || r.includes('app-update'));
    const hasEvictionReason = resyncReasons.some((r) => r.includes('missing') || r.includes('orphaned'));
    recordAppDiagnosticLog({
      severity: 'WARNING',
      category: hasVersionReason
        ? 'version-mismatch'
        : hasEvictionReason
        ? 'storage-eviction'
        : 'schema-repair',
      module: 'PWA/STORAGE',
      message: `Inconsistent workspace storage detected; triggered server snapshot re-sync.`,
      details: {
        reasons: resyncReasons.join('|'),
        removedCount: removedKeys.length,
      },
    });
  } else if (repairedKeys.length > 0 || removedKeys.length > 0) {
    recordAppDiagnosticLog({
      severity: 'INFO',
      category: 'schema-repair',
      module: 'PWA/STORAGE',
      message: `Healed ${repairedKeys.length} key(s) and pruned ${removedKeys.length} corrupt/legacy key(s) during startup integrity check.`,
      details: {
        repaired: repairedKeys.join('|') || 'none',
        removed: removedKeys.join('|') || 'none',
      },
    });
  }

  const recommendedRestoreStrategy: WorkspaceRestoreStrategy =
    forceServerResync || coreCorruptedDuringCheck ? 'chunked-restore' : 'primary-snapshot';

  return {
    checkName: 'storage-integrity-check',
    schemaVersion: APP_STORAGE_SCHEMA_VERSION,
    previousVersion,
    appUpdated,
    localStorageChecked,
    repairedKeys,
    removedKeys,
    indexedDbChecked: false,
    indexedDbRepaired: [],
    forceServerResync,
    resyncReasons,
    recommendedRestoreStrategy,
    recoveredCleanly: true,
  };
}

function deleteIndexedDbSafe(dbName: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(dbName);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
      req.onblocked = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function verifyAppIntegrityDatabase(): Promise<string[]> {
  return new Promise((resolve) => {
    const repaired: string[] = [];
    try {
      const openReq = indexedDB.open(APP_INTEGRITY_IDB_NAME, APP_INTEGRITY_IDB_VERSION);
      openReq.onupgradeneeded = () => {
        try {
          const db = openReq.result;
          if (!db.objectStoreNames.contains(APP_INTEGRITY_STORE_NAME)) {
            db.createObjectStore(APP_INTEGRITY_STORE_NAME, { keyPath: 'id' });
          }
        } catch {
          // handled on error/success below
        }
      };
      openReq.onsuccess = () => {
        try {
          const db = openReq.result;
          if (!db.objectStoreNames.contains(APP_INTEGRITY_STORE_NAME)) {
            db.close();
            void deleteIndexedDbSafe(APP_INTEGRITY_IDB_NAME).then((ok) => {
              if (ok) repaired.push(APP_INTEGRITY_IDB_NAME);
              resolve(repaired);
            });
            return;
          }
          const tx = db.transaction(APP_INTEGRITY_STORE_NAME, 'readwrite');
          const store = tx.objectStore(APP_INTEGRITY_STORE_NAME);
          store.put({
            id: 'schema',
            version: APP_STORAGE_SCHEMA_VERSION,
            verifiedAt: new Date().toISOString(),
          });
          tx.oncomplete = () => {
            db.close();
            resolve(repaired);
          };
          tx.onerror = () => {
            db.close();
            resolve(repaired);
          };
        } catch {
          resolve(repaired);
        }
      };
      openReq.onerror = () => {
        // Stale or higher-version schema detected -> reset app integrity DB cleanly
        void deleteIndexedDbSafe(APP_INTEGRITY_IDB_NAME).then((ok) => {
          if (ok) repaired.push(APP_INTEGRITY_IDB_NAME);
          resolve(repaired);
        });
      };
    } catch {
      resolve(repaired);
    }
  });
}

export async function validateIndexedDbSchemas(): Promise<string[]> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return [];
  }

  const repaired = await verifyAppIntegrityDatabase();

  // Probe any legacy app-owned IndexedDB databases (never touching Firebase Auth/Firestore SDK DBs)
  try {
    const idbFactory = indexedDB as IDBFactory & {
      databases?: () => Promise<Array<{ name?: string; version?: number }>>;
    };
    if (typeof idbFactory.databases === 'function') {
      const dbs = await idbFactory.databases();
      for (const info of dbs) {
        const dbName = info?.name || '';
        if (!dbName || dbName === APP_INTEGRITY_IDB_NAME) continue;
        const isAppOwned = dbName.startsWith('olt') || dbName.startsWith('isp');
        if (!isAppOwned) continue;
        if (!info.version || info.version < 1) {
          const deleted = await deleteIndexedDbSafe(dbName);
          if (deleted) repaired.push(dbName);
        }
      }
    }
  } catch {
    // Ignore browsers where indexedDB.databases() is restricted
  }

  return repaired;
}

export function runStorageIntegrityCheck(): StorageIntegrityResult {
  const result = validateLocalStorageSchemas();
  if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
    result.indexedDbChecked = true;
    void validateIndexedDbSchemas().then((idbRepaired) => {
      if (idbRepaired.length > 0) {
        result.indexedDbRepaired.push(...idbRepaired);
        recordAppDiagnosticLog({
          severity: 'WARNING',
          category: 'schema-repair',
          module: 'PWA/IDB',
          message: `Reset or repaired ${idbRepaired.length} corrupt/stale IndexedDB database(s).`,
          details: { databases: idbRepaired.join('|') },
        });
      }
    });
  }
  return result;
}

export function isInvalidOrPageNotFoundResponse(
  httpStatus: number,
  contentType: string,
  bodySnippet = ''
): boolean {
  const ct = (contentType || '').toLowerCase();
  const snippet = (bodySnippet || '').toLowerCase();
  if (httpStatus === 404 || httpStatus === 410 || httpStatus >= 500) {
    return true;
  }
  if (ct && !ct.includes('application/json')) {
    return true;
  }
  if (
    snippet.includes('page not found') ||
    snippet.includes('<!doctype html') ||
    snippet.includes('<html') ||
    snippet.includes('cannot get /api')
  ) {
    return true;
  }
  return false;
}

let activeChunkedRestorePromise: Promise<ChunkedRestoreResult> | null = null;

function collectLocalFallbackChunks(
  rawOnusOut: Record<string, unknown>[],
  rawCustomersOut: Record<string, unknown>[],
  sourcesOut: Set<string>
): void {
  if (typeof localStorage === 'undefined') return;
  const collectKey = (key: string, hint: 'onu' | 'customer' | 'auto') => {
    const raw = safeGetLocalKey(key);
    if (!raw || !raw.trim()) return;
    sourcesOut.add(`local:${key}`);
    const extracted = extractObjectsFromCorruptJson(raw);
    for (const obj of extracted) {
      const target = classifyRecordTarget(obj, hint);
      if (target === 'onu') rawOnusOut.push(obj);
      else if (target === 'customer') rawCustomersOut.push(obj);
    }
  };

  collectKey('olt_custom_onus_v1', 'onu');
  collectKey(QUARANTINE_ONUS_RAW_KEY, 'onu');
  collectKey('olt_customers_v1', 'customer');
  collectKey(QUARANTINE_CUSTOMERS_RAW_KEY, 'customer');

  const rawIspCache = safeGetLocalKey('isp_sync_cache');
  if (rawIspCache && rawIspCache.trim()) {
    try {
      const parsed = JSON.parse(rawIspCache) as unknown;
      if (isPlainRecord(parsed) && Array.isArray(parsed.data)) {
        sourcesOut.add('local:isp_sync_cache');
        for (const item of parsed.data) {
          if (isPlainRecord(item)) rawCustomersOut.push(item);
        }
      }
    } catch {
      // Ignore corrupt secondary cache
    }
  }
}

async function runChunkedRestoreInternal(
  options?: ChunkedRestoreOptions
): Promise<ChunkedRestoreResult> {
  const triggerReason = options?.triggerReason || 'main-workspace-restore-failed';
  const fetcher = options?.fetcher || fetchWorkspaceRecoveryChunksFromFirestore;

  let fetchResp: FirestoreChunkFetchResponse;
  try {
    fetchResp = await fetcher();
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Firestore chunk fetch failed';
    recordAppDiagnosticLog({
      severity: 'WARNING',
      category: 'sync-failure',
      module: 'PWA/CHUNKED-RESTORE',
      message: `Chunked-restore strategy aborted due to Firestore read error: ${errorMessage}`,
      details: { triggerReason },
    });
    return {
      strategy: 'chunked-restore',
      ok: false,
      hydrated: false,
      onus: [],
      customers: [],
      recoveredOnusCount: 0,
      recoveredCustomersCount: 0,
      chunksFetched: 0,
      chunkSources: [],
      updatedAtMs: 0,
      triggerReason,
      errorMessage,
    };
  }

  const chunkSources = new Set<string>();
  const rawOnuChunks: Record<string, unknown>[] = [];
  const rawCustomerChunks: Record<string, unknown>[] = [];

  if (options?.includeLocalQuarantine !== false) {
    collectLocalFallbackChunks(rawOnuChunks, rawCustomerChunks, chunkSources);
  }

  // Merge baseline per-record collections first, then full-fidelity sharded workspace_chunks
  // so richer fields (fiberRoute, lanPorts, clientMacs, vlanId) always prevail.
  const orderedChunks = [...fetchResp.chunks].sort((a, b) => {
    const rank = (s: string) =>
      s === 'olt_billing_merged' ? 1 : s === 'synced_customers' ? 2 : 3;
    const rDiff = rank(a.source) - rank(b.source);
    if (rDiff !== 0) return rDiff;
    return a.chunkIndex - b.chunkIndex;
  });

  for (const chunk of orderedChunks) {
    chunkSources.add(chunk.source);
    if (Array.isArray(chunk.onus)) {
      for (const rec of chunk.onus) {
        if (isPlainRecord(rec)) rawOnuChunks.push(rec);
      }
    }
    if (Array.isArray(chunk.customers)) {
      for (const rec of chunk.customers) {
        if (isPlainRecord(rec)) rawCustomerChunks.push(rec);
      }
    }
  }

  if (!fetchResp.authenticated && rawOnuChunks.length === 0 && rawCustomerChunks.length === 0) {
    return {
      strategy: 'chunked-restore',
      ok: false,
      hydrated: false,
      onus: [],
      customers: [],
      recoveredOnusCount: 0,
      recoveredCustomersCount: 0,
      chunksFetched: 0,
      chunkSources: [],
      updatedAtMs: 0,
      triggerReason,
      skippedReason: 'unauthenticated-no-local-chunks',
      ...(fetchResp.errors.length > 0 ? { errorMessage: fetchResp.errors[0] } : {}),
    };
  }

  const { merged: mergedOnuRaw } = mergeChunkList(rawOnuChunks, getOnuIdentityKeys);
  const { merged: mergedCustomerRaw } = mergeChunkList(
    rawCustomerChunks,
    getCustomerIdentityKeys
  );

  const onus = mergedOnuRaw.map((raw, idx) => normalizeOnuRecord(raw, idx));
  const customers = applyLifetimeSpeedPrefs(
    mergedCustomerRaw.map((raw, idx) => normalizeCustomerRecord(raw, idx))
  );

  // Link customers cleanly to recovered ONUs when linkedOnuId is absent or stale
  if (onus.length > 0 && customers.length > 0) {
    const onuIds = new Set(onus.map((o) => o.id));
    const onuByMac = new Map<string, string>();
    for (const o of onus) {
      const hex = o.mac.toUpperCase().replace(/[^0-9A-F]/g, '');
      if (hex.length === 12) onuByMac.set(hex, o.id);
    }
    for (const c of customers) {
      if (c.linkedOnuId && onuIds.has(c.linkedOnuId)) continue;
      const macHex = (c.routerMac || '').toUpperCase().replace(/[^0-9A-F]/g, '');
      if (macHex.length === 12 && onuByMac.has(macHex)) {
        c.linkedOnuId = onuByMac.get(macHex)!;
      }
    }
  }

  const hydrated = onus.length > 0 || customers.length > 0;
  const updatedAtMs = fetchResp.updatedAtMs || Date.now();
  const sourcesArr = Array.from(chunkSources);

  if (hydrated && options?.persistToLocalStorage !== false && typeof localStorage !== 'undefined') {
    if (onus.length > 0) {
      safeSetLocalKey('olt_custom_onus_v1', JSON.stringify(onus));
    }
    if (customers.length > 0) {
      safeSetLocalKey('olt_customers_v1', JSON.stringify(customers));
    }
    safeSetLocalKey(DATASET_STATE_KEY, 'custom');
    safeSetLocalKey(WORKSPACE_UPDATED_AT_KEY, String(updatedAtMs));
    safeSetLocalKey(WORKSPACE_STATUS_KEY, 'recovered');
    safeSetLocalKey(STORAGE_SCHEMA_KEY, APP_STORAGE_SCHEMA_VERSION);
    clearPendingServerResync();
    try {
      localStorage.removeItem(QUARANTINE_ONUS_RAW_KEY);
      localStorage.removeItem(QUARANTINE_CUSTOMERS_RAW_KEY);
    } catch {
      // Ignore cleanup errors
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('olt-chunked-restore-applied', {
          detail: {
            strategy: 'chunked-restore',
            onusCount: onus.length,
            customersCount: customers.length,
            chunksFetched: fetchResp.chunks.length,
            sources: sourcesArr,
            updatedAtMs,
          },
        })
      );
    }
  }

  if (hydrated) {
    recordAppDiagnosticLog({
      severity: 'NOTICE',
      category: 'recovery',
      module: 'PWA/CHUNKED-RESTORE',
      message: `Chunked-restore reconstructed ${onus.length} ONU(s) and ${customers.length} Customer(s) from ${fetchResp.chunks.length} Firestore chunk(s).`,
      details: {
        strategy: 'chunked-restore',
        triggerReason,
        sources: sourcesArr.join('|') || 'none',
        chunksFetched: fetchResp.chunks.length,
      },
    });
  } else {
    recordAppDiagnosticLog({
      severity: 'INFO',
      category: 'recovery',
      module: 'PWA/CHUNKED-RESTORE',
      message: `Chunked-restore checked Firestore chunks (${fetchResp.chunks.length} returned) with no recoverable ONU or Customer records.`,
      details: {
        strategy: 'chunked-restore',
        triggerReason,
        ...(fetchResp.errors.length > 0 ? { error: fetchResp.errors[0].slice(0, 120) } : {}),
      },
    });
  }

  return {
    strategy: 'chunked-restore',
    ok: hydrated,
    hydrated,
    onus,
    customers,
    recoveredOnusCount: onus.length,
    recoveredCustomersCount: customers.length,
    chunksFetched: fetchResp.chunks.length,
    chunkSources: sourcesArr,
    updatedAtMs,
    triggerReason,
    ...(!hydrated && fetchResp.errors.length > 0 ? { errorMessage: fetchResp.errors[0] } : {}),
  };
}

export function executeChunkedRestoreStrategy(
  options?: ChunkedRestoreOptions
): Promise<ChunkedRestoreResult> {
  if (options?.fetcher) {
    return runChunkedRestoreInternal(options);
  }
  if (!activeChunkedRestorePromise) {
    activeChunkedRestorePromise = runChunkedRestoreInternal(options).finally(() => {
      activeChunkedRestorePromise = null;
    });
  }
  return activeChunkedRestorePromise;
}
