import { safeStorageGet, safeStorageSet } from '../utils/chunkRecovery.js';

const API_BASE = '/api';
const JWT_PATTERN = /^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+$/;
let inMemoryCustomerSessionToken = '';

function buildAuthHeaders(token, extra = {}) {
  const headers = { ...extra };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function getSuperAdminToken(explicitToken) {
  return (
    explicitToken ||
    safeStorageGet('saas_super_token', '', 'local') ||
    safeStorageGet('touchqr_superadmin_token', '', 'local') ||
    ''
  );
}

async function handleResponse(res, fallbackErrorMsg = 'API request failed') {
  const text = await res.text();
  let data = {};
  if (text && text.trim()) {
    try {
      data = JSON.parse(text);
    } catch (e) {
      const parseErr = new Error(`Server returned HTTP ${res.status}: ${text.substring(0, 120)}`);
      parseErr.status = res.status;
      parseErr.isUnauthorized = res.status === 401;
      throw parseErr;
    }
  }
  if (!res.ok) {
    const err = new Error(data.message || data.error || fallbackErrorMsg);
    err.status = res.status;
    err.error = data.error || '';
    err.code = data.code || data.error || '';
    err.data = data;
    const isExpiredToken =
      res.status === 403 &&
      (data.error === 'Invalid or expired token.' ||
        (typeof data.message === 'string' && data.message.toLowerCase().includes('expired token')));
    if (res.status === 401 || isExpiredToken) {
      err.isUnauthorized = true;
    }
    if (
      !err.isUnauthorized &&
      res.status === 403 &&
      (data.subscription_expired === true ||
        data.error === 'SUBSCRIPTION_EXPIRED' ||
        data.error === 'Subscription Expired' ||
        (typeof data.message === 'string' && /subscription.*expired/i.test(data.message)))
    ) {
      err.isSubscriptionExpired = true;
      err.code = 'SUBSCRIPTION_EXPIRED';
    }
    throw err;
  }
  return data;
}

export async function fetchRestaurantInfo(slugOrToken = '') {
  let url = `${API_BASE}/info`;
  const headers = {};
  const params = new URLSearchParams();

  if (typeof slugOrToken === 'string' && JWT_PATTERN.test(slugOrToken.trim())) {
    headers.Authorization = `Bearer ${slugOrToken.trim()}`;
  } else if (typeof slugOrToken === 'string' && slugOrToken) {
    params.set('slug', slugOrToken);
  } else if (slugOrToken && typeof slugOrToken === 'object') {
    if (slugOrToken.token) headers.Authorization = `Bearer ${slugOrToken.token}`;
    if (slugOrToken.slug) params.set('slug', slugOrToken.slug);
    if (slugOrToken.scan !== undefined) params.set('scan', String(slugOrToken.scan));
    if (slugOrToken.space_type) params.set('space_type', slugOrToken.space_type);
    if (slugOrToken.table_num) params.set('table_num', slugOrToken.table_num);
  }

  const qs = params.toString();
  if (qs) url += `?${qs}`;

  const res = await fetch(url, { headers, cache: 'no-store' });
  return handleResponse(res, 'Failed to fetch business info');
}

export async function fetchCategories({ adminView = false, slug = '', token = '' } = {}) {
  const params = new URLSearchParams();
  if (adminView) params.append('admin_view', 'true');
  if (slug) params.append('slug', slug);

  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}/categories?${params.toString()}`, { headers, cache: 'no-store' });
  return handleResponse(res, 'Failed to fetch categories');
}

export async function fetchDishes({ query = '', category_id = 'all', adminView = false, slug = '', token = '' } = {}) {
  const params = new URLSearchParams();
  if (query) params.append('q', query);
  if (category_id) params.append('category_id', category_id);
  if (adminView) params.append('admin_view', 'true');
  if (slug) params.append('slug', slug);

  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}/dishes?${params.toString()}`, { headers, cache: 'no-store' });
  return handleResponse(res, 'Failed to fetch dishes');
}

// Super Admin API calls
export async function superAdminLogin(username, password) {
  const res = await fetch(`${API_BASE}/superadmin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return handleResponse(res, 'Super Admin login failed');
}

export async function fetchSuperAdminRestaurants(token) {
  const res = await fetch(`${API_BASE}/superadmin/restaurants`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store'
  });
  return handleResponse(res, 'Failed to fetch tenant businesses');
}

export async function createTenantRestaurant(restaurantData, token) {
  const authToken = getSuperAdminToken(token);
  const res = await fetch(`${API_BASE}/superadmin/restaurants`, {
    method: 'POST',
    headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(restaurantData),
  });
  return handleResponse(res, 'Failed to create tenant business');
}

export async function createSuperAdminBusinessCheckout(businessData, token) {
  const authToken = getSuperAdminToken(token);
  const res = await fetch(`${API_BASE}/superadmin/checkout-business`, {
    method: 'POST',
    headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(businessData),
  });
  return handleResponse(res, 'Failed to initialize Cashfree business checkout');
}

export async function toggleTenantRestaurantActive(id, active, token) {
  const res = await fetch(`${API_BASE}/superadmin/restaurants/${encodeURIComponent(id)}/toggle`, {
    method: 'PATCH',
    headers: buildAuthHeaders(getSuperAdminToken(token), { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ active }),
  });
  return handleResponse(res, 'Failed to update business status');
}

export async function impersonateTenantRestaurant(id, reason, token) {
  const cleanReason = String(reason || '').trim();
  const res = await fetch(`${API_BASE}/superadmin/restaurants/${encodeURIComponent(id)}/impersonate`, {
    method: 'POST',
    headers: buildAuthHeaders(getSuperAdminToken(token), { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ reason: cleanReason }),
  });
  return handleResponse(res, 'Failed to log in as tenant owner');
}

export async function updateTenantRestaurant(id, data, token) {
  const res = await fetch(`${API_BASE}/superadmin/restaurants/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: buildAuthHeaders(getSuperAdminToken(token), { 'Content-Type': 'application/json' }),
    body: JSON.stringify(data),
  });
  return handleResponse(res, 'Failed to update tenant business');
}

