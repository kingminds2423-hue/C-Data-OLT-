interface WbManifestEntry {
  url: string;
  revision?: string | null;
}

declare global {
  interface Window {
    __WB_MANIFEST?: Array<WbManifestEntry | string>;
  }
}

interface SwGlobalScope {
  skipWaiting: () => Promise<void>;
  registration?: {
    active?: unknown;
    waiting?: unknown;
    installing?: unknown;
    update?: () => Promise<void>;
    sync?: {
      register: (tag: string) => Promise<void>;
    };
  };
  clients: {
    claim: () => Promise<void>;
    matchAll: (opts?: {
      type?: 'window' | 'worker' | 'sharedworker' | 'all';
      includeUncontrolled?: boolean;
    }) => Promise<Array<{ postMessage: (msg: unknown, transfer?: Transferable[]) => void }>>;
  };
  location: Location;
  addEventListener: (type: string, listener: (event: any) => void) => void;
}

const sw = globalThis as unknown as SwGlobalScope;

const SHELL_CACHE = 'olt-sync-shell-v5';
const ASSET_CACHE = 'olt-sync-assets-v5';
const FONT_CACHE = 'olt-sync-fonts-v1';
const RECOVER_CONNECTION_TAG = 'recover-connection';
const FALLBACK_SW_VERSION = '2026.11.28-v12';
const NAV_NETWORK_TIMEOUT_MS = 1200;
const ASSET_NETWORK_TIMEOUT_MS = 1500;
const updateChannelPorts = new Set<MessagePort>();

const CORE_SHELL_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/icon.svg',
];

// Literal self.__WB_MANIFEST placeholder required by vite-plugin-pwa injectManifest
const wbManifest = (self.__WB_MANIFEST || []) as Array<WbManifestEntry | string>;

function computeSwVersion(): string {
  if (!Array.isArray(wbManifest) || wbManifest.length === 0) {
    return FALLBACK_SW_VERSION;
  }
  let hash = 0;
  for (const entry of wbManifest) {
    const token =
      typeof entry === 'string'
        ? entry
        : `${entry?.url || ''}:${entry?.revision || ''}`;
    for (let i = 0; i < token.length; i++) {
      hash = (hash * 31 + token.charCodeAt(i)) >>> 0;
    }
  }
  return `${FALLBACK_SW_VERSION}-${hash.toString(36)}`;
}

const SW_VERSION = computeSwVersion();

function isCloudRunSplashHtml(html: string): boolean {
  if (!html) return false;
  return (
    html.includes('Please wait while your application starts') ||
    html.includes('issue during the build process') ||
    html.includes('__oltAutoRecoveryBootstrap') ||
    html.includes('__oltContainerWakeShell')
  );
}

/**
 * Rejects Cloud Run / AI Studio cold-start splash pages ("Please wait while your application starts...")
 * or proxy HTML error responses so they NEVER poison our cached App Shell.
 */
async function isHealthyAppHtml(res: Response | undefined | null): Promise<boolean> {
  if (!res || !res.ok) return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('text/html')) return false;
  try {
    const html = await res.clone().text();
    if (!html || html.length < 300) return false;
    if (isCloudRunSplashHtml(html)) {
      return false;
    }
    return (
      (html.includes('id="root"') || html.includes("id='root'")) &&
      (html.includes('/src/main.tsx') || html.includes('/assets/'))
    );
  } catch {
    return false;
  }
}

async function findHealthyCachedShell(): Promise<Response | null> {
  const shellCache = await caches.open(SHELL_CACHE);
  const directCandidates = [
    await shellCache.match('/index.html'),
    await shellCache.match('/'),
  ];
  for (const candidate of directCandidates) {
    if (candidate && (await isHealthyAppHtml(candidate))) {
      return candidate;
    }
  }

  // Fallback across any older caches so WebAPK never loses its offline boot shell
  const keys = await caches.keys();
  for (const key of keys) {
    if (key === SHELL_CACHE) continue;
    const c = await caches.open(key);
    const oldCandidates = [await c.match('/index.html'), await c.match('/')];
    for (const candidate of oldCandidates) {
      if (candidate && (await isHealthyAppHtml(candidate))) {
        try {
          await shellCache.put('/index.html', candidate.clone());
          await shellCache.put('/', candidate.clone());
        } catch {
          // Ignore cache write errors
        }
        return candidate;
      }
    }
  }
  return null;
}

