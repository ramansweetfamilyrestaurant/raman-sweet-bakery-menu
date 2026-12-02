// TouchQR Web Push & Screen WakeLock helpers for Admin / KDS background reliability

const tokenGenerationMap = new Map();
const activeSubscribeControllers = new Map();
const inFlightSubscribeSaves = new Map();
let lastPushOpTs = 0;

function nextPushOpTimestamp() {
  const now = Date.now();
  lastPushOpTs = now > lastPushOpTs ? now : lastPushOpTs + 1;
  return lastPushOpTs;
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerTouchQrServiceWorker() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    return registration;
  } catch (err) {
    console.warn('[PUSH] Service Worker registration failed:', err?.message || err);
    return null;
  }
}

function uint8ArraysEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export async function ensureAdminPushSubscription(token) {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || !token) return false;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  const gen = tokenGenerationMap.get(token) || 0;
  const subscribeOpTs = nextPushOpTimestamp();
  const prevController = activeSubscribeControllers.get(token);
  if (prevController) {
    try { prevController.abort(); } catch (_) { }
  }
  const controller = new AbortController();
  activeSubscribeControllers.set(token, controller);

  const isCancelled = () =>
    controller.signal.aborted || (tokenGenerationMap.get(token) || 0) !== gen;

  try {
    const registration = await registerTouchQrServiceWorker();
    if (!registration || !registration.pushManager || isCancelled()) return false;

    await navigator.serviceWorker.ready;
    if (isCancelled()) return false;

    const keyRes = await fetch('/api/admin/push/vapid-public-key', {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
      cache: 'no-store'
    });
    if (!keyRes.ok || isCancelled()) return false;
    const keyData = await keyRes.json();
    if (!keyData?.publicKey || isCancelled()) return false;
    const serverKeyBytes = urlBase64ToUint8Array(keyData.publicKey);

    let subscription = await registration.pushManager.getSubscription();
    if (isCancelled()) return false;

    if (subscription?.options?.applicationServerKey) {
      const existingKeyBytes = new Uint8Array(subscription.options.applicationServerKey);
      if (!uint8ArraysEqual(existingKeyBytes, serverKeyBytes)) {
        await subscription.unsubscribe().catch(() => {});
        subscription = null;
      }
    }

    if (isCancelled()) return false;

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: serverKeyBytes
      });
    }

    if (!subscription || isCancelled()) return false;

    const subJson = typeof subscription.toJSON === 'function' ? subscription.toJSON() : subscription;
    const savePromise = fetch('/api/admin/push/subscribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ subscription: subJson, client_ts: subscribeOpTs }),
      signal: controller.signal
    });
    inFlightSubscribeSaves.set(token, savePromise);
    try {
      const saveRes = await savePromise;
      return Boolean(saveRes?.ok) && !isCancelled();
    } finally {
      if (inFlightSubscribeSaves.get(token) === savePromise) {
        inFlightSubscribeSaves.delete(token);
      }
    }
  } catch (err) {
    if (err?.name !== 'AbortError') {
      console.warn('[PUSH] Subscription setup skipped/failed:', err?.message || err);
    }
    return false;
  } finally {
    if (activeSubscribeControllers.get(token) === controller) {
      activeSubscribeControllers.delete(token);
    }
  }
}

export async function removeAdminPushSubscription(token) {
  if (typeof window === 'undefined' || !token) return false;

  const unsubscribeOpTs = nextPushOpTimestamp();
  // Invalidate any in-flight ensureAdminPushSubscription for this token immediately
  tokenGenerationMap.set(token, (tokenGenerationMap.get(token) || 0) + 1);
  const controller = activeSubscribeControllers.get(token);
  if (controller) {
    try { controller.abort(); } catch (_) { }
    activeSubscribeControllers.delete(token);
  }

  // Wait for any already-dispatched /subscribe request to settle before unsubscribing
  const pendingSave = inFlightSubscribeSaves.get(token);
  if (pendingSave) {
    try { await pendingSave; } catch (_) { }
  }

  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;

  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = registration?.pushManager ? await registration.pushManager.getSubscription() : null;
    if (!subscription?.endpoint) return false;

    const endpoint = subscription.endpoint;
    let serverRemoved = false;
    try {
      const res = await fetch('/api/admin/push/unsubscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ endpoint, client_ts: unsubscribeOpTs }),
        keepalive: true
      });
      serverRemoved = Boolean(res?.ok);
    } finally {
      await subscription.unsubscribe().catch(() => {});
    }
    return serverRemoved;
  } catch (err) {
    console.warn('[PUSH] Unsubscribe skipped/failed:', err?.message || err);
    return false;
  }
}

export async function requestScreenWakeLock() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null;
  if (!('wakeLock' in navigator) || typeof navigator.wakeLock?.request !== 'function') {
    return null;
  }
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    return sentinel;
  } catch (_) {
    return null;
  }
}