export async function deleteTenantRestaurant(id, token) {
  const res = await fetch(`${API_BASE}/superadmin/restaurants/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders(getSuperAdminToken(token)),
  });
  return handleResponse(res, 'Failed to delete tenant business');
}

export async function grantFreeAccess(id, payload, token) {
  const res = await fetch(`${API_BASE}/superadmin/restaurants/${encodeURIComponent(id)}/grant-free-access`, {
    method: 'POST',
    headers: buildAuthHeaders(getSuperAdminToken(token), { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'Failed to grant free access');
}

export async function revokeFreeAccess(id, token) {
  const res = await fetch(`${API_BASE}/superadmin/restaurants/${encodeURIComponent(id)}/revoke-free-access`, {
    method: 'POST',
    headers: buildAuthHeaders(getSuperAdminToken(token)),
  });
  return handleResponse(res, 'Failed to revoke free access');
}

export async function fetchPendingRegistrations(token) {
  const res = await fetch(`${API_BASE}/superadmin/pending-registrations`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return handleResponse(res, 'Failed to fetch pending registrations');
}

// Restaurant Admin API calls
export async function adminLogin(username, password, slug = '') {
  const res = await fetch(`${API_BASE}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, slug }),
  });
  return handleResponse(res, 'Login failed');
}

export async function fetchAdminStats(token) {
  return fetchWithTimeout(
    `${API_BASE}/admin/stats`,
    { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' },
    10000,
    'Failed to fetch admin stats'
  );
}

export async function updateTenantSettings(token, settingsData) {
  const res = await fetch(`${API_BASE}/admin/settings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(settingsData),
  });
  return handleResponse(res, 'Failed to update tenant settings');
}

// Helper: Compress raster image file on client-side before uploading (preserve SVG & transparent brand logos)
async function compressImageFile(file, entityType = 'dishes') {
  if (!file || !file.type || !file.type.startsWith('image/')) return file;
  const mimeLower = String(file.type).toLowerCase();
  if (mimeLower === 'image/svg+xml') return file;
  const isBrandAsset = entityType === 'superadmin' || entityType === 'branding' || entityType === 'logos';
  if (isBrandAsset && (mimeLower === 'image/png' || mimeLower === 'image/webp') && Number(file.size || 0) <= 1.5 * 1024 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          const maxDim = 800;

          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          canvas.toBlob((blob) => {
            if (!blob) {
              resolve(file);
              return;
            }
            try {
              const compressedFile = new File([blob], (file.name || 'image').replace(/\.[^/.]+$/, "") + ".jpg", {
                type: 'image/jpeg',
                lastModified: Date.now()
              });
              resolve(compressedFile);
            } catch (fileErr) {
              resolve(blob);
            }
          }, 'image/jpeg', 0.82);
        } catch (err) {
          resolve(file);
        }
      };
      img.onerror = () => resolve(file);
      img.src = e.target.result;
    };
    reader.onerror = () => resolve(file);
    reader.readAsDataURL(file);
  });
}

export async function uploadImage(file, tokenOrEntityType, entityTypeOrToken = 'dishes') {
  let token = tokenOrEntityType;
  let entityType = entityTypeOrToken;

  // Polymorphic argument handling if token & entityType are swapped
  if (typeof tokenOrEntityType === 'string' && !tokenOrEntityType.includes('.') && (typeof entityTypeOrToken === 'string' && entityTypeOrToken.includes('.'))) {
    entityType = tokenOrEntityType;
    token = entityTypeOrToken;
  }
  if (!entityType || typeof entityType !== 'string' || entityType.includes('.')) {
    entityType = 'dishes';
  }

  let processedFile = file;
  try {
    processedFile = await compressImageFile(file, entityType);
  } catch (err) {
    console.warn('Image compression notice, using original file:', err.message);
  }

  const formData = new FormData();
  const filename = (processedFile && processedFile.name) ? processedFile.name : (file?.name || 'image.jpg');
  formData.append('entityType', entityType);
  formData.append('image', processedFile, filename);

  const res = await fetch(`${API_BASE}/admin/upload?entityType=${encodeURIComponent(entityType)}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });
  const data = await handleResponse(res, 'Upload failed');
  return data.r2ProxyUrl || data.url;
}

export async function completeOnboarding(token) {
  const res = await fetch(`${API_BASE}/admin/onboarding/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to complete onboarding');
}

export async function deleteImageApi(imageUrl, token) {
  if (!imageUrl) return;
  try {
    const res = await fetch(`${API_BASE}/admin/upload/delete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ imageUrl }),
    });
    return await handleResponse(res, 'Delete image failed');
  } catch (err) {
    console.warn('Notice deleting temporary image:', err.message);
  }
}

export async function createCategory(categoryData, token) {
  const res = await fetch(`${API_BASE}/admin/categories`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(categoryData),
  });
  return handleResponse(res, 'Failed to create category');
}

export async function updateCategory(id, categoryData, token) {
  const res = await fetch(`${API_BASE}/admin/categories/${id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(categoryData),
  });
  return handleResponse(res, 'Failed to update category');
}

export async function deleteCategory(id, token) {
  const res = await fetch(`${API_BASE}/admin/categories/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return handleResponse(res, 'Failed to delete category');
}

export async function toggleCategoryActive(id, active, token) {
  const res = await fetch(`${API_BASE}/admin/categories/${id}/toggle`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ active }),
  });
  return handleResponse(res, 'Failed to toggle category active status');
}

export async function reorderCategories(orders, token) {
  const res = await fetch(`${API_BASE}/admin/categories/reorder`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ orders }),
  });
  return handleResponse(res, 'Failed to reorder categories');
}

export async function createDish(dishData, token) {
  const res = await fetch(`${API_BASE}/admin/dishes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(dishData),
  });
  return handleResponse(res, 'Failed to create dish');
}

export async function updateDish(id, dishData, token) {
  const res = await fetch(`${API_BASE}/admin/dishes/${id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(dishData),
  });
  return handleResponse(res, 'Failed to update dish');
}

export async function toggleDishAvailability(id, available, token) {
  const res = await fetch(`${API_BASE}/admin/dishes/${id}/toggle`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ available }),
  });
  return handleResponse(res, 'Failed to toggle availability');
}

export async function updateDishPrice(id, price, price_half, token) {
  // Support both (id, price, token) legacy call and (id, price, price_half, token)
  let actualPriceHalf = price_half;
  let actualToken = token;
  if (
    typeof price_half === 'string' &&
    !token &&
    price_half.trim() !== '' &&
    isNaN(Number(price_half))
  ) {
    actualToken = price_half;
    actualPriceHalf = null;
  }

  const res = await fetch(`${API_BASE}/admin/dishes/${id}/price`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(actualToken ? { Authorization: `Bearer ${actualToken}` } : {}),
    },
    body: JSON.stringify({ price, price_half: actualPriceHalf }),
  });
  return handleResponse(res, 'Failed to update price');
}

