import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import type { CustomerProfile, PonThresholdConfig } from './types/olt.ts';
import { applyLifetimeSpeedPrefs } from './utils/customerSpeedDiagnostics.ts';
import { savePonThresholds } from './utils/ponThresholds.ts';
import {
  APP_STORAGE_SCHEMA_VERSION,
  clearPendingServerResync,
  DATASET_STATE_KEY,
  executeChunkedRestoreStrategy,
  hasPendingServerResync,
  isInvalidOrPageNotFoundResponse,
  recordAppDiagnosticLog,
  runStorageIntegrityCheck,
  type StorageIntegrityResult,
  WORKSPACE_STATUS_KEY,
  WORKSPACE_UPDATED_AT_KEY,
} from './utils/storageIntegrityCheck.ts';
import { auth } from './lib/firebase.ts';
import { loadWorkspaceSnapshotClientFromFirestore } from './lib/firebaseSyncService.ts';
import { ensurePwaBoot as bootPwaRuntime } from './utils/usePWAInstall.ts';
import './index.css';

const STALE_LOCAL_MAX_AGE_MS = 12 * 60 * 60 * 1000; // Re-sync if tab hasn't updated for 12+ hours
const PREMOUNT_SYNC_TIMEOUT_MS = 3200;
const RESTORE_RETRY_BACKOFF_MS = [1000, 3000, 5000] as const;

interface WorkspaceRestoreResponse {
  ok?: boolean;
  source?: string;
  evicted?: boolean;
  outdated?: boolean;
  shouldRestore?: boolean;
  updatedAt?: string;
  updatedAtMs?: number;
  snapshot?: {
    datasetState?: 'demo' | 'custom' | 'cleared';
    onus?: unknown[];
    customers?: CustomerProfile[];
    vlans?: unknown[];
    dbaProfiles?: unknown[];
    ponThresholds?: PonThresholdConfig;
    billingSummary?: unknown;
    activeTab?: string;
    oltPortalUrl?: string;
    primaryCustomerUrl?: string;
    updatedAt?: string;
    updatedAtMs?: number;
  } | null;
}

function readSafeStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSafeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore quota / restricted WebView storage errors
  }
}

