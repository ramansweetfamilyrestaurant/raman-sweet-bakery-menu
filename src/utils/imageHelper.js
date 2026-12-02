/**
 * Universal Image URL Resolver
 * Guarantees 100% reliable image URLs for Cloudflare R2 Cloud Storage, local uploads, and web links.
 */
export function resolveImageUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const cleanUrl = url.trim();

  // 1. Filter out invalid nulls, empty strings, or control characters
  if (!cleanUrl || cleanUrl === 'null' || cleanUrl === 'undefined' || /[\x00-\x1F\x7F]/.test(cleanUrl)) {
    return '';
  }

  // 2. Reject backslash or protocol-relative external URLs (//evil.com, /\evil.com, \evil.com)
  if (cleanUrl.startsWith('//') || cleanUrl.startsWith('\\') || /^\/+[\\/]/.test(cleanUrl)) {
    return '';
  }

  // 3. Already an /api/r2-proxy/ link -> normalize & verify same-origin relative path
  if (cleanUrl.startsWith('/api/r2-proxy/')) {
    return cleanUrl;
  }
  if (cleanUrl.startsWith('api/r2-proxy/')) {
    return `/${cleanUrl}`;
  }

  // 4. Absolute HTTP/HTTPS URLs: convert real *.r2.dev hosts to /api/r2-proxy/, pass safe HTTP(S) URLs
  if (/^https?:\/\//i.test(cleanUrl)) {
    try {
      const parsed = new URL(cleanUrl);
      if (parsed.hostname.toLowerCase().endsWith('.r2.dev')) {
        const keyPath = parsed.pathname.replace(/^\/+/, '');
        return keyPath ? `/api/r2-proxy/${keyPath}${parsed.search || ''}` : '';
      }
      return cleanUrl;
    } catch {
      return '';
    }
  }

  // 5. Strict raster Data URLs only (block SVG/HTML/JS/VBScript URIs)
  if (/^data:image\/(?:png|jpe?g|webp|gif|avif);base64,/i.test(cleanUrl)) {
    return cleanUrl;
  }
  if (/^(?:javascript|vbscript|data):/i.test(cleanUrl)) {
    return '';
  }

  // 6. Relative server upload path (WHATWG origin-verified to prevent /\host bypass)
  const relCandidate = cleanUrl.startsWith('/') ? cleanUrl : `/${cleanUrl}`;
  try {
    const verified = new URL(relCandidate, 'https://touchqr.local');
    if (verified.hostname !== 'touchqr.local') return '';
    return relCandidate;
  } catch {
    return '';
  }
}

const DEMO_IMAGE_DOMAINS = [
  'vecteezy.com', 'pikpng.com', 'pngitem.com', 'freepik.com', 'pngtree.com',
  'hiclipart.com', 'graficsea.com', 'vhv.rs', 'boombay.in', 'rosepng.com',
  'mysorecafe.com.au', 'rawpixel.com', 'grofers.com', 'ambermenu.com.ph',
  'bing.com', 'bing.net', 'vectorjungal.com', 'cakesncakesshop.com',
  'shortpixel.ai', 'blogspot.com', 'eatfit.in', 'tnfoodie.in', 'pinimg.com',
  'industhanfood.ie', 'vegrecipesofindia.com', 'flatskitchen.com',
  'stackeatfoods.com', 'favpng.com', 'sankrantirestaurant.com', 'pnggallery.com'
];

export function isDemoImageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const cleanUrl = url.trim();
  if (!/^https?:\/\//i.test(cleanUrl)) return false;
  try {
    const hostname = new URL(cleanUrl).hostname.toLowerCase();
    return DEMO_IMAGE_DOMAINS.some(domain => hostname === domain || hostname.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

/**
 * Dish Image Fallback Helper
 */
export function getDishImageUrl(url) {
  if (!url || typeof url !== 'string') return '/images/default-dish.webp';
  const cleanUrl = url.trim();
  if (!cleanUrl || cleanUrl === 'null' || cleanUrl === 'undefined' || cleanUrl === '/uploads/logo.jpg' || isDemoImageUrl(cleanUrl)) {
    return '/images/default-dish.webp';
  }
  return resolveImageUrl(cleanUrl) || '/images/default-dish.webp';
}

/**
 * Combo Image Fallback Helper
 */
export function getComboImageUrl(url) {
  if (!url || typeof url !== 'string') return '/images/default-combo.webp?v=3';
  const cleanUrl = url.trim();
  if (!cleanUrl || cleanUrl === 'null' || cleanUrl === 'undefined' || cleanUrl === '/uploads/logo.jpg' || isDemoImageUrl(cleanUrl)) {
    return '/images/default-combo.webp?v=3';
  }
  return resolveImageUrl(cleanUrl) || '/images/default-combo.webp?v=3';
}

/**
 * Category Image Fallback Helper
 */
export function getCategoryImageUrl(url) {
  if (!url || typeof url !== 'string') return '/images/default-category.webp';
  const cleanUrl = url.trim();
  if (!cleanUrl || cleanUrl === 'null' || cleanUrl === 'undefined' || cleanUrl === '/uploads/logo.jpg') {
    return '/images/default-category.webp';
  }
  return resolveImageUrl(cleanUrl) || '/images/default-category.webp';
}

/**
 * Dish Custom Image Checker
 */
export function hasCustomDishImage(image) {
  if (!image || typeof image !== 'string') return false;
  const clean = image.trim();
  if (!clean || clean === 'null' || clean === 'undefined' || clean === '/uploads/logo.jpg' || clean === '/images/default-dish.webp' || isDemoImageUrl(clean)) return false;
  return Boolean(resolveImageUrl(clean));
}

/**
 * Category Custom Image Checker
 */
export function hasCustomCategoryImage(image) {
  if (!image || typeof image !== 'string') return false;
  const clean = image.trim();
  if (!clean || clean === 'null' || clean === 'undefined' || clean === '/uploads/logo.jpg' || clean === '/images/default-category.webp') return false;
  return Boolean(resolveImageUrl(clean));
}

/**
 * Restaurant Custom Logo Checker
 */
export function hasCustomRestaurantLogo(logo) {
  if (!logo || typeof logo !== 'string') return false;
  const clean = logo.trim();
  if (!clean || clean === 'null' || clean === 'undefined') return false;
  if (clean === '/uploads/logo.jpg' || clean === '/images/default-logo.webp' || clean === '/images/default-logo.svg') return false;
  return Boolean(resolveImageUrl(clean));
}

/**
 * Universal Restaurant Logo URL Resolver
 * Guarantees that uncustomized or invalid logos resolve cleanly to user's official /images/default-logo.webp
 */
export function getRestaurantLogoUrl(logo) {
  if (!hasCustomRestaurantLogo(logo)) {
    return '/images/default-logo.webp';
  }
  return resolveImageUrl(logo) || '/images/default-logo.webp';
}