export async function deleteDish(id, token) {
  const res = await fetch(`${API_BASE}/admin/dishes/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return handleResponse(res, 'Failed to delete dish');
}

export async function fetchAnnouncements() {
  const res = await fetch(`${API_BASE}/announcements`);
  return handleResponse(res, 'Failed to fetch announcements');
}

export async function fetchSuperAnnouncements(token) {
  const res = await fetch(`${API_BASE}/superadmin/announcements`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to fetch announcements');
}

export async function createAnnouncement(message, type, token, audience = 'all') {
  const res = await fetch(`${API_BASE}/superadmin/announcements`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ message, type, audience })
  });
  return handleResponse(res, 'Failed to create announcement');
}

export async function deleteAnnouncement(id, token) {
  const res = await fetch(`${API_BASE}/superadmin/announcements/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to delete announcement');
}

export async function clearAllAnnouncements(token) {
  const res = await fetch(`${API_BASE}/superadmin/announcements`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to clear all announcements');
}

export async function fetchSaaSPlans(token) {
  const res = await fetch(`${API_BASE}/superadmin/plans`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to fetch SaaS plans');
}

export async function createSaaSPlan(planData, token) {
  const res = await fetch(`${API_BASE}/superadmin/plans`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(planData)
  });
  return handleResponse(res, 'Failed to create SaaS plan');
}

export async function updateSaaSPlan(key, planData, token) {
  const res = await fetch(`${API_BASE}/superadmin/plans/${key}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(planData)
  });
  return handleResponse(res, 'Failed to update SaaS plan');
}

export async function deleteSaaSPlan(key, token) {
  const res = await fetch(`${API_BASE}/superadmin/plans/${key}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to delete SaaS plan');
}

export async function fetchAuditLogs(token, params = {}) {
  const queryParams = new URLSearchParams();
  if (params && typeof params === 'object') {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '' && value !== 'all') {
        queryParams.append(key, String(value));
      }
    });
  }
  const queryString = queryParams.toString();
  const url = `${API_BASE}/superadmin/audit-logs${queryString ? `?${queryString}` : ''}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to fetch audit logs');
}

export async function verifyCustomerLocationApi(payload) {
  const res = await fetch(`${API_BASE}/orders/verify-location`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'Location verification failed');
}

export async function requestStaffPresenceVerification(payload) {
  const res = await fetch(`${API_BASE}/orders/presence/request-staff`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'Failed to request staff verification');
}

export async function fetchPresenceStatus(verificationToken) {
  const res = await fetch(`${API_BASE}/orders/presence-status/${encodeURIComponent(verificationToken)}`, {
    cache: 'no-store'
  });
  return handleResponse(res, 'Failed to fetch verification status');
}

export async function fetchPresencePolicy(slug = '') {
  const url = slug ? `${API_BASE}/orders/presence-policy?slug=${encodeURIComponent(slug)}` : `${API_BASE}/orders/presence-policy`;
  const res = await fetch(url, { cache: 'no-store' });
  return handleResponse(res, 'Failed to fetch presence policy');
}

export async function createDirectOrder(orderData, idempotencyKey = null) {
  const headers = { 'Content-Type': 'application/json' };

  // High-entropy, stable customer session scope for safe idempotency & tracking
  let sessionToken = safeStorageGet('tq_customer_session_token', '', 'session') || inMemoryCustomerSessionToken;
  if (!sessionToken || sessionToken.length < 16) {
    if (typeof window !== 'undefined' && window.crypto && window.crypto.randomUUID) {
      sessionToken = window.crypto.randomUUID().replace(/-/g, '');
    } else {
      sessionToken = Date.now().toString(36) + Math.random().toString(36).substring(2) + Math.random().toString(36).substring(2);
    }
    inMemoryCustomerSessionToken = sessionToken;
    safeStorageSet('tq_customer_session_token', sessionToken, 'session');
  } else {
    inMemoryCustomerSessionToken = sessionToken;
  }

  const effectiveSession = orderData?.customer_session_token || sessionToken;
  if (effectiveSession) {
    headers['X-Customer-Session'] = effectiveSession;
  }

  const effectiveIdempKey = idempotencyKey || orderData?.idempotency_key;
  if (effectiveIdempKey) {
    headers['X-Idempotency-Key'] = String(effectiveIdempKey).trim();
  }

  return fetchWithTimeout(`${API_BASE}/orders`, {
    method: 'POST',
    headers,
    body: JSON.stringify(orderData),
  }, 15000, 'Failed to place order');
}

export async function createAdminPosOrder(token, orderData) {
  const authToken = token || safeStorageGet('touchqr_admin_token', '', 'local') || '';
  const headers = buildAuthHeaders(authToken, { 'Content-Type': 'application/json' });
  if (orderData && orderData.idempotency_key) {
    headers['X-Idempotency-Key'] = String(orderData.idempotency_key).trim();
  }
  return fetchWithTimeout(`${API_BASE}/admin/pos-order`, {
    method: 'POST',
    headers,
    body: JSON.stringify(orderData)
  }, 15000, 'Failed to create POS counter order');
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000, errorMsg = 'Request failed') {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    return await handleResponse(res, errorMsg);
  } catch (err) {
    if (err && err.name === 'AbortError') {
      const timeoutErr = new Error(`${errorMsg} (request timed out)`);
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

const adminOrdersEtagCache = new Map();

export async function fetchAdminOrders(token, scope = 'live', options = {}) {
  const dateFilter = typeof options?.date === 'string' ? options.date.trim() : '';
  const useEtag = Boolean(options?.useEtag) && !dateFilter;
  const cacheKey = `${token}::${scope}`;
  const headers = { Authorization: `Bearer ${token}` };
  if (useEtag && adminOrdersEtagCache.has(cacheKey)) {
    headers['If-None-Match'] = adminOrdersEtagCache.get(cacheKey);
  }
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), 10000);
  try {
    const querySuffix = dateFilter
      ? `scope=${encodeURIComponent(scope)}&date=${encodeURIComponent(dateFilter)}`
      : `scope=${encodeURIComponent(scope)}`;
    const res = await fetch(`${API_BASE}/admin/orders?${querySuffix}`, {
      headers,
      cache: 'no-store',
      signal: controller.signal
    });
    if (useEtag && res.status === 304) {
      return { __notModified: true };
    }
    const nextEtag = res.headers?.get?.('etag');
    if (useEtag && nextEtag) {
      if (adminOrdersEtagCache.size > 100) adminOrdersEtagCache.clear();
      adminOrdersEtagCache.set(cacheKey, nextEtag);
    }
    return handleResponse(res, 'Failed to fetch orders');
  } finally {
    clearTimeout(tid);
  }
}

export async function updateOrderStatus(id, status, token, extraBody = {}) {
  const payload = typeof status === 'object' ? { ...status } : { status, ...extraBody };
  const res = await fetch(`${API_BASE}/admin/orders/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(payload)
  });
  return handleResponse(res, 'Failed to update order status');
}