function detectEmptyOrInconsistentState(integrity: StorageIntegrityResult | null): {
  needsSync: boolean;
  forceResync: boolean;
  localUpdatedMs: number;
  reason: string;
} {
  const forceResync = Boolean(integrity?.forceServerResync) || hasPendingServerResync();
  const datasetState = readSafeStorage(DATASET_STATE_KEY);
  const updatedRaw = readSafeStorage(WORKSPACE_UPDATED_AT_KEY);
  const localUpdatedMs = updatedRaw ? Number(updatedRaw) || Date.parse(updatedRaw) || 0 : 0;

  if (forceResync) {
    return {
      needsSync: true,
      forceResync: true,
      localUpdatedMs: 0,
      reason: integrity?.resyncReasons?.join(', ') || 'inconsistent-storage-markers',
    };
  }

  if (!datasetState) {
    return {
      needsSync: true,
      forceResync: false,
      localUpdatedMs,
      reason: 'empty-or-evicted-local-storage',
    };
  }

  const hasCorePayload = Boolean(
    readSafeStorage('olt_custom_onus_v1') ||
      readSafeStorage('olt_customers_v1') ||
      readSafeStorage('olt_billing_summary_v1')
  );

  if (datasetState !== 'demo' && !hasCorePayload) {
    return {
      needsSync: true,
      forceResync: true,
      localUpdatedMs: 0,
      reason: 'missing-core-workspace-payload',
    };
  }

  if (localUpdatedMs <= 0) {
    return {
      needsSync: true,
      forceResync: false,
      localUpdatedMs: 0,
      reason: 'missing-workspace-timestamp',
    };
  }

  if (Date.now() - localUpdatedMs > STALE_LOCAL_MAX_AGE_MS) {
    return {
      needsSync: true,
      forceResync: false,
      localUpdatedMs,
      reason: 'stale-multi-day-local-state',
    };
  }

  return {
    needsSync: false,
    forceResync: false,
    localUpdatedMs,
    reason: 'fresh',
  };
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

interface SingleRestoreAttemptResult {
  outcome: 'hydrated' | 'no-restore-needed' | 'server-evicted' | 'transient-error';
  errorMessage?: string;
  httpStatus?: number;
}

function persistWorkspaceSnapshotToStorage(
  st: NonNullable<WorkspaceRestoreResponse['snapshot']>,
  serverMs: number,
  sourceLabel: string,
  evicted: boolean
): void {
  const isCleared = st.datasetState === 'cleared';
  if (Array.isArray(st.onus) && (st.onus.length > 0 || isCleared)) {
    writeSafeStorage('olt_custom_onus_v1', JSON.stringify(st.onus));
  }
  if (Array.isArray(st.customers) && (st.customers.length > 0 || isCleared)) {
    const enhanced = applyLifetimeSpeedPrefs(st.customers);
    writeSafeStorage('olt_customers_v1', JSON.stringify(enhanced));
  }
  if (Array.isArray(st.vlans) && st.vlans.length > 0) {
    writeSafeStorage('olt_vlans_v1', JSON.stringify(st.vlans));
  }
  if (Array.isArray(st.dbaProfiles) && st.dbaProfiles.length > 0) {
    writeSafeStorage('olt_dba_v1', JSON.stringify(st.dbaProfiles));
  }
  if (st.ponThresholds) {
    savePonThresholds(st.ponThresholds);
  }
  if (st.billingSummary) {
    writeSafeStorage('olt_billing_summary_v1', JSON.stringify(st.billingSummary));
  }
  if (st.oltPortalUrl) {
    writeSafeStorage('olt_portal_url', st.oltPortalUrl);
  }
  if (st.primaryCustomerUrl) {
    writeSafeStorage('olt_primary_customer_url_v1', st.primaryCustomerUrl);
  }
  if (st.activeTab) {
    writeSafeStorage('olt_active_tab_v1', st.activeTab);
  }
  if (st.datasetState) {
    writeSafeStorage(DATASET_STATE_KEY, st.datasetState);
  } else if (Array.isArray(st.onus) || Array.isArray(st.customers) || st.billingSummary) {
    writeSafeStorage(DATASET_STATE_KEY, 'custom');
  }
  if (serverMs > 0) {
    writeSafeStorage(WORKSPACE_UPDATED_AT_KEY, String(serverMs));
  }
  writeSafeStorage(WORKSPACE_STATUS_KEY, 'synced');

  if (evicted) {
    recordAppDiagnosticLog({
      severity: 'WARNING',
      category: 'storage-eviction',
      module: 'PWA/STORAGE',
      message: `Restored workspace snapshot from ${sourceLabel} after local browser storage eviction or empty state.`,
      details: {
        source: sourceLabel,
        customers: Array.isArray(st.customers) ? st.customers.length : 0,
        onus: Array.isArray(st.onus) ? st.onus.length : 0,
      },
    });
  }

  clearPendingServerResync();
}

function mergeWorkspaceSnapshots(
  primary: NonNullable<WorkspaceRestoreResponse['snapshot']>,
  secondary: NonNullable<WorkspaceRestoreResponse['snapshot']> | null | undefined
): NonNullable<WorkspaceRestoreResponse['snapshot']> {
  if (!secondary) return primary;
  const isCleared = primary.datasetState === 'cleared';
  const primaryOnus = Array.isArray(primary.onus) ? primary.onus : [];
  const secondaryOnus = Array.isArray(secondary.onus) ? secondary.onus : [];
  const primaryCusts = Array.isArray(primary.customers) ? primary.customers : [];
  const secondaryCusts = Array.isArray(secondary.customers) ? secondary.customers : [];
  return {
    ...secondary,
    ...primary,
    onus: primaryOnus.length > 0 || isCleared ? primary.onus : secondaryOnus.length > 0 ? secondary.onus : primary.onus,
    customers:
      primaryCusts.length > 0 || isCleared
        ? primary.customers
        : secondaryCusts.length > 0
        ? secondary.customers
        : primary.customers,
    vlans:
      Array.isArray(primary.vlans) && primary.vlans.length > 0 ? primary.vlans : secondary.vlans,
    dbaProfiles:
      Array.isArray(primary.dbaProfiles) && primary.dbaProfiles.length > 0
        ? primary.dbaProfiles
        : secondary.dbaProfiles,
    ponThresholds: primary.ponThresholds || secondary.ponThresholds,
    billingSummary: primary.billingSummary || secondary.billingSummary,
    oltPortalUrl: primary.oltPortalUrl || secondary.oltPortalUrl,
    primaryCustomerUrl: primary.primaryCustomerUrl || secondary.primaryCustomerUrl,
  };
}

async function attemptSingleWorkspaceRestore(
  localUpdatedMs: number,
  forceResync: boolean
): Promise<SingleRestoreAttemptResult> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), PREMOUNT_SYNC_TIMEOUT_MS);

  const tryFirestoreAndChunkedFallback = async (
    reason: string
  ): Promise<SingleRestoreAttemptResult | null> => {
    if (auth.currentUser) {
      try {
        const clientSnap = await loadWorkspaceSnapshotClientFromFirestore({ preferServer: true });
        const st = clientSnap.snapshot as WorkspaceRestoreResponse['snapshot'] | null;
        const hasCoreData = Boolean(
          st &&
            ((Array.isArray(st.onus) && st.onus.length > 0) ||
              (Array.isArray(st.customers) && st.customers.length > 0) ||
              st.ponThresholds ||
              st.billingSummary)
        );
        if (st && hasCoreData) {
          const shouldApply =
            forceResync || localUpdatedMs <= 0 || clientSnap.updatedAtMs > localUpdatedMs;
          if (!shouldApply) {
            if (forceResync) clearPendingServerResync();
            writeSafeStorage(WORKSPACE_STATUS_KEY, 'synced');
            return { outcome: 'no-restore-needed' };
          }
          persistWorkspaceSnapshotToStorage(
            st,
            clientSnap.updatedAtMs,
            'firestore-client',
            localUpdatedMs <= 0
          );
          return { outcome: 'hydrated' };
        }
      } catch {
        // Fall through to chunked-restore strategy
      }
    }

    const chunked = await executeChunkedRestoreStrategy({
      triggerReason: reason,
      persistToLocalStorage: true,
    });
    if (chunked.hydrated) {
      return { outcome: 'hydrated' };
    }
    return null;
  };

  try {
    // Allow Firebase Auth persistence up to 700ms to settle so bearer token can query Firestore
    const authReadyFn = (auth as unknown as { authStateReady?: () => Promise<void> }).authStateReady;
    if (typeof authReadyFn === 'function') {
      await Promise.race([
        authReadyFn.call(auth).catch(() => undefined),
        waitMs(700),
      ]);
    }

    const idToken = auth.currentUser
      ? await auth.currentUser.getIdToken().catch(() => null)
      : null;

    const queryUrl = `/api/workspace/restore?clientUpdatedAt=${encodeURIComponent(
      String(localUpdatedMs || '')
    )}${forceResync ? '&forceResync=1' : ''}`;

    const res = await fetch(queryUrl, {
      cache: 'no-store',
      headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
      signal: controller.signal,
    });

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isBadOrNotFound =
      !res.ok || isInvalidOrPageNotFoundResponse(res.status, contentType);
    if (isBadOrNotFound) {
      const recovered = await tryFirestoreAndChunkedFallback(
        `api-workspace-restore-http-${res.status}`
      );
      if (recovered) return recovered;
      return {
        outcome: 'transient-error',
        httpStatus: res.status,
        errorMessage: `Unexpected response (HTTP ${res.status}, type=${contentType || 'unknown'})`,
      };
    }

    const ws = (await res.json().catch(() => null)) as WorkspaceRestoreResponse | null;
    if (!ws) {
      const recovered = await tryFirestoreAndChunkedFallback('empty-workspace-restore-json');
      if (recovered) return recovered;
      return { outcome: 'transient-error', errorMessage: 'Empty JSON response' };
    }

    let chosenSnapshot = ws.ok && ws.snapshot ? ws.snapshot : null;
    let chosenMs = chosenSnapshot
      ? ws.updatedAtMs ||
        chosenSnapshot.updatedAtMs ||
        (chosenSnapshot.updatedAt ? Date.parse(chosenSnapshot.updatedAt) : 0) ||
        0
      : 0;
    let chosenSource = ws.source || 'server';

    // Always compare against fresh Firestore client snapshot when signed into Firebase
    if (auth.currentUser) {
      try {
        const clientSnap = await loadWorkspaceSnapshotClientFromFirestore({ preferServer: true });
        const fsSt = clientSnap.snapshot as WorkspaceRestoreResponse['snapshot'] | null;
        const fsHasCore = Boolean(
          fsSt &&
            ((fsSt.datasetState && fsSt.datasetState !== 'demo') ||
              (Array.isArray(fsSt.onus) && fsSt.onus.length > 0) ||
              (Array.isArray(fsSt.customers) && fsSt.customers.length > 0) ||
              fsSt.ponThresholds ||
              fsSt.billingSummary)
        );
        if (fsSt && fsHasCore) {
          if (!chosenSnapshot || clientSnap.updatedAtMs > chosenMs) {
            chosenSnapshot = mergeWorkspaceSnapshots(fsSt, chosenSnapshot);
            chosenMs = Math.max(clientSnap.updatedAtMs, chosenMs);
            chosenSource = 'firestore-client';
          } else {
            chosenSnapshot = mergeWorkspaceSnapshots(chosenSnapshot, fsSt);
          }
        }
      } catch {
        // Ignore client Firestore fallback error if offline/unverified
      }
    }

    if (!chosenSnapshot) {
      const recovered = await tryFirestoreAndChunkedFallback(
        ws.source === 'none' ? 'workspace-snapshot-missing' : 'workspace-restore-empty'
      );
      if (recovered) return recovered;
      if (forceResync && ws.source === 'none') {
        clearPendingServerResync();
      }
      return {
        outcome: ws.evicted ? 'server-evicted' : 'no-restore-needed',
      };
    }

    const st = chosenSnapshot;
    const serverMs = chosenMs;
    const shouldHydrate =
      forceResync || localUpdatedMs <= 0 || serverMs > localUpdatedMs || Boolean(ws.shouldRestore && serverMs >= localUpdatedMs);

    if (!shouldHydrate) {
      if (forceResync) clearPendingServerResync();
      writeSafeStorage(WORKSPACE_STATUS_KEY, 'synced');
      return { outcome: 'no-restore-needed' };
    }

    const hasRestorablePayload = Boolean(
      (st.datasetState && st.datasetState !== 'demo') ||
        (Array.isArray(st.onus) && st.onus.length > 0) ||
        (Array.isArray(st.customers) && st.customers.length > 0) ||
        st.ponThresholds ||
        st.billingSummary
    );

    if (!hasRestorablePayload) {
      const recovered = await tryFirestoreAndChunkedFallback('empty-workspace-snapshot-payload');
      if (recovered) return recovered;
      if (forceResync) clearPendingServerResync();
      return { outcome: ws.evicted ? 'server-evicted' : 'no-restore-needed' };
    }

    persistWorkspaceSnapshotToStorage(
      st,
      serverMs,
      chosenSource,
      Boolean(ws.evicted || localUpdatedMs <= 0)
    );
    return { outcome: 'hydrated' };
  } catch (err) {
    const recovered = await tryFirestoreAndChunkedFallback('workspace-restore-network-error');
    if (recovered) return recovered;
    return {
      outcome: 'transient-error',
      errorMessage: err instanceof Error ? err.message : 'Network or timeout error',
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function syncWorkspaceState(options?: {
  forceResync?: boolean;
  localUpdatedMs?: number;
}): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }

  const forceResync = Boolean(options?.forceResync) || hasPendingServerResync();
  const localUpdatedMs = forceResync ? 0 : options?.localUpdatedMs ?? 0;

  let lastErrorMessage = 'Unknown network error';
  let lastHttpStatus: number | undefined;

  for (let attempt = 0; attempt <= RESTORE_RETRY_BACKOFF_MS.length; attempt++) {
    if (attempt > 0) {
      const backoffMs = RESTORE_RETRY_BACKOFF_MS[attempt - 1];
      await waitMs(backoffMs);
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return false;
      }
    }

    const result = await attemptSingleWorkspaceRestore(localUpdatedMs, forceResync);

    if (result.outcome === 'hydrated') {
      if (attempt > 0) {
        recordAppDiagnosticLog({
          severity: 'INFO',
          category: 'recovery',
          module: 'PWA/SYNC',
          message: `Workspace restore succeeded on backoff retry #${attempt} (${RESTORE_RETRY_BACKOFF_MS[attempt - 1] / 1000}s delay).`,
          details: { attempt, delayMs: RESTORE_RETRY_BACKOFF_MS[attempt - 1] },
        });
      }
      window.dispatchEvent(new CustomEvent('olt-workspace-synced'));
      return true;
    }

    if (result.outcome === 'no-restore-needed') {
      return false;
    }

    if (result.outcome === 'server-evicted') {
      writeSafeStorage(WORKSPACE_STATUS_KEY, 'evicted');
      recordAppDiagnosticLog({
        severity: 'WARNING',
        category: 'storage-eviction',
        module: 'PWA/STORAGE',
        message: 'Workspace marked as evicted: server reported no valid local or remote snapshot.',
      });
      return false;
    }

    lastErrorMessage = result.errorMessage || lastErrorMessage;
    lastHttpStatus = result.httpStatus;

    if (attempt < RESTORE_RETRY_BACKOFF_MS.length) {
      const nextDelayMs = RESTORE_RETRY_BACKOFF_MS[attempt];
      recordAppDiagnosticLog({
        severity: 'NOTICE',
        category: 'sync-failure',
        module: 'PWA/SYNC',
        message: `Initial workspace restore attempt ${attempt + 1} failed (${lastErrorMessage}); retrying in ${nextDelayMs / 1000}s.`,
        details: {
          attempt: attempt + 1,
          nextRetryMs: nextDelayMs,
          ...(lastHttpStatus ? { status: lastHttpStatus } : {}),
        },
      });
    }
  }

  // Only mark the workspace as 'evicted' after initial fetch + 1s, 3s, 5s retries all fail
  const localMissingOrEmpty =
    forceResync || localUpdatedMs <= 0 || !readSafeStorage(DATASET_STATE_KEY);
  if (localMissingOrEmpty) {
    writeSafeStorage(WORKSPACE_STATUS_KEY, 'evicted');
    window.dispatchEvent(
      new CustomEvent('olt-workspace-evicted', {
        detail: {
          retriesMs: [...RESTORE_RETRY_BACKOFF_MS],
          error: lastErrorMessage,
          timestamp: Date.now(),
        },
      })
    );
  }

  recordAppDiagnosticLog({
    severity: 'ERROR',
    category: localMissingOrEmpty ? 'storage-eviction' : 'sync-failure',
    module: localMissingOrEmpty ? 'PWA/STORAGE' : 'PWA/SYNC',
    message: localMissingOrEmpty
      ? `Workspace marked as evicted after progressive backoff retries (1s, 3s, 5s) failed: ${lastErrorMessage}`
      : `Failed to sync workspace snapshot after progressive backoff retries (1s, 3s, 5s): ${lastErrorMessage}`,
    details: {
      forceResync,
      retries: RESTORE_RETRY_BACKOFF_MS.join(','),
      ...(lastHttpStatus ? { status: lastHttpStatus } : {}),
      markedEvicted: localMissingOrEmpty,
    },
  });

  return false;
}

