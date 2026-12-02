export const CHUNK_RELOAD_KEY = 'last-chunk-reload';
export const CHUNK_RELOAD_COUNT_KEY = 'chunk-reload-attempts';
export const CHUNK_RELOAD_COOLDOWN_MS = 8000;
export const MAX_AUTO_CHUNK_RELOADS = 2;

function getStorageSafe(type = 'local') {
  try {
    if (typeof window === 'undefined') return null;
    return type === 'session' ? (window.sessionStorage || null) : (window.localStorage || null);
  } catch {
    return null;
  }
}

export function safeStorageGet(key, fallback = null, type = 'local') {
  const store = getStorageSafe(type);
  if (!store) return fallback;
  try {
    const val = store.getItem(key);
    return val !== null && val !== undefined ? val : fallback;
  } catch {
    return fallback;
  }
}

export function safeStorageSet(key, value, type = 'local') {
  const store = getStorageSafe(type);
  if (!store) return false;
  try {
    store.setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
}

export function safeStorageRemove(key, type = 'local') {
  const store = getStorageSafe(type);
  if (!store) return false;
  try {
    store.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function isChunkLoadError(error) {
  const msg = String(error?.message || error || '');
  return /(dynamically imported module|importing a module script failed|chunkloaderror|loading chunk|failed to fetch dynamically imported|stale deploy|unable to preload css)/i.test(msg);
}

export function readLastChunkReloadAt() {
  const store = getStorageSafe('session');
  if (!store) return null;
  try {
    const parsed = parseInt(store.getItem(CHUNK_RELOAD_KEY) || '0', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return null;
  }
}

export function writeLastChunkReloadAt(timestampMs) {
  const store = getStorageSafe('session');
  if (!store) return false;
  try {
    store.setItem(CHUNK_RELOAD_KEY, String(timestampMs));
    return true;
  } catch {
    return false;
  }
}

export function tryReserveChunkReload() {
  const store = getStorageSafe('session');
  if (!store) return false;
  const lastReload = readLastChunkReloadAt();
  if (lastReload === null) {
    return false;
  }
  const now = Date.now();
  if (now - lastReload <= CHUNK_RELOAD_COOLDOWN_MS) {
    return false;
  }
  try {
    const attempts = parseInt(store.getItem(CHUNK_RELOAD_COUNT_KEY) || '0', 10) || 0;
    // Reset attempt counter if last attempt was > 5 minutes ago
    const effectiveAttempts = (lastReload > 0 && now - lastReload > 5 * 60 * 1000) ? 0 : attempts;
    if (effectiveAttempts >= MAX_AUTO_CHUNK_RELOADS) {
      return false;
    }
    store.setItem(CHUNK_RELOAD_KEY, String(now));
    store.setItem(CHUNK_RELOAD_COUNT_KEY, String(effectiveAttempts + 1));
    return true;
  } catch {
    return false;
  }
}

export function clearChunkReloadGuards() {
  const store = getStorageSafe('session');
  if (!store) return;
  for (const key of [CHUNK_RELOAD_KEY, CHUNK_RELOAD_COUNT_KEY, 'auto_chunk_reload', 'retry-chunk-refresh']) {
    try {
      store.removeItem(key);
    } catch { }
  }
}

export async function clearBrowserCachesSafe() {
  try {
    if (typeof window !== 'undefined' && 'caches' in window && window.caches?.keys) {
      const names = await window.caches.keys();
      await Promise.all(names.map((name) => window.caches.delete(name)));
    }
  } catch { }
}

export async function performCacheBustedReload() {
  await clearBrowserCachesSafe();
  if (typeof window === 'undefined') return;
  try {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('t', String(Date.now()));
    window.location.href = nextUrl.toString();
  } catch {
    try {
      window.location.reload();
    } catch { }
  }
}