export async function fireCinemaIntervalBatch(token, screenNumber = null) {
  const res = await fetch(`${API_BASE}/admin/cinema/fire-interval-batch`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(screenNumber ? { screen_number: screenNumber } : {})
  });
  return handleResponse(res, 'Failed to fire interval batch');
}

export async function assignOrderRunner(id, runnerName, token) {
  const res = await fetch(`${API_BASE}/admin/orders/${encodeURIComponent(id)}/assign-runner`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ runner_name: runnerName || '' })
  });
  return handleResponse(res, 'Failed to assign runner');
}

export async function fetchCinemaRunners(token) {
  const res = await fetch(`${API_BASE}/admin/cinema/runners`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to load runners');
}

export async function createCinemaRunner(payload, token) {
  const res = await fetch(`${API_BASE}/admin/cinema/runners`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload)
  });
  return handleResponse(res, 'Failed to create runner');
}

export async function updateCinemaRunner(id, payload, token) {
  const res = await fetch(`${API_BASE}/admin/cinema/runners/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload)
  });
  return handleResponse(res, 'Failed to update runner');
}

export async function forceLogoutCinemaRunner(id, token) {
  const res = await fetch(`${API_BASE}/admin/cinema/runners/${encodeURIComponent(id)}/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to force logout runner');
}

export async function forceLogoutAllCinemaRunners(token) {
  const res = await fetch(`${API_BASE}/admin/cinema/runners/logout-all`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to logout all runners');
}

export async function deleteCinemaRunner(id, token) {
  const res = await fetch(`${API_BASE}/admin/cinema/runners/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to delete runner');
}

export async function checkoutHotelRoom(roomNumber, paymentMethod, token) {
  const res = await fetch(`${API_BASE}/admin/hotel/checkout-room`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ room_number: roomNumber, payment_method: paymentMethod || 'cash' })
  });
  return handleResponse(res, 'Failed to check out room');
}

export async function fetchHotelStaff(token) {
  const res = await fetch(`${API_BASE}/admin/hotel/staff`, { headers: { Authorization: `Bearer ${token}` } });
  return handleResponse(res, 'Failed to load hotel staff');
}

export async function createHotelStaff(payload, token) {
  const res = await fetch(`${API_BASE}/admin/hotel/staff`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload)
  });
  return handleResponse(res, 'Failed to create hotel staff');
}

export async function updateHotelStaff(id, payload, token) {
  const res = await fetch(`${API_BASE}/admin/hotel/staff/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload)
  });
  return handleResponse(res, 'Failed to update hotel staff');
}

export async function forceLogoutHotelStaff(id, token) {
  const res = await fetch(`${API_BASE}/admin/hotel/staff/${encodeURIComponent(id)}/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to logout staff');
}

export async function forceLogoutAllHotelStaff(token) {
  const res = await fetch(`${API_BASE}/admin/hotel/staff/logout-all`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to logout all staff');
}

export async function deleteHotelStaff(id, token) {
  const res = await fetch(`${API_BASE}/admin/hotel/staff/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to delete hotel staff');
}

// 🍽️ Waiter Staff Management (Dine-In Verticals)
export async function fetchWaiters(token) {
  const res = await fetch(`${API_BASE}/admin/waiters`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to load waiters');
}

export async function createWaiter(payload, token) {
  const res = await fetch(`${API_BASE}/admin/waiters`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload)
  });
  return handleResponse(res, 'Failed to create waiter');
}

export async function updateWaiter(id, payload, token) {
  const res = await fetch(`${API_BASE}/admin/waiters/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload)
  });
  return handleResponse(res, 'Failed to update waiter');
}

export async function forceLogoutWaiter(id, token) {
  const res = await fetch(`${API_BASE}/admin/waiters/${encodeURIComponent(id)}/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to logout waiter');
}

export async function forceLogoutAllWaiters(token) {
  const res = await fetch(`${API_BASE}/admin/waiters/logout-all`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to logout all waiters');
}

export async function deleteWaiter(id, token) {
  const res = await fetch(`${API_BASE}/admin/waiters/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to delete waiter');
}

export async function verifyAdminOrderPayment(id, action, token, paymentReference = '') {
  const res = await fetch(`${API_BASE}/admin/orders/${encodeURIComponent(id)}/verify-payment`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      action: action || 'verify_upi',
      ...(paymentReference ? { payment_reference: paymentReference } : {})
    })
  });
  return handleResponse(res, 'Failed to verify payment');
}

export async function refundAdminOrder(id, { amount, reason } = {}, token) {
  const res = await fetch(`${API_BASE}/admin/orders/${encodeURIComponent(id)}/refund`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      ...(amount !== undefined && amount !== null && amount !== '' ? { amount: Number(amount) } : {}),
      reason: String(reason || '').trim()
    })
  });
  return handleResponse(res, 'Failed to process PhonePe refund');
}

export async function submitCustomerUpiReference(orderId, paymentReference, slug, trackingToken) {
  const res = await fetch(`${API_BASE}/orders/${encodeURIComponent(orderId)}/upi-reference`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(trackingToken ? { 'X-Order-Tracking-Token': trackingToken } : {})
    },
    body: JSON.stringify({
      slug,
      payment_reference: paymentReference
    })
  });
  return handleResponse(res, 'Failed to submit UPI reference');
}

export async function createCustomerPgOrder(orderId, slug, trackingToken, returnUrl = '') {
  const res = await fetch(`${API_BASE}/payment/customer-order/create`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(trackingToken ? { 'X-Order-Tracking-Token': trackingToken } : {})
    },
    body: JSON.stringify({
      order_id: orderId,
      slug,
      ...(returnUrl ? { return_url: returnUrl } : {})
    })
  });
  return handleResponse(res, 'Failed to initiate online payment');
}

export async function verifyCustomerPgOrder(orderId, slug, trackingToken) {
  const res = await fetch(`${API_BASE}/payment/customer-order/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(trackingToken ? { 'X-Order-Tracking-Token': trackingToken } : {})
    },
    body: JSON.stringify({
      order_id: orderId,
      slug
    })
  });
  return handleResponse(res, 'Failed to verify online payment');
}

export async function fetchAdminPhonePeSettings(token) {
  const res = await fetch(`${API_BASE}/admin/phonepe-settings`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to load PhonePe settings');
}

export async function updateAdminPhonePeSettings(token, payload) {
  const res = await fetch(`${API_BASE}/admin/phonepe-settings`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(payload || {})
  });
  return handleResponse(res, 'Failed to save PhonePe settings');
}