async function areHtmlAssetsCached(shellRes: Response): Promise<boolean> {
  try {
    const html = await shellRes.clone().text();
    const assetUrls = await extractAssetUrlsFromHtml(html);
    const criticalAssets = assetUrls.filter((u) => {
      const lower = u.toLowerCase();
      return (
        lower.startsWith('/assets/') ||
        lower.startsWith('/src/') ||
        lower.endsWith('.js') ||
        lower.endsWith('.css')
      );
    });
    if (criticalAssets.length === 0) return false;

    const assetCache = await caches.open(ASSET_CACHE);
    let cachedCount = 0;
    for (const u of criticalAssets) {
      const parsed = new URL(u, sw.location.origin);
      if (parsed.origin !== sw.location.origin) continue;
      const matched =
        (await assetCache.match(parsed.toString())) ||
        (await assetCache.match(parsed.pathname));
      if (matched) {
        cachedCount += 1;
      } else if (parsed.pathname.startsWith('/assets/')) {
        // Production hashed bundles must all be present for safe instant boot
        return false;
      }
    }
    // In dev mode, having the primary entry module (/src/main.tsx) cached suffices to boot fast
    return cachedCount > 0;
  } catch {
    return false;
  }
}

function buildContainerWakingResponse(): Response {
  const html = `<!doctype html>
<html lang="bn" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="theme-color" content="#0C0926" />
  <title>OLT Manager - Starting Server</title>
  <script>
    (function(){try{var t=localStorage.getItem('olt_ui_theme_v1');var m=t==='light'?'light':'dark';document.documentElement.setAttribute('data-theme',m);}catch(e){}})();
  </script>
  <style>
    :root{--bg:#0C0926;--fg:#f1f5f9;--sub:#94a3b8;--card:#161040;--bdr:#302770}
    html[data-theme="light"]{--bg:#F4F7FC;--fg:#0F172A;--sub:#475569;--card:#ffffff;--bdr:#cbd5e1}
    html,body{margin:0;padding:0;min-height:100vh;background:var(--bg);color:var(--fg);font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center}
    .card{max-width:360px;width:calc(100% - 32px);padding:28px 22px;text-align:center;border-radius:18px;background:var(--card);border:1px solid var(--bdr);box-shadow:0 18px 45px rgba(0,0,0,.22)}
    .spin{width:38px;height:38px;border-radius:9999px;border:3px solid rgba(56,189,248,.22);border-top-color:#0ea5e9;animation:s .85s linear infinite;margin:0 auto 14px}
    @keyframes s{to{transform:rotate(360deg)}}
    h2{margin:0 0 8px;font-size:16px;font-weight:700;color:var(--fg)}
    p{margin:0 0 14px;font-size:12.5px;line-height:1.55;color:var(--sub)}
    .meta{font-family:monospace;font-size:11px;color:#38bdf8;margin-bottom:16px;min-height:16px}
    .row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
    button{border:none;border-radius:10px;padding:10px 16px;font-size:12px;font-weight:600;cursor:pointer}
    .primary{background:#2563eb;color:#fff}
    .ghost{background:transparent;color:var(--fg);border:1px solid var(--bdr)}
  </style>
</head>
<body>
  <!-- __oltContainerWakeShell -->
  <div class="card">
    <div class="spin"></div>
    <h2>সার্ভার স্লিপ মোড থেকে চালু হচ্ছে...</h2>
    <p>কিছুক্ষণ বিরতির পর সার্ভার আবার সক্রিয় হচ্ছে। চালু হওয়ার সাথে সাথেই স্বয়ংক্রিয়ভাবে ড্যাশবোর্ড খুলে যাবে।</p>
    <div id="status" class="meta">Waking application server...</div>
    <div class="row">
      <button type="button" class="primary" onclick="window.__wakeCheckNow && window.__wakeCheckNow()">Check Now</button>
      <button type="button" class="ghost" onclick="window.__resetAppCache && window.__resetAppCache()">Reset Cache</button>
    </div>
  </div>
  <script>
    (function () {
      var statusEl = document.getElementById('status');
      var attempts = 0;
      var navigating = false;
      function goHome() {
        if (navigating) return;
        navigating = true;
        if (statusEl) statusEl.textContent = 'Server ready! Opening app...';
        window.location.replace(window.location.pathname + window.location.search);
      }
      function probe() {
        if (navigating) return;
        attempts += 1;
        if (statusEl) statusEl.textContent = 'Checking server (' + attempts + ')...';
        fetch('/health?__wake=' + Date.now(), { cache: 'no-store', credentials: 'same-origin' })
          .then(function (r) {
            var ct = ((r && r.headers && r.headers.get('content-type')) || '').toLowerCase();
            if (!r || !r.ok || ct.indexOf('application/json') === -1) throw new Error('waking');
            return fetch('/index.html?__wake=' + Date.now(), { cache: 'no-store', credentials: 'same-origin' });
          })
          .then(function (hr) {
            if (!hr || !hr.ok) throw new Error('html');
            return hr.text();
          })
          .then(function (txt) {
            if (txt && txt.indexOf('id="root"') !== -1 && txt.indexOf('Please wait while your application starts') === -1) {
              goHome();
              return;
            }
            setTimeout(probe, 1200);
          })
          .catch(function () {
            setTimeout(probe, attempts < 10 ? 1200 : 2000);
          });
      }
      window.__wakeCheckNow = probe;
      window.__resetAppCache = function () {
        if (statusEl) statusEl.textContent = 'Clearing cache & resetting Service Worker...';
        var tasks = [];
        if ('caches' in window && caches.keys) {
          tasks.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }));
        }
        if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
          tasks.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); }));
        }
        Promise.allSettled(tasks).then(goHome);
      };
      window.addEventListener('online', probe);
      setTimeout(probe, 400);
    })();
  </script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}

function buildOfflineFallbackResponse(): Response {
  const html = `<!doctype html>
<html lang="bn" style="background-color:#0C0926;color:#f1f5f9;">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="theme-color" content="#0C0926" />
  <title>OLT Manager - Offline</title>
  <style>
    html,body{margin:0;padding:0;min-height:100vh;background:#0C0926;color:#f1f5f9;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center}
    .card{max-width:350px;padding:28px 22px;text-align:center}
    h2{margin:0 0 8px;font-size:16px;font-weight:700;color:#fff}
    p{margin:0 0 18px;font-size:12.5px;line-height:1.55;color:#94a3b8}
    .meta{font-family:monospace;font-size:11px;color:#38bdf8;margin-bottom:16px;min-height:16px}
    .row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
    button{border:none;border-radius:10px;padding:10px 16px;font-size:12px;font-weight:600;cursor:pointer}
    .primary{background:#2563eb;color:#fff}
    .ghost{background:#181242;color:#cbd5e1;border:1px solid #342B75}
  </style>
</head>
<body>
  <div class="card">
    <h2>নেটওয়ার্ক বা সার্ভার সংযোগ পাওয়া যাচ্ছে না</h2>
    <p>ইন্টারনেট সংযোগ পরীক্ষা করে নিচের Retry বাটনে চাপ দিন।</p>
    <div id="status" class="meta">Waiting for connection...</div>
    <div class="row">
      <button type="button" class="primary" onclick="window.__retryNav && window.__retryNav()">Retry Now</button>
      <button type="button" class="ghost" onclick="window.__resetAppCache && window.__resetAppCache()">Reset Cache</button>
    </div>
  </div>
  <script>
    (function () {
      var statusEl = document.getElementById('status');
      window.__retryNav = function () {
        if (statusEl) statusEl.textContent = 'Reloading...';
        window.location.replace(window.location.pathname + window.location.search);
      };
      window.__resetAppCache = function () {
        if (statusEl) statusEl.textContent = 'Clearing cache & resetting Service Worker...';
        var tasks = [];
        if ('caches' in window && caches.keys) {
          tasks.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }));
        }
        if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
          tasks.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); }));
        }
        Promise.allSettled(tasks).then(function () {
          window.location.replace(window.location.pathname + window.location.search);
        });
      };
      window.addEventListener('online', function () {
        window.__retryNav();
      });
    })();
  </script>
