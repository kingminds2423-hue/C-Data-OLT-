import { useCallback, useEffect, useState } from 'react';
import {
  recordAppDiagnosticLog,
  runStorageIntegrityCheck,
  type StorageIntegrityResult,
} from './storageIntegrityCheck';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type PwaSwStatus = 'checking' | 'registering' | 'active' | 'error' | 'unsupported';
export type PwaManifestStatus = 'checking' | 'valid' | 'invalid';
export type PwaInstallAttemptStatus =
  | 'idle'
  | 'prompting'
  | 'accepted'
  | 'dismissed'
  | 'unavailable'
  | 'failed';

export type PwaFailureReason =
  | 'iframe-context'
  | 'dev-proxy-auth-block'
  | 'prompt-dismissed'
  | 'prompt-error'
  | 'sw-error'
  | 'manifest-invalid'
  | 'no-prompt-available'
  | 'ios-manual'
  | null;

export interface PwaManifestDiagnostics {
  id?: string;
  name?: string;
  shortName?: string;
  startUrl?: string;
  scope?: string;
  display?: string;
  iconsCount: number;
  has192: boolean;
  has512: boolean;
  hasMaskable: boolean;
  error?: string;
}

interface PwaSharedState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isInIframe: boolean;
  isAiStudioWrapper: boolean;
  isSecureContext: boolean;
  isDevPreviewHost: boolean;
  suggestedSharedUrl: string | null;
  publicManifestReachable: boolean | null;
  updateAvailable: boolean;
  updateVersion: string | null;
  updateToastDismissed: boolean;
  updatingApp: boolean;
  resettingCache: boolean;
  isOnline: boolean;
  swStatus: PwaSwStatus;
  swError: string | null;
  manifestStatus: PwaManifestStatus;
  manifestDetails: PwaManifestDiagnostics | null;
  storagePersisted: boolean | null;
  installAttemptStatus: PwaInstallAttemptStatus;
  failureReason: PwaFailureReason;
  failureMessage: string | null;
  helperModalOpen: boolean;
  isRechecking: boolean;
  serverState: 'online' | 'waking' | 'offline';
}

const DISMISS_SESSION_KEY = 'pwa_install_helper_dismissed_v1';
const STRUGGLE_COUNT_KEY = 'pwa_install_struggle_count_v1';

const detectStandalone = (): boolean => {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
};

const detectIframe = (): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
};

const initialUa = typeof window !== 'undefined' ? window.navigator.userAgent.toLowerCase() : '';
const initialHost = typeof window !== 'undefined' ? window.location.hostname : '';
const initialOrigin = typeof window !== 'undefined' ? window.location.origin : '';
const initialReferrer = typeof document !== 'undefined' ? document.referrer.toLowerCase() : '';
const initialIsDevHost = initialHost.startsWith('ais-dev-');
const initialIsAiStudioWrapper =
  initialHost.includes('aistudio.google.com') ||
  initialReferrer.includes('aistudio.google.com') ||
  detectIframe();
const initialSharedUrl =
  initialIsDevHost && initialOrigin
    ? initialOrigin.replace('://ais-dev-', '://ais-pre-')
    : null;

let sharedState: PwaSharedState = {
  deferredPrompt: null,
  isInstalled: detectStandalone(),
  isIOS: /iphone|ipad|ipod/.test(initialUa),
  isAndroid: /android/.test(initialUa),
  isInIframe: detectIframe(),
  isAiStudioWrapper: initialIsAiStudioWrapper,
  isSecureContext: typeof window !== 'undefined' ? Boolean(window.isSecureContext) : true,
  isDevPreviewHost: initialIsDevHost,
  suggestedSharedUrl: initialSharedUrl,
  publicManifestReachable: null,
  updateAvailable: false,
  updateVersion: null,
  updateToastDismissed: false,
  updatingApp: false,
  resettingCache: false,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  swStatus:
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? 'checking' : 'unsupported',
  swError: null,
  manifestStatus: 'checking',
  manifestDetails: null,
  storagePersisted: null,
  installAttemptStatus: 'idle',
  failureReason: null,
  failureMessage: null,
  helperModalOpen: false,
  isRechecking: false,
  serverState: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online',
};

const listeners = new Set<() => void>();
let bootInitialized = false;
let updateServiceWorkerFn: ((reloadPage?: boolean) => Promise<void>) | undefined;
let checkUpdateViaChannelFn: (() => Promise<boolean>) | undefined;