export async function trackOrderStatus(id, slug = '', trackingToken = '', observerToken = '') {
  const cleanId = encodeURIComponent(id);
  const cleanSlug = slug ? String(slug).trim().toLowerCase() : '';
  const url = cleanSlug
    ? `${API_BASE}/orders/track/${cleanId}?slug=${encodeURIComponent(cleanSlug)}`
    : `${API_BASE}/orders/track/${cleanId}`;
  const headers = {};
  const activeTrackingOrderMatch = cleanSlug
    ? safeStorageGet(`tq_active_tracking_order_${cleanSlug}`, '', 'session')
    : '';
  const canUseFallbackActiveTrackingTok = !activeTrackingOrderMatch || String(activeTrackingOrderMatch) === String(id);
  const storedToken =
    safeStorageGet(`tq_track_${id}`, '', 'session') ||
    safeStorageGet(`tq_track_${id}`, '', 'local') ||
    (cleanSlug && canUseFallbackActiveTrackingTok ? safeStorageGet(`tq_active_tracking_token_${cleanSlug}`, '', 'session') : '') ||
    '';
  const storedObserverToken =
    safeStorageGet(`tq_obs_${id}`, '', 'session') ||
    safeStorageGet(`tq_obs_${id}`, '', 'local') ||
    (cleanSlug ? safeStorageGet(`tq_active_observer_token_${cleanSlug}`, '', 'session') : '') ||
    '';
  const cleanTrackingToken = trackingToken || storedToken;
  const cleanObserverToken = observerToken || storedObserverToken;
  if (cleanTrackingToken) {
    headers['X-Order-Tracking-Token'] = cleanTrackingToken;
  }
  if (cleanObserverToken) {
    headers['X-Session-Observer-Token'] = cleanObserverToken;
  }
  return fetchWithTimeout(url, { headers, cache: 'no-store' }, 8000, 'Failed to track order');
}

export async function fetchActiveTableOrder(slug, tableNumber, token = '', spaceType = 'table', prevOrderId = '', authCredentials = {}) {
  let url = `${API_BASE}/orders/active-table?slug=${encodeURIComponent(slug)}&table_number=${encodeURIComponent(tableNumber)}`;
  if (token) url += `&tkn=${encodeURIComponent(token)}`;
  if (spaceType) url += `&space_type=${encodeURIComponent(spaceType)}`;
  if (prevOrderId) url += `&prev_order_id=${encodeURIComponent(prevOrderId)}`;
  const headers = {};
  const observerToken = typeof authCredentials === 'string'
    ? String(authCredentials).trim()
    : String(authCredentials?.observerToken || '').trim();
  const trackingToken = typeof authCredentials === 'object' && authCredentials
    ? String(authCredentials?.trackingToken || '').trim()
    : '';
  if (observerToken) headers['X-Session-Observer-Token'] = observerToken;
  if (trackingToken) headers['X-Order-Tracking-Token'] = trackingToken;
  const opts = { cache: 'no-store' };
  if (Object.keys(headers).length > 0) opts.headers = headers;
  return fetchWithTimeout(url, opts, 8000, 'Failed to fetch active space order');
}

export const fetchActiveSpaceOrder = fetchActiveTableOrder;

/**
 * Subscribe to real-time SSE order lifecycle updates using fetch streaming (supports custom tracking headers).
 * Resolves cleanly when aborted or closed. Non-fatal on environments without ReadableStream support.
 */
export async function subscribeOrderLiveStream({
  slug,
  orderId = '',
  tableNumber = '',
  spaceType = 'table',
  tableToken = '',
  trackingToken = '',
  observerToken = '',
  signal,
  onOpen,
  onEvent
} = {}) {
  if (!slug || (!orderId && (!tableNumber || !tableToken)) || typeof fetch !== 'function') {
    return { ok: false, status: 0 };
  }
  const params = new URLSearchParams();
  params.set('slug', slug);
  if (orderId) params.set('order_id', String(orderId));
  if (tableNumber) params.set('table_number', String(tableNumber));
  if (spaceType) params.set('space_type', String(spaceType));
  if (tableToken) params.set('tkn', String(tableToken));

  const headers = { Accept: 'text/event-stream' };
  if (trackingToken) headers['X-Order-Tracking-Token'] = String(trackingToken).trim();
  if (observerToken) headers['X-Session-Observer-Token'] = String(observerToken).trim();

  try {
    const res = await fetch(`${API_BASE}/orders/live-stream?${params.toString()}`, {
      method: 'GET',
      headers,
      signal,
      cache: 'no-store'
    });
    const contentType = res.headers && typeof res.headers.get === 'function'
      ? String(res.headers.get('content-type') || '').toLowerCase()
      : '';
    if (res.ok && contentType && !contentType.includes('text/event-stream')) {
      return { ok: false, mode: 'poll', status: res.status };
    }
    if (!res.ok || !res.body || typeof res.body.getReader !== 'function') {
      return { ok: false, status: res.status };
    }
    if (typeof onOpen === 'function') {
      try { onOpen(); } catch { }
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() || '';
      for (const block of frames) {
        const lines = block.split(/\r?\n/);
        let eventName = 'message';
        let dataLine = '';
        for (const ln of lines) {
          if (ln.startsWith('event:')) eventName = ln.slice(6).trim();
          else if (ln.startsWith('data:')) dataLine += ln.slice(5).trim();
        }
        if (eventName === 'order_update' && dataLine && typeof onEvent === 'function') {
          try {
            onEvent(JSON.parse(dataLine));
          } catch { }
        }
      }
    }
    return { ok: true, status: res.status };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return { ok: true, aborted: true };
    }
    return { ok: false, status: 0 };
  }
}