</body>
</html>`;

  return new Response(html, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}

async function isHealthyAssetResponse(req: Request, res: Response): Promise<boolean> {
  if (!res || (!res.ok && res.type !== 'opaque')) return false;
  if (res.type === 'opaque') return true;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const pathname = new URL(req.url).pathname.toLowerCase();

  // Never cache proxy HTML pages under JS, CSS, JSON, manifest, or image keys
  const expectsNonHtml =
    pathname.endsWith('.js') ||
    pathname.endsWith('.mjs') ||
    pathname.endsWith('.ts') ||
    pathname.endsWith('.tsx') ||
    pathname.endsWith('.css') ||
    pathname.endsWith('.json') ||
    pathname.endsWith('.webmanifest') ||
    pathname.endsWith('.png') ||
    pathname.endsWith('.svg') ||
    pathname.endsWith('.ico') ||
    pathname.endsWith('.woff') ||
    pathname.endsWith('.woff2') ||
    pathname.includes('/@') ||
    pathname.includes('/src/') ||
    pathname.includes('/node_modules/');

  if (expectsNonHtml && ct.includes('text/html')) {
    return false;
  }
  return true;
}

async function extractAssetUrlsFromHtml(html: string): Promise<string[]> {
  const discovered = new Set<string>();
  const attrRegex = /(?:src|href)=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(html)) !== null) {
    const raw = (match[1] || '').trim();
    if (!raw || raw.startsWith('data:') || raw.startsWith('mailto:') || raw.startsWith('#')) {
      continue;
    }
    if (
      raw.startsWith('/assets/') ||
      raw.startsWith('/src/') ||
      raw.startsWith('/@') ||
      /\.(js|mjs|ts|tsx|css|png|svg|ico|woff|woff2)(\?.*)?$/i.test(raw) ||
      raw.startsWith('https://fonts.googleapis.com')
    ) {
      discovered.add(raw);
    }
  }
  return Array.from(discovered);
}

async function warmAssetsFromHtmlResponse(res: Response): Promise<boolean> {
  try {
    const html = await res.clone().text();
    const assetUrls = await extractAssetUrlsFromHtml(html);
    if (assetUrls.length === 0) return true;
    const results = await Promise.allSettled(assetUrls.map((u) => cacheSafeUrl(u)));
    const criticalCount = assetUrls.filter(
      (u) => u.startsWith('/assets/') || u.startsWith('/src/')
    ).length;
    if (criticalCount === 0) return true;
    // Verify critical entry scripts/styles actually settled in ASSET_CACHE
    const assetCache = await caches.open(ASSET_CACHE);
    for (const u of assetUrls) {
      if (!u.startsWith('/assets/') && !u.startsWith('/src/')) continue;
      const parsed = new URL(u, sw.location.origin);
      const hit =
        (await assetCache.match(parsed.toString())) ||
        (await assetCache.match(parsed.pathname));
      if (!hit) return false;
    }
    return results.length > 0;
  } catch {
    return false;
  }
}

async function cacheSafeUrl(urlStr: string): Promise<void> {
  try {
    const parsed = new URL(urlStr, sw.location.origin);
    const isGoogleFont =
      parsed.origin === 'https://fonts.googleapis.com' ||
      parsed.origin === 'https://fonts.gstatic.com';
    if (parsed.origin !== sw.location.origin && !isGoogleFont) return;

    const p = parsed.pathname.toLowerCase();
    if (
      parsed.origin === sw.location.origin &&
      (p.startsWith('/api/') ||
        p.startsWith('/cgi/') ||
        p.startsWith('/html/') ||
        p === '/health' ||
        p === '/sw.js' ||
        p === '/dev-sw.js')
    ) {
      return;
    }

    if (p === '/' || p === '/index.html') {
      const shellCache = await caches.open(SHELL_CACHE);
      const res = await fetch('/index.html', { cache: 'no-store', credentials: 'same-origin' });
      if (await isHealthyAppHtml(res)) {
        const assetsReady = await warmAssetsFromHtmlResponse(res.clone());
        const existingShell = await shellCache.match('/index.html');
        if (assetsReady || !existingShell) {
          await shellCache.put('/index.html', res.clone());
          await shellCache.put('/', res.clone());
        }
      }
      return;
    }

    const req = new Request(parsed.toString(), {
      cache: 'no-cache',
      credentials: isGoogleFont ? 'omit' : 'same-origin',
    });
    const res = await fetchWithTimeout(req, 4500);
    if (await isHealthyAssetResponse(req, res)) {
      const targetCache = await caches.open(isGoogleFont ? FONT_CACHE : ASSET_CACHE);
      await targetCache.put(req, res.clone());
      if (parsed.origin === sw.location.origin && parsed.search) {
        await targetCache.put(parsed.pathname, res.clone());
      }
    }
  } catch {
    // Ignore transient network errors while warming
  }
}

async function fetchPrewarmManifestUrls(): Promise<string[]> {
  try {
    const res = await fetchWithTimeout('/api/pwa/precache-manifest', 2500);
    if (!res.ok) return [];
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) return [];
    const data = (await res.json()) as { urls?: unknown };
    if (!Array.isArray(data?.urls)) return [];
    return data.urls.filter((u): u is string => typeof u === 'string' && u.startsWith('/'));
  } catch {
    return [];
  }
}

async function warmUrlsInBatches(urls: string[], batchSize = 6): Promise<void> {
  for (let i = 0; i < urls.length; i += batchSize) {
    await Promise.allSettled(urls.slice(i, i + batchSize).map((u) => cacheSafeUrl(u)));
  }
}

async function warmCoreShellCache(): Promise<void> {
  const urls = new Set<string>(CORE_SHELL_URLS);
  for (const entry of wbManifest) {
    const rawUrl = typeof entry === 'string' ? entry : entry?.url;
    if (rawUrl) {
      urls.add(rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`);
    }
  }
  const extraUrls = await fetchPrewarmManifestUrls();
  for (const u of extraUrls) {
    urls.add(u);
  }
  await warmUrlsInBatches(Array.from(urls), 6);
}