function emitState(patch: Partial<PwaSharedState>) {
  sharedState = { ...sharedState, ...patch };
  listeners.forEach((fn) => fn());
}

function wasDismissedThisSession(): boolean {
  try {
    return sessionStorage.getItem(DISMISS_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function recordStruggleAttempt(): number {
  try {
    const prev = Number(localStorage.getItem(STRUGGLE_COUNT_KEY) || '0') || 0;
    const next = prev + 1;
    localStorage.setItem(STRUGGLE_COUNT_KEY, String(next));
    return next;
  } catch {
    return 1;
  }
}

function clearStruggleCount() {
  try {
    localStorage.removeItem(STRUGGLE_COUNT_KEY);
  } catch {
    // ignore storage errors
  }
}

async function runInstallDiagnosticsInternal(autoOpenOnError = false): Promise<void> {
  if (typeof window === 'undefined') return;
  emitState({ isRechecking: true });

  let manifestStatus: PwaManifestStatus = 'checking';
  let manifestDetails: PwaManifestDiagnostics = {
    iconsCount: 0,
    has192: false,
    has512: false,
    hasMaskable: false,
  };

  try {
    const res = await fetch('/manifest.json', { cache: 'no-store', credentials: 'include' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} loading /manifest.json`);
    }
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (ctype.includes('text/html')) {
      throw new Error('Proxy returned HTML instead of manifest JSON (auth required).');
    }
    const json = (await res.json()) as {
      id?: string;
      name?: string;
      short_name?: string;
      start_url?: string;
      scope?: string;
      display?: string;
      icons?: Array<{ src?: string; sizes?: string; purpose?: string }>;
    };
    const icons = Array.isArray(json.icons) ? json.icons : [];
    const has192 = icons.some((i) => String(i.sizes || '').includes('192x192'));
    const has512 = icons.some((i) => String(i.sizes || '').includes('512x512'));
    const hasMaskable = icons.some((i) => String(i.purpose || '').includes('maskable'));

    manifestDetails = {
      id: json.id,
      name: json.name,
      shortName: json.short_name,
      startUrl: json.start_url,
      scope: json.scope,
      display: json.display,
      iconsCount: icons.length,
      has192,
      has512,
      hasMaskable,
    };

    if (!json.start_url || !has192 || !has512 || !json.display) {
      manifestStatus = 'invalid';
      manifestDetails.error = 'Manifest is missing required standalone display or 192/512 PNG icons.';
    } else {
      manifestStatus = 'valid';
    }
  } catch (err) {
    manifestStatus = 'invalid';
    manifestDetails = {
      ...manifestDetails,
      error: err instanceof Error ? err.message : 'Unable to parse /manifest.json',
    };
  }

  // Test if Google's WebAPK Minting Server can fetch /manifest.json without user cookies
  let publicManifestReachable: boolean | null = null;
  try {
    const pubRes = await fetch('/manifest.json', {
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'manual',
    });
    const pubType = (pubRes.headers.get('content-type') || '').toLowerCase();
    publicManifestReachable =
      pubRes.ok && (pubType.includes('json') || pubType.includes('manifest'));
  } catch {
    publicManifestReachable = false;
  }

  let swStatus: PwaSwStatus = sharedState.swStatus;
  let swError: string | null = sharedState.swError;
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.active || navigator.serviceWorker.controller) {
        swStatus = 'active';
        swError = null;
      } else if (reg?.installing || reg?.waiting) {
        swStatus = 'registering';
      } else if (swStatus !== 'error') {
        swStatus = 'registering';
      }
    } catch (err) {
      swStatus = 'error';
      swError = err instanceof Error ? err.message : 'Service Worker check failed';
    }
  } else {
    swStatus = 'unsupported';
    swError = 'This browser or WebView does not support Service Workers.';
  }

  let storagePersisted: boolean | null = sharedState.storagePersisted;
  try {
    if (navigator.storage && typeof navigator.storage.persisted === 'function') {
      storagePersisted = await navigator.storage.persisted();
    }
  } catch {
    // ignore storage permission check errors
  }

  const devProxyBlocked =
    manifestStatus === 'valid' &&
    publicManifestReachable === false &&
    (sharedState.isDevPreviewHost || window.location.hostname.endsWith('.run.app'));

  const detectedReason: PwaFailureReason =
    manifestStatus === 'invalid'
      ? 'manifest-invalid'
      : swStatus === 'error'
      ? 'sw-error'
      : devProxyBlocked
      ? 'dev-proxy-auth-block'
      : sharedState.failureReason;

  const shouldAutoOpen =
    autoOpenOnError &&
    !sharedState.isInstalled &&
    !sharedState.isInIframe &&
    !sharedState.isAiStudioWrapper &&
    !wasDismissedThisSession() &&
    (manifestStatus === 'invalid' || swStatus === 'error');

  emitState({
    manifestStatus,
    manifestDetails,
    publicManifestReachable,
    swStatus,
    swError,
    storagePersisted,
    isRechecking: false,
    ...(detectedReason ? { failureReason: detectedReason } : {}),
    ...(shouldAutoOpen
      ? {
          installAttemptStatus: 'failed',
          failureMessage: manifestDetails.error || swError || 'PWA install check failed.',
          helperModalOpen: true,
        }
      : {}),
  });
}

let wakeRetryTimer: number | null = null;

async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      const already = await navigator.storage.persisted();
      if (!already) {
        const granted = await navigator.storage.persist();
        emitState({ storagePersisted: granted });
        if (!granted) {
          try {
            if (!sessionStorage.getItem('olt_logged_storage_nonpersistent_v1')) {
              sessionStorage.setItem('olt_logged_storage_nonpersistent_v1', '1');
              recordAppDiagnosticLog({
                severity: 'WARNING',
                category: 'storage-eviction',
                module: 'PWA/STORAGE',
                message: 'Browser declined persistent storage lock; browser may evict offline caches under low-disk pressure.',
              });
            }
          } catch {
            // ignore sessionStorage check errors
          }
        }
      } else {
        emitState({ storagePersisted: true });
      }
    }
  } catch {
    // Ignore storage persistence errors
  }
}

let activeHealthPing: Promise<boolean> | null = null;

async function pingBackendHealth(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    emitState({ serverState: 'offline' });
    return false;
  }
  if (activeHealthPing) return activeHealthPing;

  activeHealthPing = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const abortTid = controller ? window.setTimeout(() => controller.abort(), 3200) : null;
    try {
      const res = await fetch(`/health?__p=${Date.now()}`, {
        cache: 'no-store',
        credentials: 'include',
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (abortTid !== null) window.clearTimeout(abortTid);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && ct.includes('application/json')) {
        const wasWaking = sharedState.serverState !== 'online';
        emitState({ serverState: 'online' });
        if (wakeRetryTimer !== null) {
          window.clearTimeout(wakeRetryTimer);
          wakeRetryTimer = null;
        }
        if (wasWaking) {
          window.dispatchEvent(new CustomEvent('olt-server-awake'));
          navigator.serviceWorker?.controller?.postMessage({ type: 'WARM_SHELL' });
        }
        return true;
      }
    } catch {
      if (abortTid !== null) window.clearTimeout(abortTid);
      // Container cold-starting or temporarily unreachable
    }

    emitState({ serverState: navigator.onLine ? 'waking' : 'offline' });
    if (navigator.onLine && wakeRetryTimer === null) {
      wakeRetryTimer = window.setTimeout(() => {
        wakeRetryTimer = null;
        void pingBackendHealth();
      }, 2400);
    }
    return false;
  })();

  try {
    return await activeHealthPing;
  } finally {
    activeHealthPing = null;
  }
}

let storageIntegrityResult: StorageIntegrityResult | null = null;

export function ensurePwaBoot(options?: { skipStorageIntegrityCheck?: boolean }): StorageIntegrityResult | null {
  if (!options?.skipStorageIntegrityCheck && !storageIntegrityResult) {
    try {
      storageIntegrityResult = runStorageIntegrityCheck();
    } catch {
      storageIntegrityResult = null;
    }
  }
  initPwaBoot();
  return storageIntegrityResult;
}

function initPwaBoot() {
  if (bootInitialized || typeof window === 'undefined') return;
  bootInitialized = true;

  let wasOffline = typeof navigator !== 'undefined' ? !navigator.onLine : false;

  const triggerRecoverConnectionSync = async (fromOfflineTransition: boolean) => {
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready.catch(() => undefined);
        const syncReg = reg as (ServiceWorkerRegistration & {
          sync?: { register: (tag: string) => Promise<void> };
        }) | undefined;
        let registered = false;
        if (syncReg?.sync && typeof syncReg.sync.register === 'function') {
          try {
            await syncReg.sync.register('recover-connection');
            registered = true;
          } catch {
            registered = false;
          }
        }
        const worker = reg?.active || navigator.serviceWorker.controller;
        worker?.postMessage({
          type: 'REGISTER_RECOVER_SYNC',
          triggerImmediate: !registered || fromOfflineTransition,
        });
      }
    } catch {
      // Fallback directly to window recovery event
    }
    if (fromOfflineTransition) {
      window.dispatchEvent(
        new CustomEvent('olt-recover-connection', {
          detail: { source: 'offline-to-online' },
        })
      );
    }
  };

  const handleOnline = () => {
    const transitionedFromOffline = wasOffline;
    wasOffline = false;
    emitState({ isOnline: true });
    void pingBackendHealth();
    if (transitionedFromOffline) {
      void triggerRecoverConnectionSync(true);
    }
  };
  const handleOffline = () => {
    wasOffline = true;
    emitState({ isOnline: false, serverState: 'offline' });
    void triggerRecoverConnectionSync(false);
  };
  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  let lastResumeCheckAt = 0;
  const handleAppResume = () => {
    const now = Date.now();
    if (now - lastResumeCheckAt < 2500) return;
    lastResumeCheckAt = now;
    void pingBackendHealth().then((isAwake) => {
      // Only probe /sw.js update AFTER /health confirms server is awake (avoid Cloud Run splash HTML)
      if (isAwake && 'serviceWorker' in navigator) {
        void navigator.serviceWorker
          .getRegistration()
          .then((r) => r?.update())
          .catch(() => undefined);
      }
    });
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      handleAppResume();
    }
  });
  window.addEventListener('pageshow', () => {
    handleAppResume();
  });
  window.addEventListener('focus', () => {
    handleAppResume();
  });

  // Gentle 3.5-minute keep-alive while foregrounded so Cloud Run stays warm during active shifts
  window.setInterval(() => {
    if (document.visibilityState === 'visible' && navigator.onLine) {
      void pingBackendHealth();
    }
  }, 210 * 1000);

  void pingBackendHealth();
  void requestPersistentStorage();

  const standaloneMq = window.matchMedia('(display-mode: standalone)');
  const handleDisplayModeChange = (ev: MediaQueryListEvent) => {
    if (ev.matches) {
      clearStruggleCount();
      emitState({ isInstalled: true, helperModalOpen: false, deferredPrompt: null });
    }
  };
  if (typeof standaloneMq.addEventListener === 'function') {
    standaloneMq.addEventListener('change', handleDisplayModeChange);
  }

  try {
    if (typeof performance !== 'undefined' && typeof performance.setResourceTimingBufferSize === 'function') {
      performance.setResourceTimingBufferSize(1200);
    }
  } catch {
    // Ignore unsupported performance API
  }

  // Register unified self-contained Service Worker (/sw.js) in both dev and prod
  const warmLoadedResources = async (targetWorker?: ServiceWorker | null) => {
    try {
      const reg = await navigator.serviceWorker.ready;
      const worker = targetWorker || reg.active || navigator.serviceWorker.controller;
      if (!worker) return;
      worker.postMessage({ type: 'WARM_SHELL' });
      const entries =
        typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function'
          ? (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
          : [];
      const domTags =
        typeof document !== 'undefined'
          ? Array.from(document.querySelectorAll('script[src], link[href]')).map(
              (el) => (el as HTMLScriptElement).src || (el as HTMLLinkElement).href
            )
          : [];
      let manifestUrls: string[] = [];
      if (sharedState.serverState === 'online' && navigator.onLine !== false) {
        try {
          const mfRes = await fetch('/api/pwa/precache-manifest', {
            cache: 'no-store',
            credentials: 'same-origin',
          });
          if (mfRes.ok) {
            const mfJson = (await mfRes.json()) as { urls?: unknown };
            if (Array.isArray(mfJson?.urls)) {
              manifestUrls = mfJson.urls.filter(
                (u): u is string => typeof u === 'string' && u.startsWith('/')
              );
            }
          }
        } catch {
          // Ignore precache manifest fetch errors while waking
        }
      }
      const rawUrls = [
        ...entries.map((e) => e.name),
        ...domTags,
        ...manifestUrls,
        '/src/main.tsx',
        '/src/App.tsx',
        '/src/index.css',
      ];
      const urls = Array.from(new Set(rawUrls))
        .filter((name) => {
          try {
            const u = new URL(name, window.location.origin);
            return (
              (u.origin === window.location.origin &&
                !u.pathname.startsWith('/api/') &&
                !u.pathname.startsWith('/cgi/') &&
                !u.pathname.startsWith('/html/') &&
                u.pathname !== '/health' &&
                u.pathname !== '/sw.js' &&
                u.pathname !== '/dev-sw.js') ||
              u.origin === 'https://fonts.googleapis.com' ||
              u.origin === 'https://fonts.gstatic.com'
            );
          } catch {
            return false;
          }
        })
        .slice(0, 600);
      for (let i = 0; i < urls.length; i += 150) {
        worker.postMessage({ type: 'WARM_URLS', urls: urls.slice(i, i + 150) });
      }
    } catch {
      // Ignore warm-up errors
    }
  };

  if ('serviceWorker' in navigator) {
    let activeReg: ServiceWorkerRegistration | null = null;
    let refreshingOnControllerChange = false;
    let connectedPorts: MessagePort[] = [];

    let lastLoggedUpdateVersion: string | null = null;
    const announceUpdateAvailable = (version?: string | null, detail?: unknown) => {
      const versionKey = version || 'pending';
      if (lastLoggedUpdateVersion !== versionKey) {
        lastLoggedUpdateVersion = versionKey;
        recordAppDiagnosticLog({
          severity: 'NOTICE',
          category: 'version-mismatch',
          module: 'PWA/SW',
          message: `New Service Worker deployment detected (${version || 'updated bundle'}); prompting user to refresh.`,
          details: version ? { version } : undefined,
        });
      }
      emitState({
        updateAvailable: true,
        updateToastDismissed: false,
        ...(version ? { updateVersion: version } : {}),
      });
      window.dispatchEvent(
        new CustomEvent('olt-sw-update-available', {
          detail: detail || { version: version || null, timestamp: Date.now() },
        })
      );
    };

    const connectUpdateMessageChannel = (worker?: ServiceWorker | null) => {
      if (!worker || typeof MessageChannel === 'undefined') return;
      try {
        const channel = new MessageChannel();
        connectedPorts.push(channel.port1);
        channel.port1.onmessage = (msgEvent: MessageEvent) => {
          const payload = msgEvent.data;
          if (!payload || typeof payload !== 'object') return;
          if (payload.type === 'SW_UPDATE_AVAILABLE') {
            announceUpdateAvailable(
              typeof payload.version === 'string' ? payload.version : null,
              payload
            );
          } else if (payload.type === 'UPDATE_CHANNEL_READY' && payload.updateAvailable) {
            announceUpdateAvailable(
              typeof payload.version === 'string' ? payload.version : null,
              payload
            );
          }
        };
        channel.port1.start?.();
        worker.postMessage(
          { type: 'REGISTER_UPDATE_CHANNEL', timestamp: Date.now() },
          [channel.port2]
        );
      } catch {
        // Ignore MessageChannel unsupported/detached worker errors
      }
    };

    const checkForUpdateViaMessageChannel = async (): Promise<boolean> => {
      try {
        const reg = activeReg || (await navigator.serviceWorker.getRegistration().catch(() => undefined));
        if (!reg) return false;
        if (reg.waiting) {
          announceUpdateAvailable(sharedState.updateVersion, { source: 'waiting-worker' });
          return true;
        }
        const target = reg.active || navigator.serviceWorker.controller;
        if (!target || typeof MessageChannel === 'undefined') {
          await reg.update().catch(() => undefined);
          return Boolean(reg.waiting || reg.installing);
        }
        return await new Promise<boolean>((resolve) => {
          const channel = new MessageChannel();
          const timer = window.setTimeout(() => {
            try {
              channel.port1.close();
            } catch {
              // ignore
            }
            resolve(Boolean(reg.waiting));
          }, 2500);
          channel.port1.onmessage = (msgEvent: MessageEvent) => {
            window.clearTimeout(timer);
            const payload = msgEvent.data;
            const hasUpdate = Boolean(
              payload?.type === 'SW_UPDATE_AVAILABLE' || payload?.updateAvailable
            );
            if (hasUpdate) {
              announceUpdateAvailable(
                typeof payload?.version === 'string' ? payload.version : null,
                payload
              );
            }
            try {
              channel.port1.close();
            } catch {
              // ignore
            }
            resolve(hasUpdate);
          };
          channel.port1.start?.();
          target.postMessage({ type: 'CHECK_FOR_UPDATE', timestamp: Date.now() }, [channel.port2]);
        });
      } catch {
        return false;
      }
    };

    checkUpdateViaChannelFn = checkForUpdateViaMessageChannel;

    navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
      if (event.data?.type === 'RECOVER_CONNECTION_SYNC') {
        window.dispatchEvent(
          new CustomEvent('olt-recover-connection', {
            detail: event.data,
          })
        );
      } else if (event.data?.type === 'SW_UPDATE_AVAILABLE') {
        announceUpdateAvailable(
          typeof event.data?.version === 'string' ? event.data.version : null,
          event.data
        );
      }
    });

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshingOnControllerChange) {
        refreshingOnControllerChange = false;
        window.location.reload();
      }
    });

    updateServiceWorkerFn = async (reloadPage = true) => {
      const targetWorker =
        activeReg?.waiting || activeReg?.active || navigator.serviceWorker.controller;
      if (activeReg?.waiting && reloadPage) {
        refreshingOnControllerChange = true;
      }
      if (targetWorker && typeof MessageChannel !== 'undefined') {
        await new Promise<void>((resolve) => {
          const channel = new MessageChannel();
          const timer = window.setTimeout(() => {
            try {
              channel.port1.close();
            } catch {
              // ignore
            }
            resolve();
          }, 800);
          channel.port1.onmessage = () => {
            window.clearTimeout(timer);
            try {
              channel.port1.close();
            } catch {
              // ignore
            }
            resolve();
          };
          channel.port1.start?.();
          try {
            targetWorker.postMessage({ type: 'SKIP_WAITING' }, [channel.port2]);
          } catch {
            window.clearTimeout(timer);
            resolve();
          }
        });
      } else if (activeReg?.waiting) {
        activeReg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      if (reloadPage) {
        window.location.reload();
      }
    };

    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => {
        activeReg = registration;
        emitState({
          swStatus:
            registration.active || navigator.serviceWorker.controller ? 'active' : 'registering',
          swError: null,
        });
        void requestPersistentStorage();

        if (registration.active) {
          connectUpdateMessageChannel(registration.active);
        } else if (navigator.serviceWorker.controller) {
          connectUpdateMessageChannel(navigator.serviceWorker.controller);
        }

        if (registration.waiting) {
          connectUpdateMessageChannel(registration.waiting);
          announceUpdateAvailable(sharedState.updateVersion, { source: 'waiting-worker' });
        }

        const watchWorker = (worker: ServiceWorker | null) => {
          if (!worker) return;
          connectUpdateMessageChannel(worker);
          worker.addEventListener('statechange', () => {
            if (worker.state === 'activated') {
              emitState({ swStatus: 'active', swError: null });
              connectUpdateMessageChannel(worker);
              void warmLoadedResources(worker);
            } else if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              connectUpdateMessageChannel(worker);
              announceUpdateAvailable(sharedState.updateVersion, { source: 'sw-installed' });
            } else if (worker.state === 'redundant' && !registration.active) {
              recordAppDiagnosticLog({
                severity: 'ERROR',
                category: 'sw-lifecycle',
                module: 'PWA/SW',
                message: 'Service Worker became redundant during activation.',
              });
              emitState({
                swStatus: 'error',
                swError: 'Service Worker became redundant during activation.',
              });
            }
          });
        };

        watchWorker(registration.installing || registration.waiting);
        registration.addEventListener('updatefound', () => {
          watchWorker(registration.installing);
        });

        void warmLoadedResources(registration.active);
        setTimeout(() => void warmLoadedResources(), 2500);
        setTimeout(() => void warmLoadedResources(), 7000);

        // Keep newly opened lazy routes warmed in SW cache whenever server wakes or periodically
        window.addEventListener('olt-server-awake', () => {
          void warmLoadedResources(registration.active);
        });
        setInterval(() => {
          if (document.visibilityState === 'visible' && navigator.onLine && sharedState.serverState === 'online') {
            void warmLoadedResources(registration.active);
          }
        }, 45 * 1000);

        setInterval(() => {
          if (document.visibilityState === 'visible' && sharedState.serverState === 'online') {
            void checkForUpdateViaMessageChannel();
          }
        }, 15 * 60 * 1000);
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.warn('Service Worker registration error:', message);
        recordAppDiagnosticLog({
          severity: 'ERROR',
          category: 'sw-lifecycle',
          module: 'PWA/SW',
          message: `Service Worker registration failed: ${message}`,
        });
        const shouldAutoOpen =
          !sharedState.isInstalled &&
          !sharedState.isInIframe &&
          !sharedState.isAiStudioWrapper &&
          !wasDismissedThisSession();
        emitState({
          swStatus: 'error',
          swError: message,
          installAttemptStatus: 'failed',
          failureReason: 'sw-error',
          failureMessage: message,
          ...(shouldAutoOpen ? { helperModalOpen: true } : {}),
        });
      });
  }

  const handleBeforeInstallPrompt = (e: Event) => {
    e.preventDefault();
    emitState({
      deferredPrompt: e as BeforeInstallPromptEvent,
      installAttemptStatus: 'idle',
      failureReason: null,
      failureMessage: null,
    });
  };

  const handleAppInstalled = () => {
    clearStruggleCount();
    emitState({
      isInstalled: true,
      deferredPrompt: null,
      installAttemptStatus: 'accepted',
      failureReason: null,
      failureMessage: null,
      helperModalOpen: false,
    });
  };

  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  window.addEventListener('appinstalled', handleAppInstalled);

  // Run initial manifest + SW health diagnostics shortly after mount
  setTimeout(() => {
    void runInstallDiagnosticsInternal(true);
  }, 1200);
}

export function usePWAInstall() {
  const [, setTick] = useState(0);

  useEffect(() => {
    initPwaBoot();
    const listener = () => setTick((t) => t + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const openHelperModal = useCallback((reason?: PwaFailureReason, message?: string) => {
    emitState({
      helperModalOpen: true,
      ...(reason !== undefined ? { failureReason: reason } : {}),
      ...(message !== undefined ? { failureMessage: message } : {}),
    });
    void runInstallDiagnosticsInternal(false);
  }, []);

  const closeHelperModal = useCallback(() => {
    try {
      sessionStorage.setItem(DISMISS_SESSION_KEY, '1');
    } catch {
      // ignore storage errors
    }
    emitState({ helperModalOpen: false });
  }, []);

  const recheckDiagnostics = useCallback(async () => {
    await runInstallDiagnosticsInternal(false);
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update();
          emitState({ swStatus: reg.active ? 'active' : 'registering', swError: null });
        }
      } catch (err) {
        emitState({
          swStatus: 'error',
          swError: err instanceof Error ? err.message : 'Service Worker refresh failed',
        });
      }
    }
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      try {
        const granted = await navigator.storage.persist();
        emitState({ storagePersisted: granted });
      } catch {
        // ignore storage persist error
      }
    }
  }, []);

  const applyAppUpdate = useCallback(async () => {
    emitState({ updatingApp: true });
    try {
      // Wait for BOTH /health JSON AND healthy /index.html so update reload never lands on a splash screen
      let readyToReload = false;
      for (let i = 0; i < 8; i++) {
        if (await pingBackendHealth()) {
          try {
            const htmlRes = await fetch(`/index.html?__upd=${Date.now()}`, {
              cache: 'no-store',
              credentials: 'same-origin',
            });
            if (htmlRes.ok) {
              const txt = await htmlRes.text();
              if (
                txt.includes('id="root"') &&
                !txt.includes('Please wait while your application starts') &&
                !txt.includes('issue during the build process')
              ) {
                readyToReload = true;
                break;
              }
            }
          } catch {
            // keep polling briefly
          }
        }
        await new Promise((r) => window.setTimeout(r, 1200));
      }

      if (!readyToReload) {
        emitState({ updatingApp: false });
        return;
      }

      if (updateServiceWorkerFn) {
        await updateServiceWorkerFn(true);
      } else {
        window.location.reload();
      }
    } catch {
      emitState({ updatingApp: false });
    }
  }, []);

  const dismissUpdateToast = useCallback(() => {
    emitState({ updateToastDismissed: true });
  }, []);

  const checkForAppUpdate = useCallback(async () => {
    if (checkUpdateViaChannelFn) {
      return await checkUpdateViaChannelFn();
    }
    return false;
  }, []);

  const resetPwaAndReload = useCallback(async () => {
    emitState({ resettingCache: true });
    try {
      // Wake server before clearing SW & caches so reload serves the app cleanly
      for (let i = 0; i < 4; i++) {
        if (await pingBackendHealth()) break;
        await new Promise((r) => window.setTimeout(r, 1000));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
      }
      try {
        sessionStorage.removeItem(DISMISS_SESSION_KEY);
        localStorage.removeItem(STRUGGLE_COUNT_KEY);
      } catch {
        // ignore storage errors
      }
    } finally {
      window.location.reload();
    }
  }, []);

  const install = useCallback(async (): Promise<boolean> => {
    const promptEvent = sharedState.deferredPrompt;

    if (!promptEvent) {
      const struggles = recordStruggleAttempt();
      const reason: PwaFailureReason = sharedState.isInIframe
        ? 'iframe-context'
        : sharedState.isIOS
        ? 'ios-manual'
        : sharedState.manifestStatus === 'invalid'
        ? 'manifest-invalid'
        : sharedState.swStatus === 'error'
        ? 'sw-error'
        : sharedState.publicManifestReachable === false && sharedState.isDevPreviewHost
        ? 'dev-proxy-auth-block'
        : 'no-prompt-available';

      emitState({
        installAttemptStatus: 'unavailable',
        failureReason: reason,
        failureMessage:
          reason === 'iframe-context'
            ? 'App is open inside an embedded preview frame. Chrome requires opening the URL directly in a top-level tab.'
            : reason === 'dev-proxy-auth-block'
            ? 'Private AI Studio dev URL (ais-dev-*) blocks Chrome WebAPK Minting Server from reading manifest/icons without login cookies, causing "This app cannot be installed" or 404 on WebAPK launch. Use the Shared/Published App URL or "Create shortcut".'
            : reason === 'no-prompt-available'
            ? `Chrome install prompt is unavailable (${struggles} attempt${struggles > 1 ? 's' : ''}). Re-add or reset site permissions in Chrome settings.`
            : sharedState.manifestDetails?.error || sharedState.swError || null,
        helperModalOpen: true,
      });
      void runInstallDiagnosticsInternal(false);
      return false;
    }

    emitState({ installAttemptStatus: 'prompting', failureMessage: null });

    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        clearStruggleCount();
        emitState({
          isInstalled: true,
          deferredPrompt: null,
          installAttemptStatus: 'accepted',
          failureReason: null,
          failureMessage: null,
          helperModalOpen: false,
        });
        return true;
      }

      // User dismissed or Chrome aborted the WebAPK prompt
      recordStruggleAttempt();
      emitState({
        installAttemptStatus: 'dismissed',
        failureReason: 'prompt-dismissed',
        failureMessage:
          'Install prompt was dismissed or blocked by Chrome. Chrome may temporarily hide the install dialog until you re-add via Chrome Settings or menu.',
        helperModalOpen: true,
      });
      return false;
    } catch (err) {
      recordStruggleAttempt();
      const message = err instanceof Error ? err.message : 'Browser failed to trigger install prompt.';
      emitState({
        installAttemptStatus: 'failed',
        failureReason: 'prompt-error',
        failureMessage: message,
        helperModalOpen: true,
      });
      void runInstallDiagnosticsInternal(false);
      return false;
    }
  }, []);

  const hasDetectedIssue =
    !sharedState.isInstalled &&
    (sharedState.isInIframe ||
      sharedState.publicManifestReachable === false ||
      sharedState.swStatus === 'error' ||
      sharedState.manifestStatus === 'invalid' ||
      sharedState.installAttemptStatus === 'failed' ||
      sharedState.installAttemptStatus === 'dismissed' ||
      sharedState.installAttemptStatus === 'unavailable');

  return {
    isInstallable: Boolean(sharedState.deferredPrompt),
    isInstalled: sharedState.isInstalled,
    isIOS: sharedState.isIOS,
    isAndroid: sharedState.isAndroid,
    isInIframe: sharedState.isInIframe,
    isAiStudioWrapper: sharedState.isAiStudioWrapper,
    isSecureContext: sharedState.isSecureContext,
    isDevPreviewHost: sharedState.isDevPreviewHost,
    suggestedSharedUrl: sharedState.suggestedSharedUrl,
    publicManifestReachable: sharedState.publicManifestReachable,
    updateAvailable: sharedState.updateAvailable,
    updateVersion: sharedState.updateVersion,
    updateToastDismissed: sharedState.updateToastDismissed,
    updatingApp: sharedState.updatingApp,
    resettingCache: sharedState.resettingCache,
    isOnline: sharedState.isOnline,
    swStatus: sharedState.swStatus,
    swError: sharedState.swError,
    manifestStatus: sharedState.manifestStatus,
    manifestDetails: sharedState.manifestDetails,
    storagePersisted: sharedState.storagePersisted,
    installAttemptStatus: sharedState.installAttemptStatus,
    failureReason: sharedState.failureReason,
    failureMessage: sharedState.failureMessage,
    helperModalOpen: sharedState.helperModalOpen,
    isRechecking: sharedState.isRechecking,
    serverState: sharedState.serverState,
    hasDetectedIssue,
    install,
    openHelperModal,
    closeHelperModal,
    recheckDiagnostics,
    applyAppUpdate,
    dismissUpdateToast,
    checkForAppUpdate,
    resetPwaAndReload,
  };
}