export async function createServiceRequest(data) {
  const res = await fetch(`${API_BASE}/service-requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return handleResponse(res, 'Failed to submit service request');
}

export async function fetchServiceRequests(token) {
  return fetchWithTimeout(
    `${API_BASE}/admin/service-requests`,
    { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' },
    10000,
    'Failed to fetch service requests'
  );
}

export async function resolveServiceRequest(id, token) {
  const res = await fetch(`${API_BASE}/admin/service-requests/${encodeURIComponent(id)}/resolve`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to resolve service request');
}

export async function approvePresenceRequest(id, token) {
  const res = await fetch(`${API_BASE}/admin/service-requests/${encodeURIComponent(id)}/approve-presence`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    }
  });
  return handleResponse(res, 'Failed to approve presence verification');
}

export async function rejectPresenceRequest(id, token, reason = 'Rejected by staff') {
  const res = await fetch(`${API_BASE}/admin/service-requests/${encodeURIComponent(id)}/reject-presence`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ rejection_reason: reason })
  });
  return handleResponse(res, 'Failed to reject presence verification');
}

function buildAnalyticsUrl(endpoint, period = 'all', year = null, month = null) {
  let url = `${API_BASE}${endpoint}`;
  const params = new URLSearchParams();
  if (year && month) {
    params.append('year', year);
    params.append('month', month);
  } else if (period && period !== 'all') {
    params.append('period', period);
  }
  const qs = params.toString();
  if (qs) url += `?${qs}`;
  return url;
}

function parseContentDispositionFilename(res, fallbackName) {
  const cd = res?.headers?.get('Content-Disposition') || '';
  const utf8Match = cd.match(/filename\*\s*=\s*UTF-8''([^;\r\n]+)/i);
  if (utf8Match && utf8Match[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^"|"$/g, ''));
    } catch (_) {
      return utf8Match[1].trim().replace(/^"|"$/g, '');
    }
  }
  const quotedMatch = cd.match(/filename\s*=\s*"([^"]+)"/i);
  if (quotedMatch && quotedMatch[1]) return quotedMatch[1].trim();
  const unquotedMatch = cd.match(/filename\s*=\s*([^;\r\n]+)/i);
  if (unquotedMatch && unquotedMatch[1]) return unquotedMatch[1].trim();
  return fallbackName;
}

async function fetchAnalyticsExportBlob(endpoint, fallbackName, token, period = 'all', year = null, month = null) {
  const url = buildAnalyticsUrl(endpoint, period, year, month);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let errData = {};
      if (errText && errText.trim()) {
        try {
          errData = JSON.parse(errText);
        } catch { }
      }
      const err = new Error(errData.message || errData.error || `Export failed with HTTP ${res.status}`);
      err.status = res.status;
      err.feature = errData.feature;
      err.error = errData.error || '';
      err.code = errData.code || errData.error || '';
      const isExpiredToken =
        res.status === 403 &&
        (errData.error === 'Invalid or expired token.' ||
          (typeof errData.message === 'string' && errData.message.toLowerCase().includes('expired token')));
      if (res.status === 401 || isExpiredToken) {
        err.isUnauthorized = true;
      }
      if (
        !err.isUnauthorized &&
        res.status === 403 &&
        (errData.error === 'SUBSCRIPTION_EXPIRED' ||
          errData.error === 'Subscription Expired' ||
          (typeof errData.message === 'string' && /subscription.*expired/i.test(errData.message)))
      ) {
        err.isSubscriptionExpired = true;
        err.code = 'SUBSCRIPTION_EXPIRED';
      }
      throw err;
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      throw new Error('Server returned an unexpected HTML page instead of the export file');
    }
    const blob = await res.blob();
    const filename = parseContentDispositionFilename(res, fallbackName);
    return { blob, filename };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      const timeoutErr = new Error('Export request timed out. Please try again.');
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function fetchAdminAnalytics(token, period = 'all', year = null, month = null) {
  const url = buildAnalyticsUrl('/admin/analytics', period, year, month);

  return fetchWithTimeout(
    url,
    { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' },
    20000,
    'Failed to fetch analytics'
  );
}

export async function exportAdminAnalyticsCSV(token, period = 'all', year = null, month = null) {
  const { blob, filename } = await fetchAnalyticsExportBlob(
    '/admin/analytics/export/csv',
    'Sales_Report.csv',
    token,
    period,
    year,
    month
  );
  try {
    Object.defineProperty(blob, 'filename', { value: filename, configurable: true });
  } catch (_) { }
  return blob;
}

export async function exportAdminAnalyticsXLSX(token, period = 'all', year = null, month = null) {
  return fetchAnalyticsExportBlob(
    '/admin/analytics/export/xlsx',
    'Sales_Report.xlsx',
    token,
    period,
    year,
    month
  );
}

// ========== COMBO / THALI DEALS ==========

export async function fetchCombos(slug = '') {
  const params = new URLSearchParams();
  if (slug) params.append('slug', slug);
  const res = await fetch(`${API_BASE}/combos?${params.toString()}`, { cache: 'no-store' });
  return handleResponse(res, 'Failed to fetch combos');
}

export async function fetchAdminCombos(token) {
  const res = await fetch(`${API_BASE}/admin/combos`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    cache: 'no-store'
  });
  return handleResponse(res, 'Failed to fetch combos');
}

export async function createCombo(comboData, token) {
  const res = await fetch(`${API_BASE}/admin/combos`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(comboData),
  });
  return handleResponse(res, 'Failed to create combo');
}

export async function updateCombo(id, comboData, token) {
  const res = await fetch(`${API_BASE}/admin/combos/${id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(comboData),
  });
  return handleResponse(res, 'Failed to update combo');
}

export async function deleteCombo(id, token) {
  const res = await fetch(`${API_BASE}/admin/combos/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return handleResponse(res, 'Failed to delete combo');
}

export async function toggleComboAvailability(id, available, token) {
  const res = await fetch(`${API_BASE}/admin/combos/${id}/toggle`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ available }),
  });
  return handleResponse(res, 'Failed to toggle combo availability');
}

export async function optimizeDatabase(param1, param2) {
  let token = param1;
  let daysOld = 90;
  if (typeof param1 === 'number') {
    daysOld = param1;
    token = param2;
  } else if (typeof param2 === 'number') {
    daysOld = param2;
  }
  if (!token || typeof token !== 'string') {
    throw new Error('Authentication required');
  }
  const res = await fetch(`${API_BASE}/admin/optimize-db`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ daysOld }),
  });
  return handleResponse(res, 'Failed to optimize database');
}

export async function superAdminOptimizeDatabase(daysOld = 90, token) {
  const res = await fetch(`${API_BASE}/superadmin/optimize-db`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ daysOld }),
  });
  return handleResponse(res, 'Failed to run global database optimization');
}

export async function updateSuperAdminCredentials(credentialsData, token) {
  const res = await fetch(`${API_BASE}/superadmin/change-credentials`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(credentialsData),
  });
  return handleResponse(res, 'Failed to update master credentials');
}

export async function fetchPaymentConfig() {
  const res = await fetch(`${API_BASE}/payment/config-status`);
  return handleResponse(res, 'Failed to fetch payment config');
}

export async function createCashfreeSubscription(planTier, token, returnUrl, couponCode, billingCycle) {
  const res = await fetch(`${API_BASE}/payment/create-subscription`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      plan_tier: planTier,
      return_url: returnUrl,
      ...(couponCode ? { coupon_code: couponCode } : {}),
      ...(billingCycle ? { billing_cycle: billingCycle } : {})
    }),
  });
  return handleResponse(res, 'Failed to create subscription session');
}

export async function verifyCashfreeSubscription(subscriptionId, token) {
  const res = await fetch(`${API_BASE}/payment/verify-subscription?subscription_id=${encodeURIComponent(subscriptionId)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  return handleResponse(res, 'Failed to verify subscription status');
}

export async function createCashfreeRenewalOrder(planTier, token, billingCycle, couponCode) {
  const res = await fetch(`${API_BASE}/payment/create-renewal-order`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      plan_tier: planTier,
      ...(billingCycle ? { billing_cycle: billingCycle } : {}),
      ...(couponCode ? { coupon_code: couponCode } : {})
    }),
  });
  return handleResponse(res, 'Failed to create renewal payment order');
}