async function warmUrlBatch(urls: string[]): Promise<void> {
  if (!Array.isArray(urls) || urls.length === 0) return;
  const assetCache = await caches.open(ASSET_CACHE);
  const fontCache = await caches.open(FONT_CACHE);
  const unique = Array.from(new Set(urls.filter((u) => typeof u === 'string' && u.length > 0))).slice(0, 200);

  await Promise.allSettled(
    unique.map(async (u) => {
      try {
        const parsed = new URL(u, sw.location.origin);
        const isFont =
          parsed.origin === 'https://fonts.googleapis.com' ||
          parsed.origin === 'https://fonts.gstatic.com';
        if (parsed.origin !== sw.location.origin && !isFont) return;

        const targetCache = isFont ? fontCache : assetCache;
        const already = await targetCache.match(parsed.toString());
        if (already) return;
        await cacheSafeUrl(parsed.toString());
      } catch {
        // Ignore invalid URL
      }
    })
  );
}

async function notifyUpdateChannels(payload: Record<string, unknown>): Promise<void> {
  for (const port of Array.from(updateChannelPorts)) {
    try {
      port.postMessage(payload);
    } catch {
      updateChannelPorts.delete(port);
    }
  }
  try {
    const windowClients = await sw.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    for (const client of windowClients) {
      client.postMessage(payload);
    }
  } catch {
    // Ignore client broadcast errors
  }
}

