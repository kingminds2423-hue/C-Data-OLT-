export const PUBLISHED_APP_ORIGIN =
  'https://ais-pre-t4povhqa45dibisqbvp3db-73308058930.asia-northeast1.run.app';

export const DEV_PREVIEW_ORIGIN =
  'https://ais-dev-t4povhqa45dibisqbvp3db-73308058930.asia-northeast1.run.app';

export const PUBLISHED_PLAY_STORE_LINK = `${PUBLISHED_APP_ORIGIN}/?store=1`;

export const OPEN_STORE_LISTING_EVENT = 'olt-open-store-listing';

export function isStoreLandingRoute(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const url = new URL(window.location.href);
    const storeParam = url.searchParams.get('store') || url.searchParams.get('play');
    const cleanPath = url.pathname.replace(/\/+$/, '').toLowerCase();
    return (
      storeParam === '1' ||
      storeParam === 'true' ||
      cleanPath === '/store' ||
      cleanPath === '/install'
    );
  } catch {
    return false;
  }
}

export function clearStoreLandingRoute(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('store');
    url.searchParams.delete('play');
    const cleanPath = url.pathname.replace(/\/+$/, '').toLowerCase();
    const nextPath = cleanPath === '/store' || cleanPath === '/install' ? '/' : url.pathname;
    const nextSearch = url.searchParams.toString();
    const nextUrl = `${nextPath}${nextSearch ? `?${nextSearch}` : ''}${url.hash}`;
    window.history.replaceState({}, '', nextUrl);
  } catch {
    // ignore history API errors
  }
}

export function triggerOpenPlayStoreModal(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_STORE_LISTING_EVENT));
}