export async function verifyCashfreeRenewalOrder(orderId, token) {
  const res = await fetch(`${API_BASE}/payment/verify-renewal-order?order_id=${encodeURIComponent(orderId)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  return handleResponse(res, 'Failed to verify renewal payment');
}

export async function cancelSubscription(token, reason) {
  const res = await fetch(`${API_BASE}/payment/cancel-mandate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ reason: reason || null }),
  });
  return handleResponse(res, 'Failed to cancel subscription');
}

export async function reactivateSubscription(token) {
  const res = await fetch(`${API_BASE}/payment/reactivate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  return handleResponse(res, 'Failed to reactivate auto-renew');
}

export async function changePlan(planKey, token) {
  const res = await fetch(`${API_BASE}/payment/change-plan`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ plan: planKey }),
  });
  return handleResponse(res, 'Failed to change plan');
}

export async function fetchPaymentHistory(token, params = {}) {
  const qs = new URLSearchParams();
  if (params.status && params.status !== 'all') qs.set('status', params.status);
  if (params.search) qs.set('search', params.search);
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  const queryStr = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`${API_BASE}/payment/history${queryStr}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to fetch payment history');
}

export async function fetchBillingInvoices(token, params = {}) {
  const qs = new URLSearchParams();
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.type && params.type !== 'all') qs.set('type', params.type);
  const queryStr = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`${API_BASE}/payment/invoices${queryStr}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to fetch invoices');
}

export async function fetchBillingDetails(token) {
  const res = await fetch(`${API_BASE}/payment/billing-details`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to fetch billing details');
}

export async function updateBillingDetails(token, payload) {
  const res = await fetch(`${API_BASE}/payment/billing-details`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(payload)
  });
  return handleResponse(res, 'Failed to update billing details');
}

export async function fetchMonthlyBillingReport(token, params = {}) {
  const qs = new URLSearchParams();
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.status && params.status !== 'all') qs.set('status', params.status);
  const queryStr = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`${API_BASE}/payment/reports/monthly${queryStr}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to fetch billing report');
}

export async function downloadBillingCsv(token, params = {}) {
  const qs = new URLSearchParams();
  if (params.mode) qs.set('mode', params.mode);
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.status && params.status !== 'all') qs.set('status', params.status);
  const queryStr = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`${API_BASE}/payment/reports/export-csv${queryStr}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) throw new Error('Failed to export CSV');
  return res.text();
}

export async function downloadBillingInvoicePdf(token, invoiceId, kind = 'invoice') {
  const res = await fetch(`${API_BASE}/payment/invoices/${encodeURIComponent(invoiceId)}/pdf?kind=${encodeURIComponent(kind)}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) throw new Error('Failed to download PDF');
  return res.blob();
}