sw.addEventListener('install', (event: any) => {
  event.waitUntil(
    (async () => {
      await warmCoreShellCache();
      await sw.skipWaiting();
    })()
  );
});

sw.addEventListener('activate', (event: any) => {
  event.waitUntil(
    (async () => {
      // Rescue any existing healthy shell first so we NEVER lose offline bootability
      let healthyShell = await findHealthyCachedShell();
      if (!healthyShell) {
        await warmCoreShellCache();
        healthyShell = await findHealthyCachedShell();
      }
      const keys = await caches.keys();
      await Promise.all(
        keys.map((key) => {
          const isLegacyShell = key.startsWith('olt-sync-shell-') && key !== SHELL_CACHE;
          if (isLegacyShell && !healthyShell) {
            // Keep older healthy shell cache if network warming failed during cold start
            return Promise.resolve(false);
          }
          if (
            (key.startsWith('olt-sync-') || key.startsWith('workbox-')) &&
            key !== SHELL_CACHE &&
            key !== ASSET_CACHE &&
            key !== FONT_CACHE
          ) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        })
      );
      // Keep cached assets in ASSET_CACHE across activations so offline/sleeping-container boots
      // never lose JS modules; handleNetworkFirstAsset & warmLoadedResources refresh them in background.
      await sw.clients.claim();
      await notifyUpdateChannels({
        type: 'SW_ACTIVATED',
        version: SW_VERSION,
        timestamp: Date.now(),
      });
    })()
  );
});

async function notifyClientsRecoverConnection(source: string): Promise<void> {
  try {
    const windowClients = await sw.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    for (const client of windowClients) {
      client.postMessage({
        type: 'RECOVER_CONNECTION_SYNC',
        tag: RECOVER_CONNECTION_TAG,
        source,
        timestamp: Date.now(),
      });
    }
  } catch {
    // Ignore client broadcast errors
  }
}