let recoverListenerBound = false;
let recoverSyncInFlight: Promise<void> | null = null;
let lastRecoverSyncAt = 0;

function bindRecoverConnectionListener(): void {
  if (recoverListenerBound || typeof window === 'undefined') return;
  recoverListenerBound = true;

  window.addEventListener('olt-recover-connection', () => {
    const now = Date.now();
    if (recoverSyncInFlight || now - lastRecoverSyncAt < 1500) return;
    lastRecoverSyncAt = now;
    recoverSyncInFlight = (async () => {
      try {
        const hydrated = await syncWorkspaceState({ forceResync: true });
        if (hydrated) {
          recordAppDiagnosticLog({
            severity: 'INFO',
            category: 'recovery',
            module: 'PWA/SYNC',
            message: 'Connection recovered via Background Sync; dashboard state rehydrated from server snapshot.',
          });
          window.dispatchEvent(new CustomEvent('olt-workspace-synced'));
        }
      } finally {
        recoverSyncInFlight = null;
      }
    })();
  });
}

function ensurePwaBoot(): StorageIntegrityResult | null {
  let integrity: StorageIntegrityResult | null = null;
  // storage-integrity-check: validate localStorage and IndexedDB schemas against latest app version
  try {
    integrity = runStorageIntegrityCheck();
    if (
      integrity.repairedKeys.length > 0 ||
      integrity.removedKeys.length > 0 ||
      integrity.forceServerResync
    ) {
      console.info(
        `[storage-integrity-check] Schema v${APP_STORAGE_SCHEMA_VERSION} healed ${integrity.repairedKeys.length} key(s), cleared ${integrity.removedKeys.length} key(s)${
          integrity.forceServerResync
            ? `, forcing server snapshot resync (${integrity.resyncReasons.join(', ') || 'marker-inconsistency'})`
            : ''
        }.`
      );
    }
  } catch (err) {
    console.warn('[storage-integrity-check] Non-fatal storage check fallback:', err);
  }

  bindRecoverConnectionListener();

  // Register Service Worker + Persistent Storage + Wake-Up Guard immediately on load
  bootPwaRuntime({ skipStorageIntegrityCheck: true });
  return integrity;
}

