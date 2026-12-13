let activeController: AbortController | null = null;
let activeSyncPromise: Promise<unknown> | null = null;

export function isAbortLikeError(err: unknown): boolean {
  if (!err) return false;
  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? String((err as { name?: unknown }).name || '').toLowerCase()
      : '';
  const message = (
    err instanceof Error ? err.message : String(err || '')
  ).toLowerCase();
  return (
    name === 'aborterror' ||
    message.includes('aborted') ||
    message.includes('signal is aborted') ||
    message.includes('the user aborted a request') ||
    message === 'superseded_by_new_sync' ||
    message === 'sync_timeout' ||
    message === 'cancelled_by_user_or_unmount'
  );
}

/**
 * নিরাপদ সিঙ্ক ফাংশন:
 * - একসাথে একাধিক সিঙ্ক চলতে দেয় না
 * - নতুন সিঙ্ক এলে আগের চলমান রিকোয়েস্ট abort করে
 * - abort / timeout হলে warning না দিয়ে শান্তভাবে null রিটার্ন করে
 */
export async function runSafeSync<T>(
  syncTask: (signal: AbortSignal) => Promise<T>,
  options: { timeoutMs?: number } = {}
): Promise<T | null> {
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : 15000;

  // ব্রাউজার অফলাইন থাকলে অযথা সিঙ্ক চেষ্টা এড়ান
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  // আগের কোনো রিকোয়েস্ট চলমান থাকলে বাতিল করুন
  if (activeController) {
    try {
      activeController.abort('superseded_by_new_sync');
    } catch {
      // ignore
    }
  }

  // আগের সিঙ্ক শেষ হওয়া পর্যন্ত অপেক্ষা করুন যাতে একসাথে দুটি না চলে
  if (activeSyncPromise) {
    try {
      await activeSyncPromise;
    } catch {
      // ignore previous aborted promise
    }
  }

  const controller = new AbortController();
  activeController = controller;

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      controller.abort('sync_timeout');
    } catch {
      // ignore
    }
  }, timeoutMs);

  const execute = async (): Promise<T> => {
    return await syncTask(controller.signal);
  };

  const currentPromise = execute();
  activeSyncPromise = currentPromise;

  try {
    const result = await currentPromise;
    return result;
  } catch (err) {
    if (isAbortLikeError(err) || timedOut || controller.signal.aborted) {
      // ইচ্ছাকৃত abort বা timeout কোনো warning ছাড়াই শান্তভাবে হ্যান্ডেল করুন
      return null;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (activeController === controller) {
      activeController = null;
      activeSyncPromise = null;
    }
  }
}

/**
 * পেজ/কম্পোনেন্ট আনমাউন্ট বা লগআউটের সময় চলমান সিঙ্ক নিরাপদে বন্ধ করার জন্য
 */
export function cancelActiveSync(): void {
  if (activeController) {
    try {
      activeController.abort('cancelled_by_user_or_unmount');
    } catch {
      // ignore
    }
  }
}

/**
 * নেটওয়ার্ক ফিরে এলে বা পেজ লুকানো/আনমাউন্ট হলে নিরাপদ সিঙ্ক ট্রিগার ও ক্লিনআপ
 */
export function bindSafeNetworkSync(
  onSyncCallback: (signal: AbortSignal) => Promise<unknown>,
  options?: { timeoutMs?: number }
): () => void {
  if (typeof window === 'undefined') {
    return () => {
      cancelActiveSync();
    };
  }

  const handleOnline = () => {
    runSafeSync(onSyncCallback, options).catch((err) => {
      if (!isAbortLikeError(err)) {
        console.error('Sync error:', err);
      }
    });
  };

  const handlePageHide = () => {
    cancelActiveSync();
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('pagehide', handlePageHide);

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('pagehide', handlePageHide);
    cancelActiveSync();
  };
}