async function registerRecoverConnectionSync(): Promise<boolean> {
  try {
    if (sw.registration?.sync && typeof sw.registration.sync.register === 'function') {
      await sw.registration.sync.register(RECOVER_CONNECTION_TAG);
      return true;
    }
  } catch {
    // Background Sync API unavailable or disallowed in this browser/WebView
  }
  return false;
}

sw.addEventListener('sync', (event: any) => {
  if (event?.tag === RECOVER_CONNECTION_TAG) {
    event.waitUntil(
      (async () => {
        await warmCoreShellCache();
        await notifyClientsRecoverConnection('background-sync');
      })()
    );
  }
});

sw.addEventListener('online', () => {
  void (async () => {
    const registered = await registerRecoverConnectionSync();
    if (!registered) {
      await notifyClientsRecoverConnection('sw-online-event');
    }
  })();
});

sw.addEventListener('message', (event: any) => {
  const data = event?.data || {};
  const replyPort: MessagePort | undefined =
    Array.isArray(event?.ports) && event.ports.length > 0 ? event.ports[0] : undefined;

  if (
    data.type === 'REGISTER_UPDATE_CHANNEL' ||
    data.type === 'SUBSCRIBE_SW_UPDATES'
  ) {
    if (replyPort) {
      updateChannelPorts.add(replyPort);
      try {
        replyPort.start?.();
      } catch {
        // MessagePort.start is optional when onmessage is attached
      }
      const hasWaiting = Boolean(sw.registration?.waiting);
      replyPort.postMessage({
        type: 'UPDATE_CHANNEL_READY',
        version: SW_VERSION,
        updateAvailable: hasWaiting,
        timestamp: Date.now(),
      });
      if (hasWaiting) {
        replyPort.postMessage({
          type: 'SW_UPDATE_AVAILABLE',
          version: SW_VERSION,
          waiting: true,
          requiresRefresh: true,
          source: 'message-channel-handshake',
          timestamp: Date.now(),
        });
      }
    }
    return;
  }

  if (data.type === 'CHECK_FOR_UPDATE') {
    event.waitUntil(
      (async () => {
        try {
          if (typeof sw.registration?.update === 'function') {
            await sw.registration.update();
          }
        } catch {
          // Ignore transient offline update check error
        }
        const hasWaiting = Boolean(sw.registration?.waiting || sw.registration?.installing);
        const payload = {
          type: hasWaiting ? 'SW_UPDATE_AVAILABLE' : 'SW_UP_TO_DATE',
          version: SW_VERSION,
          updateAvailable: hasWaiting,
          requiresRefresh: hasWaiting,
          source: 'message-channel-check',
          timestamp: Date.now(),
        };
        if (replyPort) {
          try {
            replyPort.postMessage(payload);
          } catch {
            // Port may be closed
          }
        }
        if (hasWaiting) {
          await notifyUpdateChannels(payload);
        }
      })()
    );
    return;
  }

  if (data.type === 'SKIP_WAITING') {
    event.waitUntil(
      (async () => {
        await sw.skipWaiting();
        if (replyPort) {
          try {
            replyPort.postMessage({
              type: 'SKIP_WAITING_ACK',
              ok: true,
              version: SW_VERSION,
              timestamp: Date.now(),
            });
          } catch {
            // Port may be closed
          }
        }
      })()
    );
  } else if (data.type === 'WARM_SHELL') {
    event.waitUntil(warmCoreShellCache());
  } else if (data.type === 'WARM_URLS' && Array.isArray(data.urls)) {
    event.waitUntil(warmUrlBatch(data.urls));
  } else if (
    data.type === 'REGISTER_RECOVER_SYNC' ||
    data.type === 'ONLINE_TRANSITION'
  ) {
    event.waitUntil(
      (async () => {
        const registered = await registerRecoverConnectionSync();
        if (!registered || data.triggerImmediate) {
          await notifyClientsRecoverConnection('online-transition');
        }
      })()
    );
  }
});

async function getHtmlAssetSignature(html: string): Promise<string> {
  const urls = await extractAssetUrlsFromHtml(html);
  return urls
    .filter((u) => u.startsWith('/assets/') || u.startsWith('/src/'))
    .sort()
    .join('|');
}