// Tier 1 Google Maps Platform Demo Key Quota Defense
(window as Window & { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};
const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

function bootstrapApplication(): void {
  const rootEl = document.getElementById('root');
  if (!rootEl) return;

  try {
    (window as Window & { __OLT_APP_MOUNTED__?: boolean }).__OLT_APP_MOUNTED__ = true;
    try {
      sessionStorage.removeItem('olt_auto_healed_once_v1');
      sessionStorage.removeItem('olt_soft_reload_once_v1');
    } catch {
      // Ignore storage errors
    }
    createRoot(rootEl).render(
      <StrictMode>
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </StrictMode>
    );
  } catch (renderErr) {
    console.error('[bootstrap] React mount failed:', renderErr);
    rootEl.innerHTML =
      '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0C0926;color:#f1f5f9;padding:24px;text-align:center;font-family:system-ui,sans-serif"><div><h3 style="margin:0 0 8px">অ্যাপ চালু হতে সমস্যা হয়েছে</h3><p style="font-size:12px;color:#94a3b8;margin:0 0 16px">নিচের বাটনে চাপ দিয়ে ক্যাশ পরিষ্কার করে আবার চালু করুন।</p><button onclick="window.__oltRepairAndReload ? window.__oltRepairAndReload() : location.reload()" style="background:#2563eb;color:#fff;border:none;border-radius:10px;padding:10px 18px;font-weight:600;cursor:pointer">Repair Cache &amp; Reload</button></div></div>';
  }

  // Run storage integrity check, PWA boot, and remote workspace hydration asynchronously after mount
  window.setTimeout(() => {
    try {
      const integrity = ensurePwaBoot();
      const stateCheck = detectEmptyOrInconsistentState(integrity);
      if (stateCheck.needsSync) {
        void syncWorkspaceState({
          forceResync: stateCheck.forceResync,
          localUpdatedMs: stateCheck.localUpdatedMs,
        });
      }
    } catch (err) {
      console.warn('[bootstrap] Background sync skipped:', err);
    }
  }, 0);
}

bootstrapApplication();
