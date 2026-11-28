export interface SafeSyncErrorPayload {
  ok: boolean;
  cloudUnreachable?: boolean;
  timedOut?: boolean;
  transientServerError?: boolean;
  message: string;
}

export async function postJsonWithRetry<T extends { ok?: boolean; message?: string }>(
  url: string,
  payload: Record<string, unknown>,
  fallbackMessage: string,
  retries = 1
): Promise<T & Partial<SafeSyncErrorPayload>> {
  let lastErrorMsg = fallbackMessage;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const rawText = await resp.text();
      let parsed: (T & { message?: string }) | null = null;
      try {
        parsed = rawText ? (JSON.parse(rawText) as T) : null;
      } catch {
        parsed = null;
      }

      if (parsed && typeof parsed === 'object') {
        return parsed;
      }

      if ([502, 503, 504].includes(resp.status)) {
        lastErrorMsg = `অ্যাপ সার্ভার চালু হচ্ছে বা সময়সীমা অতিক্রম করেছে (HTTP ${resp.status})। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।`;
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 1800));
          continue;
        }
        return {
          ok: false,
          transientServerError: true,
          message: lastErrorMsg,
        } as T & Partial<SafeSyncErrorPayload>;
      }

      return {
        ok: false,
        transientServerError: true,
        message: `${fallbackMessage} (HTTP ${resp.status})`,
      } as T & Partial<SafeSyncErrorPayload>;
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : '';
      lastErrorMsg = detail ? `${fallbackMessage} (${detail})` : fallbackMessage;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
    }
  }

  return {
    ok: false,
    transientServerError: true,
    message: lastErrorMsg,
  } as T & Partial<SafeSyncErrorPayload>;
}

export interface SyncStatusResponse {
  ok: boolean;
  status: string;
  timestamp?: string;
  hasWorkspaceCache?: boolean;
  hasBillingCache?: boolean;
}

export async function safeSyncData(signal?: AbortSignal): Promise<SyncStatusResponse | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const onExternalAbort = () => controller.abort();

  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      return null;
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch('/api/sync-status', {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as SyncStatusResponse;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('Sync skipped/failed safely:', msg);
    return null;
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