async function revalidateShellInBackground(
  cache: Cache,
  previousShell?: Response | null
): Promise<void> {
  try {
    const fresh = await fetchWithTimeout('/index.html', 3500);
    if (!(await isHealthyAppHtml(fresh))) return;

    const freshHtml = await fresh.clone().text();
    const prevHtml = previousShell ? await previousShell.clone().text().catch(() => '') : '';

    // Atomic cache update: warm all JS/CSS assets referenced by the new HTML BEFORE overwriting SHELL_CACHE
    const assetsReady = await warmAssetsFromHtmlResponse(fresh.clone());
    if (!assetsReady && previousShell) {
      return;
    }

    await cache.put('/index.html', fresh.clone());
    await cache.put('/', fresh.clone());

    if (prevHtml) {
      const [prevSig, freshSig] = await Promise.all([
        getHtmlAssetSignature(prevHtml),
        getHtmlAssetSignature(freshHtml),
      ]);
      if (prevSig && freshSig && prevSig !== freshSig) {
        await notifyUpdateChannels({
          type: 'SW_UPDATE_AVAILABLE',
          version: SW_VERSION,
          waiting: false,
          requiresRefresh: true,
          source: 'shell-revalidated',
          timestamp: Date.now(),
        });
      }
    }
  } catch {
    // Ignore background revalidation failure while offline or waking
  }
}

async function fetchHealthyShellWithRetry(timeoutMs: number): Promise<Response | null> {
  const tryOnce = async (): Promise<Response | null> => {
    try {
      const res = await fetchWithTimeout('/index.html', timeoutMs);
      if (await isHealthyAppHtml(res)) {
        return res;
      }
      return null;
    } catch {
      return null;
    }
  };

  const first = await tryOnce();
  if (first) return first;

  // Brief retry if container was finishing cold start
  await new Promise((resolve) => setTimeout(resolve, 900));
  return tryOnce();
}

async function handleNavigationRequest(event: any): Promise<Response> {
  const cache = await caches.open(SHELL_CACHE);
  const cachedShell = await findHealthyCachedShell();

  // If a verified cached shell AND its JS/CSS assets are already cached,
  // boot immediately (0ms) so Android WebAPK NEVER stalls on Cloud Run cold start.
  if (cachedShell && (await areHtmlAssetsCached(cachedShell))) {
    event.waitUntil(revalidateShellInBackground(cache, cachedShell));
    return cachedShell;
  }

  // If cachedShell exists (even if secondary chunks are still warming), try a quick 1.2s network check;
  // on timeout/sleep, boot cachedShell cleanly instead of showing a Cloud Run splash page.
  if (cachedShell) {
    const fresh = await fetchHealthyShellWithRetry(NAV_NETWORK_TIMEOUT_MS);
    if (fresh) {
      const assetsReady = await warmAssetsFromHtmlResponse(fresh.clone());
      if (assetsReady) {
        await cache.put('/index.html', fresh.clone());
        await cache.put('/', fresh.clone());
        return fresh;
      }
    }
    event.waitUntil(revalidateShellInBackground(cache, cachedShell));
    return cachedShell;
  }

  // No cached shell yet: pass the browser navigation request through to network.
  // If Cloud Run returns its dead container-starting splash page, replace it with our auto-polling wake screen!
  try {
    const netRes = await fetch(event.request);
    if (await isHealthyAppHtml(netRes)) {
      await cache.put('/index.html', netRes.clone());
      await cache.put('/', netRes.clone());
      event.waitUntil(warmAssetsFromHtmlResponse(netRes.clone()));
      return netRes;
    }
    const ct = (netRes.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) {
      const bodyText = await netRes.clone().text().catch(() => '');
      if (isCloudRunSplashHtml(bodyText)) {
        return buildContainerWakingResponse();
      }
    }
    return netRes;
  } catch {
    void registerRecoverConnectionSync();
    return buildOfflineFallbackResponse();
  }
}

async function fetchWithTimeout(req: Request | string, timeoutMs: number): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tid = controller
    ? setTimeout(() => {
        try {
          controller.abort();
        } catch {
          // ignore
        }
      }, timeoutMs)
    : null;
  try {
    return await fetch(req, controller ? { signal: controller.signal } : undefined);
  } finally {
    if (tid !== null) clearTimeout(tid);
  }
}

