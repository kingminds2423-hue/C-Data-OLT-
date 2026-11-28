import React, { lazy } from 'react';

const RELOAD_STORAGE_KEY = 'olt_lazy_reload_at_v1';

function isChunkLoadError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'string'
      ? err
      : '';
  const lower = msg.toLowerCase();
  return (
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('importing a module script failed') ||
    lower.includes('loading chunk') ||
    lower.includes('chunkloaderror') ||
    lower.includes('unable to preload css') ||
    lower.includes('error loading dynamically imported module')
  );
}

async function checkServerAwake(): Promise<boolean> {
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = controller ? window.setTimeout(() => controller.abort(), 2500) : null;
    const res = await fetch('/health', {
      cache: 'no-store',
      credentials: 'same-origin',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (tid !== null) window.clearTimeout(tid);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return res.ok && ct.includes('application/json');
  } catch {
    return false;
  }
}

async function waitForServerAwake(maxWaitMs = 15_000): Promise<boolean> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < maxWaitMs) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return false;
    }
    if (await checkServerAwake()) {
      return true;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 1400));
  }
  return await checkServerAwake();
}

async function isRootHtmlHealthy(): Promise<boolean> {
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = controller ? window.setTimeout(() => controller.abort(), 3000) : null;
    const res = await fetch(`/index.html?__chk=${Date.now()}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (tid !== null) window.clearTimeout(tid);
    if (!res.ok) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('text/html')) return false;
    const html = await res.text();
    return (
      html.includes('id="root"') &&
      !html.includes('Please wait while your application starts') &&
      !html.includes('issue during the build process')
    );
  } catch {
    return false;
  }
}

export function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const delays = [350, 900];
    let lastErr: unknown;

    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await factory();
      } catch (err) {
        lastErr = err;
        if (attempt < delays.length && isChunkLoadError(err)) {
          await new Promise((resolve) => window.setTimeout(resolve, delays[attempt]));
          continue;
        }
        break;
      }
    }

    // If the container went to sleep while the WebAPK was in the background, wait for /health
    // to confirm wake-up and retry the dynamic import in-place WITHOUT reloading into a splash page.
    if (typeof window !== 'undefined' && isChunkLoadError(lastErr) && navigator.onLine !== false) {
      const awake = await waitForServerAwake(15_000);
      if (awake) {
        try {
          return await factory();
        } catch (retryErr) {
          lastErr = retryErr;
        }
      }

      // Only reload when both /health and /index.html confirm the server is live (e.g. new deploy hash mismatch)
      if (awake && isChunkLoadError(lastErr) && (await isRootHtmlHealthy())) {
        try {
          const lastReload = Number(sessionStorage.getItem(RELOAD_STORAGE_KEY) || '0');
          if (!Number.isFinite(lastReload) || Date.now() - lastReload > 15_000) {
            sessionStorage.setItem(RELOAD_STORAGE_KEY, String(Date.now()));
            window.location.reload();
            return await new Promise<{ default: T }>(() => {});
          }
        } catch {
          // ignore storage/reload errors
        }
      }
    }

    throw lastErr;
  });
}