export async function fetchSubscriptionStatus(token) {
  const res = await fetch(`${API_BASE}/admin/subscription-status`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to fetch subscription status');
}

export async function fetchPublicPlans(industry = '') {
  const cleanInd = industry ? String(industry).trim().toLowerCase() : '';
  const url = cleanInd ? `${API_BASE}/plans?industry=${encodeURIComponent(cleanInd)}` : `${API_BASE}/plans`;
  const res = await fetch(url);
  return handleResponse(res, 'Failed to fetch plans');
}

// ========== CINEMA SCREENS & SEATS ==========

export async function fetchCinemaScreens(token) {
  const res = await fetch(`${API_BASE}/admin/cinema/screens`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to fetch cinema screens');
}

export async function createCinemaScreen(token, data) {
  const res = await fetch(`${API_BASE}/admin/cinema/screens`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(data)
  });
  return handleResponse(res, 'Failed to create cinema screen');
}

export async function updateCinemaScreen(token, screenId, data) {
  const res = await fetch(`${API_BASE}/admin/cinema/screens/${encodeURIComponent(screenId)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(data)
  });
  return handleResponse(res, 'Failed to update cinema screen');
}

export async function deleteCinemaScreen(token, screenId) {
  const res = await fetch(`${API_BASE}/admin/cinema/screens/${encodeURIComponent(screenId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to delete cinema screen');
}

export async function fetchCinemaSeats(token, screenId = null) {
  let url = `${API_BASE}/admin/cinema/seats`;
  if (screenId) url += `?screen_id=${encodeURIComponent(screenId)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to fetch cinema seats');
}

export async function batchCreateCinemaSeats(token, data) {
  const res = await fetch(`${API_BASE}/admin/cinema/seats/batch`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(data)
  });
  return handleResponse(res, 'Failed to configure cinema seats');
}

export async function deleteCinemaSeat(token, seatId) {
  const res = await fetch(`${API_BASE}/admin/cinema/seats/${encodeURIComponent(seatId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to delete cinema seat');
}

export async function updateCinemaSeat(token, seatId, data) {
  const res = await fetch(`${API_BASE}/admin/cinema/seats/${encodeURIComponent(seatId)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(data || {})
  });
  return handleResponse(res, 'Failed to update cinema seat');
}

export async function fetchCinemaShows(token) {
  const res = await fetch(`${API_BASE}/admin/cinema/shows`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to fetch cinema shows');
}

export async function createCinemaShow(token, data) {
  const res = await fetch(`${API_BASE}/admin/cinema/shows`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(data || {})
  });
  return handleResponse(res, 'Failed to create cinema show');
}

export async function deleteCinemaShow(token, showId) {
  const res = await fetch(`${API_BASE}/admin/cinema/shows/${encodeURIComponent(showId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to delete cinema show');
}

// ========== OFFERS & PROMOTIONS CLIENT API ==========

export async function fetchAdminOffers(token) {
  const res = await fetch(`${API_BASE}/admin/offers`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store'
  });
  return handleResponse(res, 'Failed to fetch offers');
}

export async function createAdminOffer(offerData, token) {
  const res = await fetch(`${API_BASE}/admin/offers`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(offerData)
  });
  return handleResponse(res, 'Failed to create offer');
}

export async function updateAdminOffer(id, offerData, token) {
  const res = await fetch(`${API_BASE}/admin/offers/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(offerData)
  });
  return handleResponse(res, 'Failed to update offer');
}

export async function toggleAdminOffer(id, active, token) {
  const res = await fetch(`${API_BASE}/admin/offers/${encodeURIComponent(id)}/toggle`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ active })
  });
  return handleResponse(res, 'Failed to toggle offer status');
}

export async function deleteAdminOffer(id, token) {
  const res = await fetch(`${API_BASE}/admin/offers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to delete offer');
}

export async function generateQrTokensApi(token, payload) {
  const res = await fetch(`${API_BASE}/admin/qr/generate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(payload)
  });
  return handleResponse(res, 'Failed to generate secure QR token');
}

export async function rotateQrSecretApi(token, options = {}) {
  const res = await fetch(`${API_BASE}/admin/qr/rotate-secret`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ immediate: Boolean(options?.immediate) })
  });
  return handleResponse(res, 'Failed to rotate QR secret');
}

// =========================================================================
// TENANT SUPPORT TICKET API CLIENT FUNCTIONS
// =========================================================================

export async function createTenantSupportTicket(ticketData, token) {
  const res = await fetch(`${API_BASE}/admin/support/tickets`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(ticketData)
  });
  return handleResponse(res, 'Failed to create support ticket');
}

export async function fetchTenantSupportTickets(token, { page = 1, limit = 20, status = '' } = {}) {
  const params = new URLSearchParams();
  if (page) params.append('page', page);
  if (limit) params.append('limit', limit);
  if (status) params.append('status', status);

  const res = await fetch(`${API_BASE}/admin/support/tickets?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store'
  });
  return handleResponse(res, 'Failed to fetch support tickets');
}

export async function fetchTenantSupportTicketDetails(ticketId, token) {
  const res = await fetch(`${API_BASE}/admin/support/tickets/${encodeURIComponent(ticketId)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store'
  });
  return handleResponse(res, 'Failed to fetch ticket details');
}

export async function addTenantSupportTicketReply(ticketId, message, token) {
  const res = await fetch(`${API_BASE}/admin/support/tickets/${encodeURIComponent(ticketId)}/reply`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ message })
  });
  return handleResponse(res, 'Failed to send reply');
}

// =========================================================================
// SUPER ADMIN SUPPORT TICKET API CLIENT FUNCTIONS
// =========================================================================

export async function fetchSuperAdminSupportOperators(token) {
  const res = await fetch(`${API_BASE}/superadmin/support/operators`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store'
  });
  return handleResponse(res, 'Failed to fetch support operators');
}

export async function fetchSuperAdminSupportTickets(token, { page = 1, limit = 50, status = '', priority = '', category = '', business_type = '', restaurant_id = '', search = '' } = {}) {
  const params = new URLSearchParams();
  if (page) params.append('page', page);
  if (limit) params.append('limit', limit);
  if (status) params.append('status', status);
  if (priority) params.append('priority', priority);
  if (category) params.append('category', category);
  if (business_type) params.append('business_type', business_type);
  if (restaurant_id) params.append('restaurant_id', restaurant_id);
  if (search) params.append('search', search);

  const res = await fetch(`${API_BASE}/superadmin/support/tickets?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store'
  });
  return handleResponse(res, 'Failed to fetch support tickets');
}

export async function fetchSuperAdminSupportTicketDetails(ticketId, token) {
  const res = await fetch(`${API_BASE}/superadmin/support/tickets/${encodeURIComponent(ticketId)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store'
  });
  return handleResponse(res, 'Failed to fetch ticket details');
}

export async function updateSuperAdminSupportTicket(ticketId, updateData, token) {
  const res = await fetch(`${API_BASE}/superadmin/support/tickets/${encodeURIComponent(ticketId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(updateData)
  });
  return handleResponse(res, 'Failed to update support ticket');
}

export async function addSuperAdminSupportTicketReply(ticketId, payload, token) {
  let message = '';
  let status = '';
  let actualToken = token;
  if (typeof payload === 'string') {
    message = payload;
  } else if (payload && typeof payload === 'object') {
    message = payload.message || '';
    status = payload.status || '';
    if (payload.token) actualToken = payload.token;
  }
  const res = await fetch(`${API_BASE}/superadmin/support/tickets/${encodeURIComponent(ticketId)}/reply`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${actualToken}`
    },
    body: JSON.stringify({ message, status })
  });
  return handleResponse(res, 'Failed to send official reply');
}

// =============================================================================
// DAY-END CLOSING & CASHIER SHIFT REPORT CLIENT APIS
// =============================================================================

export async function fetchDayClosingSummary(token, date = '') {
  let url = `${API_BASE}/admin/day-closing/summary`;
  if (date) url += `?date=${encodeURIComponent(date)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to fetch day closing summary');
}

export async function submitDayClosing(token, payload) {
  const res = await fetch(`${API_BASE}/admin/day-closing/submit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(payload)
  });
  return handleResponse(res, 'Failed to submit day closing');
}

export async function fetchDayClosingHistory(token) {
  const res = await fetch(`${API_BASE}/admin/day-closing/history`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse(res, 'Failed to fetch day closing history');
}

// =============================================================================
// DEDUPLICATED SUBSCRIPTION STATUS FETCHER (App.jsx + AdminDashboard.jsx)
// =============================================================================
const subStatusInFlight = new Map();
const subStatusShortCache = new Map();
const SUB_STATUS_SHORT_TTL_MS = 3000;

export async function fetchAdminSubscriptionStatus(token, { force = false } = {}) {
  if (!token) return { ok: false, status: 401, data: {} };

  if (force) {
    subStatusShortCache.delete(token);
  } else {
    const cached = subStatusShortCache.get(token);
    if (cached && Date.now() - cached.ts < SUB_STATUS_SHORT_TTL_MS) {
      return cached.result;
    }
    const existing = subStatusInFlight.get(token);
    if (existing) {
      return existing;
    }
  }

  const reqPromise = (async () => {
    const res = await fetch(`${API_BASE}/admin/subscription-status`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json().catch(() => ({}));
    const result = { ok: res.ok, status: res.status, data };
    if (res.ok && data?.is_allowed !== false) {
      if (subStatusShortCache.size > 20) subStatusShortCache.clear();
      subStatusShortCache.set(token, { ts: Date.now(), result });
    } else {
      subStatusShortCache.delete(token);
    }
    return result;
  })().finally(() => {
    subStatusInFlight.delete(token);
  });

  subStatusInFlight.set(token, reqPromise);
  return reqPromise;
}