async function handleCacheFirstAsset(
  event: any,
  cacheName: string
): Promise<Response> {
  const req: Request = event.request;
  const parsed = new URL(req.url);
  const cache = await caches.open(cacheName);
  const cachedExact = await cache.match(req);

  const revalidate = (async () => {
    try {
      const fresh = await fetchWithTimeout(req, ASSET_NETWORK_TIMEOUT_MS);
      if (await isHealthyAssetResponse(req, fresh)) {
        await cache.put(req, fresh.clone());
        if (parsed.origin === sw.location.origin && parsed.search) {
          await cache.put(parsed.pathname, fresh.clone());
        }
        return fresh;
      }
      return null;
    } catch {
      return null;
    }
  })();

  if (cachedExact) {
    event.waitUntil(revalidate);
    return cachedExact;
  }

  const netRes = await revalidate;
  if (netRes) return netRes;

  // Fallback to pathname-keyed asset if dev container is waking up or Vite query changed
  if (parsed.origin === sw.location.origin && parsed.search) {
    const cachedPath = await cache.match(parsed.pathname);
    if (cachedPath) return cachedPath;
  }

  // Never return an unvalidated HTML splash/error page under a JS/CSS asset URL
  return new Response('/* Offline or container waking up */', {
    status: 503,
    headers: { 'Content-Type': 'application/javascript; charset=utf-8' },
  });
}

async function handleNetworkFirstAsset(
  event: any,
  cacheName: string
): Promise<Response> {
  const req: Request = event.request;
  const parsed = new URL(req.url);
  const cache = await caches.open(cacheName);

  try {
    const fresh = await fetchWithTimeout(req, ASSET_NETWORK_TIMEOUT_MS);
    if (await isHealthyAssetResponse(req, fresh)) {
      await cache.put(req, fresh.clone());
      if (parsed.origin === sw.location.origin && parsed.search) {
        await cache.put(parsed.pathname, fresh.clone());
      }
      return fresh;
    }
  } catch {
    // Fall back to cached copy when network fails or Cloud Run container is sleeping
  }

  const cachedExact = await cache.match(req);
  if (cachedExact) return cachedExact;
  if (parsed.origin === sw.location.origin && parsed.search) {
    const cachedPath = await cache.match(parsed.pathname);
    if (cachedPath) return cachedPath;
  }

  // Brief retry in case container just finished cold-starting; NEVER return raw splash HTML
  try {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const retryFresh = await fetchWithTimeout(req, ASSET_NETWORK_TIMEOUT_MS + 1000);
    if (await isHealthyAssetResponse(req, retryFresh)) {
      await cache.put(req, retryFresh.clone());
      if (parsed.origin === sw.location.origin && parsed.search) {
        await cache.put(parsed.pathname, retryFresh.clone());
      }
      return retryFresh;
    }
  } catch {
    // Still waking or offline
  }

  return new Response('/* Server waking up - asset temporarily unavailable */', {
    status: 503,
    headers: { 'Content-Type': 'application/javascript; charset=utf-8' },
  });
}

sw.addEventListener('fetch', (event: any) => {
  const req: Request = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never intercept backend API, OLT CGI/HTML proxies, or the SW script itself
  if (
    url.origin === sw.location.origin &&
    (url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/cgi/') ||
      url.pathname.startsWith('/html/') ||
      url.pathname === '/health' ||
      url.pathname === '/sw.js' ||
      url.pathname === '/dev-sw.js')
  ) {
    return;
  }

  // Handle top-level PWA / page navigations cache-first so sleeping containers NEVER block startup
  if (req.mode === 'navigate') {
    event.respondWith(handleNavigationRequest(event));
    return;
  }

  // Google Fonts
  if (
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com'
  ) {
    event.respondWith(handleCacheFirstAsset(event, FONT_CACHE));
    return;
  }

  // Same-origin static assets, manifest, Vite dev modules, and lazy-loaded chunks
  if (url.origin === sw.location.origin) {
    const pathname = url.pathname.toLowerCase();

    // Serve cached Vite dev modules & pre-bundled assets 0ms Stale-While-Revalidate so sleeping containers NEVER stall boot
    if (
      pathname.startsWith('/node_modules/') ||
      pathname.startsWith('/.vite/') ||
      pathname.startsWith('/assets/') ||
      pathname.startsWith('/src/') ||
      pathname.startsWith('/@') ||
      /\.(ts|tsx|jsx)$/.test(pathname)
    ) {
      event.respondWith(handleCacheFirstAsset(event, ASSET_CACHE));
      return;
    }

    const isCacheableStatic =
      pathname === '/manifest.json' ||
      pathname === '/manifest.webmanifest' ||
      /\.(js|mjs|css|png|jpg|jpeg|svg|webp|ico|woff|woff2)$/.test(pathname);

    if (isCacheableStatic) {
      event.respondWith(handleCacheFirstAsset(event, ASSET_CACHE));
    }
  }
});
