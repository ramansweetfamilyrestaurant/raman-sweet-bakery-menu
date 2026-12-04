/**
 * TouchQR — Standee Templates and Unified Rendering Engine
 * Provides shared theme palettes, vertical-specific specs (Dining, Hotel, Cinema, Counter),
 * HTML generators, print document builders, and high-resolution 300 DPI canvas rendering.
 */

import { hasCustomRestaurantLogo, resolveImageUrl } from './imageHelper.js';
import { TQ_BRAND_MARK } from '../constants/touchQrBrandArt.js';

export const STANDEE_THEMES = {
  emerald: {
    id: 'emerald',
    name: 'Emerald & Gold',
    shortName: 'Emerald & Gold',
    verticals: ['dining', 'hotel', 'counter'],
    recommendedFor: ['dining', 'hotel', 'counter'],
    badgeBg: '#0A2315',
    badgeText: '#DFBA67',
    badgeBorder: '#D4AF37',
    cardBg: '#FFFDF8',
    cardBorder: '#D4AF37',
    innerBorder: '#E5C07B',
    titleColor: '#0A2315',
    dividerColor: '#D4AF37',
    subtitleColor: '#15803D',
    accentColor: '#059669',
    qrBoxBorder: '#E5C07B',
    qrBoxBg: '#FFFFFF',
    pillBg: '#0A2315',
    pillText: '#DFBA67',
    pillBorder: '#D4AF37',
    instructionEn: '#0A2315',
    instructionHi: '#0A2315',
    stepBg: '#FAF5E8',
    stepBorder: '#E9DFC6',
    stepText: '#1E293B',
    ribbonBg: '#0A2315',
    ribbonAccent: '#D4AF37',
    ribbonText: '#F8FAFC',
    isDark: false
  },
  slate: {
    id: 'slate',
    name: 'Luxury Slate',
    shortName: 'Luxury Slate',
    verticals: ['dining', 'hotel', 'counter', 'cinema'],
    badgeBg: '#1E293B',
    badgeText: '#F8FAFC',
    badgeBorder: '#475569',
    cardBg: '#0F172A',
    cardBorder: '#334155',
    innerBorder: '#475569',
    titleColor: '#FFFFFF',
    dividerColor: '#475569',
    subtitleColor: '#94A3B8',
    accentColor: '#38BDF8',
    qrBoxBorder: '#334155',
    qrBoxBg: '#FFFFFF',
    pillBg: '#1E293B',
    pillText: '#F8FAFC',
    pillBorder: '#475569',
    instructionEn: '#F1F5F9',
    instructionHi: '#94A3B8',
    stepBg: '#1E293B',
    stepBorder: '#334155',
    stepText: '#CBD5E1',
    ribbonBg: '#1E293B',
    ribbonAccent: '#38BDF8',
    ribbonText: '#F8FAFC',
    isDark: true
  },
  royal: {
    id: 'royal',
    name: 'Royal Navy',
    shortName: 'Royal Navy',
    verticals: ['dining', 'hotel', 'counter'],
    badgeBg: '#0B192C',
    badgeText: '#F4CE14',
    badgeBorder: '#F4CE14',
    cardBg: '#FFFDF8',
    cardBorder: '#F4CE14',
    innerBorder: '#E0C097',
    titleColor: '#0B192C',
    dividerColor: '#F4CE14',
    subtitleColor: '#1E3E62',
    accentColor: '#0284C7',
    qrBoxBorder: '#E0C097',
    qrBoxBg: '#FFFFFF',
    pillBg: '#0B192C',
    pillText: '#F4CE14',
    pillBorder: '#F4CE14',
    instructionEn: '#0B192C',
    instructionHi: '#475569',
    stepBg: '#F0F9FF',
    stepBorder: '#BAE6FD',
    stepText: '#0369A1',
    ribbonBg: '#0B192C',
    ribbonAccent: '#F4CE14',
    ribbonText: '#FFFFFF',
    isDark: false
  },
  minimal: {
    id: 'minimal',
    name: 'Minimal Modern',
    shortName: 'Minimal',
    verticals: ['dining', 'hotel', 'counter'],
    badgeBg: '#18181B',
    badgeText: '#FFFFFF',
    badgeBorder: '#27272A',
    cardBg: '#FFFFFF',
    cardBorder: '#E4E4E7',
    innerBorder: '#F4F4F5',
    titleColor: '#09090B',
    dividerColor: '#D4D4D8',
    subtitleColor: '#71717A',
    accentColor: '#09090B',
    qrBoxBorder: '#E4E4E7',
    qrBoxBg: '#FFFFFF',
    pillBg: '#18181B',
    pillText: '#FFFFFF',
    pillBorder: '#27272A',
    instructionEn: '#09090B',
    instructionHi: '#71717A',
    stepBg: '#F4F4F5',
    stepBorder: '#E4E4E7',
    stepText: '#27272A',
    ribbonBg: '#18181B',
    ribbonAccent: '#A1A1AA',
    ribbonText: '#FFFFFF',
    isDark: false
  },
  hotel_sapphire: {
    id: 'hotel_sapphire',
    name: 'Hotel Sapphire (Luxury Blue)',
    shortName: 'Hotel Sapphire',
    verticals: ['hotel'],
    recommendedFor: ['hotel'],
    badgeBg: '#1E3A8A',
    badgeText: '#BFDBFE',
    badgeBorder: '#60A5FA',
    cardBg: '#0B162C',
    cardBorder: '#D4AF37',
    innerBorder: '#3B82F6',
    titleColor: '#FFFFFF',
    dividerColor: '#D4AF37',
    subtitleColor: '#93C5FD',
    accentColor: '#60A5FA',
    qrBoxBorder: '#D4AF37',
    qrBoxBg: '#FFFFFF',
    pillBg: '#1E3A8A',
    pillText: '#DBEAFE',
    pillBorder: '#60A5FA',
    instructionEn: '#F8FAFC',
    instructionHi: '#93C5FD',
    stepBg: '#132347',
    stepBorder: '#2563EB',
    stepText: '#DBEAFE',
    ribbonBg: '#172E66',
    ribbonAccent: '#D4AF37',
    ribbonText: '#EFF6FF',
    isDark: true
  },
  cinema_amber: {
    id: 'cinema_amber',
    name: 'Cinema Amber (Multiplex Gold)',
    shortName: 'Cinema Amber',
    verticals: ['cinema'],
    recommendedFor: ['cinema'],
    badgeBg: '#F59E0B',
    badgeText: '#090D16',
    badgeBorder: '#F59E0B',
    cardBg: '#090E1A',
    cardBorder: '#F59E0B',
    innerBorder: '#B45309',
    titleColor: '#FFFFFF',
    dividerColor: '#F59E0B',
    subtitleColor: '#FCD34D',
    accentColor: '#F59E0B',
    qrBoxBorder: '#F59E0B',
    qrBoxBg: '#FFFFFF',
    pillBg: '#F59E0B',
    pillText: '#090D16',
    pillBorder: '#FCD34D',
    instructionEn: '#FFFFFF',
    instructionHi: '#FCD34D',
    stepBg: '#11192B',
    stepBorder: '#78350F',
    stepText: '#FDE68A',
    ribbonBg: '#0D1526',
    ribbonAccent: '#F59E0B',
    ribbonText: '#FCD34D',
    isDark: true
  },
  crimson: {
    id: 'crimson',
    name: 'Ruby Crimson & Gold',
    shortName: 'Ruby Crimson',
    verticals: ['dining', 'hotel', 'counter'],
    badgeBg: '#881337',
    badgeText: '#FDE68A',
    badgeBorder: '#F59E0B',
    cardBg: '#FFFDF8',
    cardBorder: '#BE123C',
    innerBorder: '#FDA4AF',
    titleColor: '#881337',
    dividerColor: '#F59E0B',
    subtitleColor: '#9F1239',
    accentColor: '#E11D48',
    qrBoxBorder: '#FDA4AF',
    qrBoxBg: '#FFFFFF',
    pillBg: '#881337',
    pillText: '#FDE68A',
    pillBorder: '#F59E0B',
    instructionEn: '#881337',
    instructionHi: '#9F1239',
    stepBg: '#FFF1F2',
    stepBorder: '#FECDD3',
    stepText: '#9F1239',
    ribbonBg: '#881337',
    ribbonAccent: '#F59E0B',
    ribbonText: '#FFF1F2',
    isDark: false
  },
  purple: {
    id: 'purple',
    name: 'Imperial Velvet (Royal VIP)',
    shortName: 'Imperial Velvet',
    verticals: ['dining', 'hotel', 'counter', 'cinema'],
    badgeBg: '#3B0764',
    badgeText: '#F3E8FF',
    badgeBorder: '#C084FC',
    cardBg: '#0F172A',
    cardBorder: '#7E22CE',
    innerBorder: '#A855F7',
    titleColor: '#FFFFFF',
    dividerColor: '#C084FC',
    subtitleColor: '#D8B4FE',
    accentColor: '#C084FC',
    qrBoxBorder: '#A855F7',
    qrBoxBg: '#FFFFFF',
    pillBg: '#3B0764',
    pillText: '#F3E8FF',
    pillBorder: '#C084FC',
    instructionEn: '#E9D5FF',
    instructionHi: '#D8B4FE',
    stepBg: '#2E1065',
    stepBorder: '#581C87',
    stepText: '#F3E8FF',
    ribbonBg: '#3B0764',
    ribbonAccent: '#C084FC',
    ribbonText: '#F3E8FF',
    isDark: true
  }
};

export const STANDEE_FRAMES = {
  acrylic: {
    id: 'acrylic',
    name: 'Modern Acrylic',
    verticals: ['dining', 'hotel', 'counter', 'cinema'],
    recommendedFor: ['dining', 'counter'],
    borderWidth: '3.5px',
    borderRadius: '24px',
    hasInnerFrame: true,
    hasGlare: true
  },
  wood: {
    id: 'wood',
    name: 'Wood Stand',
    verticals: ['dining', 'hotel', 'counter', 'cinema'],
    borderWidth: '5px',
    borderRadius: '20px',
    hasInnerFrame: true,
    hasGlare: false
  },
  minimal: {
    id: 'minimal',
    name: 'Minimal Border',
    verticals: ['dining', 'hotel', 'counter', 'cinema'],
    borderWidth: '1.5px',
    borderRadius: '16px',
    hasInnerFrame: false,
    hasGlare: false
  },
  tent_card: {
    id: 'tent_card',
    name: 'Hotel Tent Card',
    verticals: ['hotel', 'dining', 'counter'],
    recommendedFor: ['hotel'],
    borderWidth: '3px',
    borderRadius: '18px',
    hasInnerFrame: true,
    hasGlare: false
  },
  sticker: {
    id: 'sticker',
    name: 'Cinema Armrest Sticker',
    verticals: ['cinema'],
    recommendedFor: ['cinema'],
    borderWidth: '2.5px',
    borderRadius: '14px',
    hasInnerFrame: false,
    hasGlare: false
  }
};

let _standeeSvgUid = 0;
function nextStandeeSvgId(prefix = 'tq') {
  _standeeSvgUid = (_standeeSvgUid + 1) % 1000000;
  return `${prefix}_${_standeeSvgUid}`;
}

export function resolveMetallicStops(accentHex = '#D4AF37', themeAccentHex = '#0D522D') {
  const hex = String(accentHex || '').toUpperCase();
  const isGoldLike = hex === '#D4AF37' || hex === '#F4CE14' || hex === '#F59E0B';
  if (isGoldLike) {
    return {
      light: '#FFF3C4',
      bright: '#F5D77A',
      mid: '#D4AF37',
      deep: '#9A6B16',
      rimCenter: '#FFFBEB',
      isGold: true
    };
  }
  return {
    light: '#FFFFFF',
    bright: accentHex,
    mid: accentHex,
    deep: themeAccentHex || accentHex,
    rimCenter: '#FFFFFF',
    isGold: false
  };
}

/**
 * Shared vector artwork geometry synced across Live Preview, A4 Print HTML, and 300 DPI Canvas.
 */
export const STANDEE_SVG_ART = {
  cornerLeaf: {
    viewBox: '0 0 72 72',
    stems: [
      'M1,21 C11,19 23,14 38,9',
      'M10,19 C15,19 20,21 24,23',
      'M2,21 C10,25 17,32 22,41'
    ],
    leaves: [
      { full: 'M12,18 C15,10 24,6 35,7 C30,15 21,19 12,18 Z', hi: 'M12,18 C16,11.5 24,7.5 35,7 C28,13 20,16 12,18 Z', vein: 'M13.5,17 Q23,12 33,8' },
      { full: 'M32,12 C39,6 49,6 58,12 C49,17 39,17 32,12 Z', hi: 'M32,12 C39,7.5 48,7.5 58,12 C49,13.5 40,13.5 32,12 Z', vein: 'M33.5,12 Q45,11 56,12' },
      { full: 'M21,22 C33,19 46,23 54,32 C43,35 30,31 21,22 Z', hi: 'M21,22 C33,20.5 45,24 54,32 C43,28.5 31,25 21,22 Z', vein: 'M23,23 Q38,26 51.5,31' },
      { full: 'M9,23 C14,31 13,42 7,52 C2,42 3,31 9,23 Z', hi: 'M9,23 C12,31 11.5,42 7,52 C4.5,42 5,31 9,23 Z', vein: 'M9,25 Q8.5,37 7.2,49.5' },
      { full: 'M19,35 C29,40 34,49 32,60 C23,53 18,44 19,35 Z', hi: 'M19,35 C27,41 31,49 32,60 C25,50 21,42 19,35 Z', vein: 'M20,37 Q26.5,47 30.8,57.5' }
    ],
    pods: [
      { cx: 38, cy: 19, rx: 5, ry: 1.5, rot: 2 },
      { cx: 16, cy: 42, rx: 1.5, ry: 4.4, rot: -4 }
    ]
  },
  lotus: {
    viewBox: '0 0 64 34',
    lowerLeft: 'M30.4,29.4 C20.4,29.8 11.2,26.0 7.4,17.2 C16.0,17.2 24.0,21.0 30.4,29.4 Z',
    lowerRight: 'M33.6,29.4 C43.6,29.8 52.8,26.0 56.6,17.2 C48.0,17.2 40.0,21.0 33.6,29.4 Z',
    upperLeft: 'M28.8,26.4 C20.0,23.2 15.2,16.5 16.6,6.8 C24.0,9.5 27.6,16.5 28.8,26.4 Z',
    upperRight: 'M35.2,26.4 C44.0,23.2 48.8,16.5 47.4,6.8 C40.0,9.5 36.4,16.5 35.2,26.4 Z',
    centerPetal: 'M32,2.4 C38.8,10.2 38.4,21.2 32,28.8 C25.6,21.2 25.2,10.2 32,2.4 Z',
    innerFlame: 'M32,12.8 C34.4,16.6 34.2,22.0 32,25.8 C29.8,22.0 29.6,16.6 32,12.8 Z'
  },
  tqMark: TQ_BRAND_MARK,
  bottomWave: {
    viewBox: '0 0 360 56',
    goldWingPath: 'M0,3 C46,32 108,35 180,22 C252,35 314,32 360,3 L360,56 L0,56 Z',
    leftHighlight: 'M0,3 C24,25 58,36 106,30 C62,40 24,38 0,24 Z',
    leftFold: 'M0,23 C36,37 74,39 118,28 L118,48 L0,48 Z',
    rightHighlight: 'M360,3 C336,25 302,36 254,30 C298,40 336,38 360,24 Z',
    rightFold: 'M360,23 C324,37 286,39 242,28 L242,48 L360,48 Z',
    archBody: 'M0,39 C58,35 114,12 180,12 C246,12 302,35 360,39 L360,56 L0,56 Z',
    archTrim: 'M0,39 C58,35 114,12 180,12 C246,12 302,35 360,39'
  },
  cinemaFilmstrip: {
    viewBox: '0 0 96 100',
    outerBand: 'M86,-6 C58,20 44,50 64,72 C75,84 90,76 98,52',
    sprocketTrack: 'M86,-6 C58,20 44,50 64,72 C75,84 90,76 98,52',
    innerFrames: 'M86,-6 C58,20 44,50 64,72 C75,84 90,76 98,52'
  },
  cinemaHero: {
    viewBox: '0 0 130 68',
    kernels: [
      { cx: 43, cy: 25, r: 5.2, fill: '#F59E0B' },
      { cx: 51, cy: 18, r: 5.8, fill: '#FDE047' },
      { cx: 59, cy: 15, r: 6.2, fill: '#FBBF24' },
      { cx: 68, cy: 19, r: 5.5, fill: '#F59E0B' },
      { cx: 73, cy: 25, r: 4.8, fill: '#D97706' },
      { cx: 39, cy: 26, r: 4.4, fill: '#FEF3C7' },
      { cx: 46, cy: 22, r: 5.2, fill: '#FFFBEB' },
      { cx: 54, cy: 20, r: 5.8, fill: '#FEF9C3' },
      { cx: 63, cy: 21, r: 5.6, fill: '#FFFBEB' },
      { cx: 70, cy: 24, r: 4.6, fill: '#FEF3C7' },
      { cx: 49, cy: 27, r: 4.8, fill: '#FDE68A' },
      { cx: 58, cy: 26, r: 5.2, fill: '#FDE047' },
      { cx: 65, cy: 27, r: 4.6, fill: '#FBBF24' }
    ]
  },
  cinemaChair: {
    viewBox: '0 0 24 24',
    backrest: 'M6.2,3.8 C6.2,2.4 7.4,1.6 9.2,1.6 H14.8 C16.6,1.6 17.8,2.4 17.8,3.8 V12.4 H6.2 Z',
    armsAndBase: 'M2.6,10.6 C2.6,8.8 3.7,7.9 4.9,7.9 C6.1,7.9 6.8,8.8 6.8,10.4 V13.8 H17.2 V10.4 C17.2,8.8 17.9,7.9 19.1,7.9 C20.3,7.9 21.4,8.8 21.4,10.6 V17.4 C21.4,18.6 20.4,19.4 19.1,19.4 H4.9 C3.6,19.4 2.6,18.6 2.6,17.4 Z',
    feet: 'M5.2,19.2 H8.0 V21.8 H5.2 Z M16.0,19.2 H18.8 V21.8 H16.0 Z'
  }
};

export const CINEMA_TEMPLATE_IMAGE_PATH = '/images/cinema-standee-template.jpg';
export const CINEMA_TEMPLATE_SLOTS = {
  header: { topPct: 4.0, heightPct: 11.6, leftPct: 11.0, widthPct: 76.0 },
  qr: { centerXPct: 31.77, centerYPct: 59.23, widthPct: 34.8 },
  seat: { leftPct: 33.8, topPct: 80.3, widthPct: 47.0, heightPct: 7.2 }
};

export function resolveCinemaTemplateAssetUrl() {
  if (typeof window !== 'undefined' && /^https?:/i.test(window.location?.origin || '')) {
    return `${window.location.origin}${CINEMA_TEMPLATE_IMAGE_PATH}`;
  }
  return CINEMA_TEMPLATE_IMAGE_PATH;
}

export function resolveQrCenterLogo({
  restaurant = {},
  isCinema = false,
  showWatermark = true,
  qrLogoMode = 'auto'
} = {}) {
  const safeResto = (restaurant && typeof restaurant === 'object') ? restaurant : {};
  const customLogoUrl = hasCustomRestaurantLogo(safeResto.logo) ? resolveImageUrl(safeResto.logo) : '';
  const validModes = ['auto', 'business', 'touchqr', 'none'];
  const normalizedMode = validModes.includes(String(qrLogoMode || '').toLowerCase())
    ? String(qrLogoMode).toLowerCase()
    : 'auto';

  if (normalizedMode === 'none') {
    return { mode: normalizedMode, kind: 'none', src: '', hasCustomLogo: Boolean(customLogoUrl) };
  }
  if (normalizedMode === 'touchqr') {
    return {
      mode: normalizedMode,
      kind: showWatermark ? 'tq' : 'none',
      src: '',
      hasCustomLogo: Boolean(customLogoUrl)
    };
  }
  if (normalizedMode === 'business') {
    return {
      mode: normalizedMode,
      kind: customLogoUrl ? 'business' : 'none',
      src: customLogoUrl,
      hasCustomLogo: Boolean(customLogoUrl)
    };
  }

  // Default ('auto'): prefer uploaded business logo when present; else TouchQR mark on Cinema when watermark enabled
  if (customLogoUrl) {
    return { mode: 'auto', kind: 'business', src: customLogoUrl, hasCustomLogo: true };
  }
  if (showWatermark && isCinema) {
    return { mode: 'auto', kind: 'tq', src: '', hasCustomLogo: false };
  }
  return { mode: 'auto', kind: 'none', src: '', hasCustomLogo: false };
}

/**
 * Resolves unified vertical spec, copy, step pills, and colors across Live Preview, A4 Print, and 300 DPI PNG.
 */
export function resolveStandeeSpec({
  space = {},
  restaurant = {},
  themeId = 'emerald',
  frameStyle = 'acrylic',
  showReassurance = true,
  qrLogoMode = 'auto'
} = {}) {
  const safeSpace = (space && typeof space === 'object') ? space : {};
  const safeRestaurant = (restaurant && typeof restaurant === 'object') ? restaurant : {};
  const theme = STANDEE_THEMES[themeId] || STANDEE_THEMES.emerald;
  const frame = STANDEE_FRAMES[frameStyle] || STANDEE_FRAMES.acrylic;

  const sType = String(safeSpace.spaceType || '').trim().toLowerCase();
  const isCinema = sType === 'cinema_seat' || sType === 'cinema';
  const isHotel = !isCinema && sType === 'room';
  const isCounter = !isCinema && !isHotel && sType === 'counter';
  const variant = isCinema ? 'cinema' : (isHotel ? 'hotel' : (isCounter ? 'counter' : 'dining'));

  const currentName = safeRestaurant.name || 'Digital Menu';
  const defaultTagline = isCinema
    ? 'Snacks & Beverages at Your Seat!'
    : isHotel
      ? 'IN-ROOM HOSPITALITY & DINING'
      : isCounter
        ? 'TAKEAWAY & EXPRESS BILLING'
        : '100% QUALITY FOOD & SERVICE';
  const currentTagline = String(safeRestaurant.tagline || '').trim() || defaultTagline;
  const rawBadge = safeSpace.badge || safeSpace.label || (isCounter ? 'BILLING COUNTER' : (isHotel ? 'ROOM 101' : (isCinema ? 'SEAT : A-1' : 'TABLE')));
  const cinemaCompactMatch = isCinema ? String(rawBadge).match(/^SCREEN\s+(\d+)\s*[•·-]\s*ROW\s+([A-Z0-9]+)\s*[•·-]\s*SEAT\s+([A-Z0-9]+)$/i) : null;
  const badgeLabel = cinemaCompactMatch
    ? `S${cinemaCompactMatch[1]} • SEAT : ${cinemaCompactMatch[2].toUpperCase()}-${cinemaCompactMatch[3].toUpperCase()}`
    : rawBadge;

  const scanPillText = isCinema
    ? 'DELIVER TO SEAT'
    : isHotel
      ? 'IN-ROOM DINING'
      : isCounter
        ? 'TAKEAWAY / COUNTER'
        : 'SCAN TO ORDER & VIEW MENU';

  const instructionEn = isCinema
    ? 'SCAN & ORDER SNACKS TO YOUR SEAT'
    : isHotel
      ? 'SCAN TO ORDER'
      : isCounter
        ? 'POINT CAMERA AT QR TO ORDER'
        : 'POINT CAMERA AT QR TO ORDER';

  const subtitleEn = isHotel
    ? 'Meals, water & room service at your door'
    : isCounter
      ? 'Order fresh items directly from the counter'
      : '';

  const instructionHi = isCinema
    ? 'बिना लाइन लगे, सीधे अपनी सीट पर मंगाएं'
    : isHotel
      ? ''
      : isCounter
        ? 'स्कैन करें और पार्सल / काउंटर आर्डर करें'
        : 'QR स्कैन करें और अपना पसंदीदा खाना ऑर्डर करें';

  const steps = isCinema
    ? [
      { num: 1, icon: 'popcorn', label: 'View Menu' },
      { num: 2, icon: 'cart', label: 'Order Snacks & Beverages' },
      { num: 3, icon: 'cloche', label: 'Get Service at Your Seat' }
    ]
    : isHotel
      ? [
        { num: 1, icon: 'camera', label: 'Open Camera' },
        { num: 2, icon: 'qr', label: 'Scan QR' },
        { num: 3, icon: 'cloche', label: 'Room Delivery' }
      ]
      : isCounter
        ? [
          { num: 1, icon: 'camera', label: 'Open Camera' },
          { num: 2, icon: 'qr', label: 'Scan QR' },
          { num: 3, icon: 'bag', label: 'Pick Up' }
        ]
        : [
          { num: 1, icon: 'camera', label: 'Open Camera' },
          { num: 2, icon: 'qr', label: 'Scan QR' },
          { num: 3, icon: 'utensils', label: 'Order Food' }
        ];

  const addressText = String(safeRestaurant.address || '').trim();
  const phoneText = safeRestaurant.phone ? `Phone: ${safeRestaurant.phone}` : '';
  const showWatermark = !safeRestaurant.watermark_removal_enabled;
  const qrCenterLogo = resolveQrCenterLogo({
    restaurant: safeRestaurant,
    isCinema,
    showWatermark,
    qrLogoMode
  });

  return {
    theme,
    frame,
    variant,
    isCinema,
    isHotel,
    isCounter,
    currentName,
    currentTagline,
    badgeLabel,
    scanPillText,
    instructionEn,
    subtitleEn,
    instructionHi,
    steps,
    showReassurance: Boolean(showReassurance),
    addressText,
    phoneText,
    showWatermark,
    qrCenterLogo
  };
}

function getInlineSvgStepIcon(iconType, strokeColor, accentColor) {
  if (iconType === 'camera') {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="${strokeColor}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M22 18.5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3.5L9.2 4.5h5.6L16.5 7H20a2 2 0 0 1 2 2z"/><circle cx="12" cy="13.5" r="3.6" stroke="${strokeColor}"/><circle cx="6.2" cy="10.2" r="0.9" fill="${accentColor}" stroke="none"/><circle cx="17.8" cy="10.2" r="0.9" fill="${accentColor}" stroke="none"/></svg>`;
  }
  if (iconType === 'qr') {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="${strokeColor}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8V5.2A1.7 1.7 0 0 1 5.2 3.5H8"/><path d="M16 3.5h2.8a1.7 1.7 0 0 1 1.7 1.7V8"/><path d="M20.5 16v2.8a1.7 1.7 0 0 1-1.7 1.7H16"/><path d="M8 20.5H5.2a1.7 1.7 0 0 1-1.7-1.7V16"/><rect x="7.8" y="7.8" width="8.4" height="8.4" rx="1.8" fill="${accentColor}" fill-opacity="0.26" stroke="${accentColor}" stroke-width="1.3"/></svg>`;
  }
  if (iconType === 'cloche') {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="${strokeColor}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 19h17"/><path d="M4.2 19a6.8 6.8 0 0 1 13.6 0"/><circle cx="11" cy="10.4" r="1.1"/><path d="M6.6 16.5a4.6 4.6 0 0 1 2.4-2.8" stroke="${accentColor}" stroke-width="1.5"/><path d="M16.2 8.2c0-1 .7-1.5.7-2.4" stroke-width="1.4"/><path d="M18.6 8.8c0-1 .7-1.5.7-2.4" stroke-width="1.4"/><path d="M20.8 9.2c0-.9.6-1.4.6-2.2" stroke-width="1.3"/></svg>`;
  }
  if (iconType === 'popcorn') {
    return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none"><polygon points="6,10 18,10 16,21 8,21" fill="#DC2626" stroke="#FFFFFF" stroke-width="1.4"/><line x1="10" y1="10" x2="10.5" y2="21" stroke="#FFFFFF" stroke-width="1.4"/><line x1="14" y1="10" x2="13.5" y2="21" stroke="#FFFFFF" stroke-width="1.4"/><circle cx="9.5" cy="8.5" r="2.2" fill="#FDE68A"/><circle cx="12.5" cy="7.5" r="2.4" fill="#FBBF24"/><circle cx="15" cy="8.5" r="2" fill="#FDE68A"/></svg>`;
  }
  if (iconType === 'cart') {
    return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="${accentColor}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="19.5" r="1.5" fill="${accentColor}"/><circle cx="17.5" cy="19.5" r="1.5" fill="${accentColor}"/><path d="M2 4h3l2.2 10.5h11l2-6.5H6.5"/></svg>`;
  }
  if (iconType === 'cinema_cloche') {
    return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="${accentColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17h17"/><path d="M6 17a6.5 6.5 0 0 1 13 0"/><path d="M12.5 10.5V8m-2 0h4"/><line x1="2" y1="12" x2="4.5" y2="12"/><line x1="1.5" y1="14.5" x2="4" y2="14.5"/></svg>`;
  }
  if (iconType === 'bag') {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="${strokeColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l1 14H5L6 7z"/><path d="M9 7V5a3 3 0 0 1 6 0v2" stroke="${accentColor}"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="${strokeColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" stroke="${accentColor}"/></svg>`;
}

export function buildTqMarkSvgHtml({ width = 24, height = 16, withPill = true, uid = '' } = {}) {
  const m = STANDEE_SVG_ART.tqMark;
  const id = uid || nextStandeeSvgId('tq');
  const vb = withPill ? m.pillViewBox : m.viewBox;
  const inner = `
    <defs>
      <linearGradient id="${id}_tGreen" x1="8%" y1="22%" x2="76%" y2="58%">
        <stop offset="0%" stop-color="#00440F"/>
        <stop offset="35%" stop-color="#009022"/>
        <stop offset="72%" stop-color="#006616"/>
        <stop offset="100%" stop-color="#002607"/>
      </linearGradient>
      <linearGradient id="${id}_tFold" x1="50%" y1="0%" x2="50%" y2="100%">
        <stop offset="0%" stop-color="#001D05" stop-opacity="0.92"/>
        <stop offset="100%" stop-color="#005212" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="${id}_qGreen" x1="20%" y1="10%" x2="80%" y2="92%">
        <stop offset="0%" stop-color="#003B0C"/>
        <stop offset="42%" stop-color="#00821C"/>
        <stop offset="80%" stop-color="#005812"/>
        <stop offset="100%" stop-color="#003008"/>
      </linearGradient>
      <linearGradient id="${id}_qGoldBack" x1="20%" y1="0%" x2="85%" y2="100%">
        <stop offset="0%" stop-color="#FFCA0A"/>
        <stop offset="48%" stop-color="#F59E0B"/>
        <stop offset="100%" stop-color="#B45309"/>
      </linearGradient>
      <linearGradient id="${id}_qGoldInner" x1="10%" y1="35%" x2="92%" y2="65%">
        <stop offset="0%" stop-color="#FFF056"/>
        <stop offset="48%" stop-color="#FFBB00"/>
        <stop offset="100%" stop-color="#C86A00"/>
      </linearGradient>
      <linearGradient id="${id}_qGoldFront" x1="0%" y1="20%" x2="95%" y2="80%">
        <stop offset="0%" stop-color="#E59800"/>
        <stop offset="28%" stop-color="#FFE638"/>
        <stop offset="64%" stop-color="#FFC400"/>
        <stop offset="100%" stop-color="#E28400"/>
      </linearGradient>
      <linearGradient id="${id}_qTail" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#FFF05A"/>
        <stop offset="40%" stop-color="#FFCA08"/>
        <stop offset="100%" stop-color="#C86A00"/>
      </linearGradient>
    </defs>
    ${withPill ? `<rect x="1.5" y="1.5" width="113" height="77" rx="18" fill="#FFFFFF" stroke="rgba(15,23,42,0.14)" stroke-width="2.5"/>` : ''}
    <g${withPill ? ' transform="translate(8,7)"' : ''}>
      <path d="${m.qGreen}" fill="url(#${id}_qGreen)"/>
      <path d="${m.qGoldBack}" fill="url(#${id}_qGoldBack)"/>
      <path d="${m.qGoldInner}" fill="url(#${id}_qGoldInner)"/>
      <path d="${m.qGoldFront}" fill="url(#${id}_qGoldFront)"/>
      <path d="${m.qTailShadow}" fill="#002206" fill-opacity="0.22"/>
      <path d="${m.qTail}" fill="url(#${id}_qTail)"/>
      <path d="${m.tMain}" fill="url(#${id}_tGreen)"/>
      <path d="${m.tShadow}" fill="url(#${id}_tFold)"/>
    </g>
  `;
  return `<svg viewBox="${vb}" width="${width}" height="${height}" aria-hidden="true" style="display:block;flex-shrink:0;">${inner}</svg>`;
}

function buildQrCenterBadgeHtml(spec, accent = '#F59E0B', svgWidth = 20, svgHeight = 14) {
  const logoSpec = spec?.qrCenterLogo || { kind: 'none', src: '' };
  if (logoSpec.kind === 'business' && logoSpec.src) {
    return `
      <span class="qr-center-logo-badge" style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:22%;height:22%;background:#FFFFFF;padding:3px;border-radius:7px;border:1px solid rgba(15,23,42,0.12);box-shadow:0 2px 6px rgba(0,0,0,0.22);box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;overflow:hidden;">
        <img class="qr-center-logo-img" src="${escapeHtml(logoSpec.src)}" alt="${escapeHtml(spec?.currentName || 'Brand')} Logo" style="width:100%;height:100%;object-fit:cover;border-radius:5px;display:block;" />
      </span>
    `;
  }
  if (logoSpec.kind === 'tq') {
    return `
      <span class="qr-center-tq-badge" style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);background:#FFFFFF;padding:3px 5px;border-radius:7px;border:1.5px solid rgba(15,23,42,0.14);box-shadow:0 2px 6px rgba(0,0,0,0.22);display:inline-flex;align-items:center;justify-content:center;">
        ${buildTqMarkSvgHtml({ width: Math.max(20, svgWidth + 4), height: Math.max(13, svgHeight + 3), withPill: false })}
      </span>
    `;
  }
  return '';
}

function buildCinemaCardHtml(spec, qrDataUrl) {
  const {
    theme,
    frame,
    currentName,
    currentTagline,
    badgeLabel,
    scanPillText,
    instructionHi,
    steps,
    showWatermark
  } = spec;
  const accent = theme.isDark ? theme.cardBorder : '#F59E0B';
  const darkSurface = theme.isDark ? theme.cardBg : '#070D1D';
  const titleInk = theme.isDark ? theme.titleColor : '#FFFFFF';
  const stepIcons = ['popcorn', 'cart', 'cinema_cloche'];
  const cinUid = nextStandeeSvgId('cin');

  if (theme.id === 'cinema_amber') {
    const hdr = CINEMA_TEMPLATE_SLOTS.header;
    const qrSlot = CINEMA_TEMPLATE_SLOTS.qr;
    const seatSlot = CINEMA_TEMPLATE_SLOTS.seat;
    return `
      <div class="standee-card standee-cinema theme-dark" style="
        position: relative;
        width: 315px;
        height: 420px;
        background: #070D1D;
        border: none;
        border-radius: 12.5% / 9.38%;
        padding: 0;
        overflow: hidden;
      ">
        <img src="${escapeHtml(resolveCinemaTemplateAssetUrl())}" alt="${escapeHtml(currentName)} — SCAN &amp; ORDER: View Menu, Order Snacks &amp; Beverages, Get Service at Your Seat" style="display:block;width:100%;height:100%;object-fit:fill;transform:scale(1.012);" />

        <div style="position:absolute;top:${hdr.topPct}%;left:${hdr.leftPct}%;width:${hdr.widthPct}%;height:${hdr.heightPct}%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;z-index:2;">
          <h2 class="logo-title" style="font-family:'Plus Jakarta Sans',sans-serif;color:#FFFFFF;font-size:1.50rem;font-weight:900;letter-spacing:-0.4px;margin:0;line-height:1.08;word-break:break-word;">${escapeHtml(currentName)}</h2>
        </div>

        <div class="cinema-center-split" style="position:absolute;left:${qrSlot.centerXPct}%;top:${qrSlot.centerYPct}%;width:${qrSlot.widthPct}%;aspect-ratio:1 / 1;transform:translate(-50%,-50%);margin:0;padding:0;background:transparent;border:none;z-index:2;display:flex;align-items:center;justify-content:center;">
          <img src="${escapeHtml(qrDataUrl)}" alt="${escapeHtml(badgeLabel)} QR Code" style="width:100%;height:100%;display:block;" />
          ${buildQrCenterBadgeHtml(spec, accent, 14, 10)}
        </div>

        <div class="cinema-seat-ticket" style="position:absolute;left:${seatSlot.leftPct}%;top:${seatSlot.topPct}%;width:${seatSlot.widthPct}%;height:${seatSlot.heightPct}%;padding:0 6px;margin:0;background:transparent;border:none;box-shadow:none;display:flex;align-items:center;justify-content:center;z-index:2;">
          <span style="color:#090D16;font-size:0.90rem;font-weight:900;letter-spacing:0.1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:96%;">${escapeHtml(badgeLabel)}</span>
        </div>

        ${showWatermark ? `
          <div style="position:absolute;bottom:3.4%;left:50%;transform:translateX(-50%);background:rgba(7,13,29,0.80);border:1px solid rgba(245,158,11,0.42);padding:2px 10px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;gap:4px;font-size:0.50rem;color:#E2E8F0;letter-spacing:0.2px;z-index:2;white-space:nowrap;">
            <span style="font-style:italic;font-weight:500;">Powered by</span>
            ${buildTqMarkSvgHtml({ width: 19, height: 13, withPill: true })}
            <span style="font-weight:900;letter-spacing:-0.1px;"><span style="color:#22C55E;">Touch</span><span style="color:#FFCA0A;">QR</span></span>
          </div>
        ` : ''}
      </div>
    `;
  }

  return `
    <div class="standee-card standee-cinema theme-dark" style="
      background: linear-gradient(180deg, ${darkSurface} 0%, #091326 70%, #2D080E 100%);
      border: 3.5px solid #FFFFFF;
      border-radius: 22px;
      color: ${titleInk};
      padding: 15px 15px 0 15px;
      overflow: hidden;
    ">
      <div class="cinema-filmstrip" aria-hidden="true" style="top:0;right:0;">
        <svg viewBox="${STANDEE_SVG_ART.cinemaFilmstrip.viewBox}" width="84" height="88" fill="none">
          <path d="${STANDEE_SVG_ART.cinemaFilmstrip.outerBand}" stroke="${accent}" stroke-width="19" stroke-opacity="0.92"/>
          <path d="${STANDEE_SVG_ART.cinemaFilmstrip.sprocketTrack}" stroke="#070D1D" stroke-width="15" stroke-dasharray="2.5 4.5" stroke-opacity="0.88"/>
          <path d="${STANDEE_SVG_ART.cinemaFilmstrip.innerFrames}" stroke="${accent}" stroke-width="9.5"/>
          <path d="${STANDEE_SVG_ART.cinemaFilmstrip.innerFrames}" stroke="#070D1D" stroke-width="6.5" stroke-dasharray="8 4" stroke-opacity="0.72"/>
        </svg>
      </div>

      <div style="position: relative; z-index: 2;">
        <h2 class="logo-title" style="font-family: 'Plus Jakarta Sans', sans-serif; color: ${titleInk}; font-size: 1.32rem; font-weight: 900; letter-spacing: -0.4px; margin: 0 0 8px 0;">${escapeHtml(currentName)}</h2>

        <!-- Centered Hero Popcorn Bucket + Tucked Red Beverage Cup Illustration -->
        <div style="display:flex;justify-content:center;align-items:center;margin-bottom:4px;">
          <svg viewBox="${STANDEE_SVG_ART.cinemaHero.viewBox}" width="114" height="58" aria-hidden="true">
            <defs>
              <linearGradient id="${cinUid}_cup" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="#EF4444"/>
                <stop offset="55%" stop-color="#B91C1C"/>
                <stop offset="100%" stop-color="#7F1D1D"/>
              </linearGradient>
              <linearGradient id="${cinUid}_tubShade" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#000000" stop-opacity="0"/>
                <stop offset="100%" stop-color="#090D16" stop-opacity="0.34"/>
              </linearGradient>
            </defs>
            <line x1="14" y1="30" x2="28" y2="25" stroke="${accent}" stroke-width="2.6" stroke-linecap="round"/>
            <line x1="16" y1="41" x2="29" y2="38" stroke="${accent}" stroke-width="2.6" stroke-linecap="round"/>
            <line x1="116" y1="30" x2="102" y2="25" stroke="${accent}" stroke-width="2.6" stroke-linecap="round"/>
            <line x1="114" y1="41" x2="101" y2="38" stroke="${accent}" stroke-width="2.6" stroke-linecap="round"/>
            <!-- Soda Cup tucked cleanly behind right side of popcorn bucket -->
            <path d="M87,25 L92,9 L104,10" fill="none" stroke="#FFFFFF" stroke-width="3.0" stroke-linecap="round" stroke-linejoin="round"/>
            <polygon points="71,29 96,29 91,63 75,63" fill="url(#${cinUid}_cup)"/>
            <ellipse cx="83.5" cy="27.8" rx="14" ry="3.4" fill="#FFFFFF"/>
            <rect x="69.5" y="25.5" width="28" height="3.2" rx="1.6" fill="#F8FAFC"/>
            <!-- Overflowing Buttered Popcorn Mound -->
            ${STANDEE_SVG_ART.cinemaHero.kernels.map(k => `<circle cx="${k.cx}" cy="${k.cy}" r="${k.r}" fill="${k.fill}"/>`).join('')}
            <!-- 7-Stripe Cylindrical Red & White Popcorn Bucket -->
            <polygon points="35,29 77,29 70,64 42,64" fill="#FFFFFF"/>
            <polygon points="35,29 41,29 45.5,64 42,64" fill="#DC2626"/>
            <polygon points="46.5,29 53,29 53.5,64 49,64" fill="#DC2626"/>
            <polygon points="58.5,29 65,29 62.5,64 58,64" fill="#DC2626"/>
            <polygon points="70.5,29 77,29 70,64 66.5,64" fill="#B91C1C"/>
            <polygon points="35,29 77,29 70,64 42,64" fill="url(#${cinUid}_tubShade)"/>
            <path d="M34,27.8 Q56,31 78,27.8" fill="none" stroke="#FFFFFF" stroke-width="3.4" stroke-linecap="round"/>
          </svg>
        </div>

        <div style="font-size: 1.22rem; font-weight: 900; font-style: italic; letter-spacing: 0.4px; color: #FFFFFF; margin-bottom: 3px;">
          SCAN &amp; <span style="background:linear-gradient(135deg,#FB923C,${accent}); color:#090D16; padding:1px 11px; border-radius:9px; display:inline-block; font-style:italic;">ORDER</span>
        </div>
        <div class="subtitle" style="color: #F8FAFC; font-size: 0.68rem; font-style: italic; text-transform: none; letter-spacing: 0.1px; margin-bottom: 2px;">
          ${escapeHtml(currentTagline)}
        </div>
        <svg viewBox="0 0 180 8" width="160" height="7" style="display:block;margin:0 auto 12px auto;" aria-hidden="true">
          <path d="M32,6 Q108,0.8 174,5" fill="none" stroke="${accent}" stroke-width="2.8" stroke-linecap="round"/>
        </svg>

        <!-- Clean Open 2-Column Split (L-Bracketed QR Left + Vertical Rule + Illustrated Steps Right) -->
        <div class="cinema-center-split" style="background:transparent;border:none;padding:2px 0;margin-bottom:12px;">
          <div class="cinema-qr-col">
            <div class="cinema-l-brackets" style="position:relative;display:inline-block;padding:7px;">
              <span style="position:absolute;top:0;left:0;width:19px;height:19px;border-top:3.2px solid ${accent};border-left:3.2px solid ${accent};border-top-left-radius:9px;"></span>
              <span style="position:absolute;top:0;right:0;width:19px;height:19px;border-top:3.2px solid ${accent};border-right:3.2px solid ${accent};border-top-right-radius:9px;"></span>
              <span style="position:absolute;bottom:0;left:0;width:19px;height:19px;border-bottom:3.2px solid ${accent};border-left:3.2px solid ${accent};border-bottom-left-radius:9px;"></span>
              <span style="position:absolute;bottom:0;right:0;width:19px;height:19px;border-bottom:3.2px solid ${accent};border-right:3.2px solid ${accent};border-bottom-right-radius:9px;"></span>
              <div style="background:#FFFFFF;padding:6px;border-radius:10px;display:inline-block;position:relative;">
                <img src="${escapeHtml(qrDataUrl)}" alt="${escapeHtml(badgeLabel)} QR Code" style="width:124px;height:124px;display:block;" />
                ${buildQrCenterBadgeHtml(spec, accent, 16, 11)}
              </div>
            </div>
          </div>
          <div class="cinema-steps-col" style="border-left:1.5px solid rgba(255,255,255,0.68);padding-left:11px;gap:14px;">
            ${steps.map((st, idx) => `
              <div class="cinema-step-row">
                <span style="flex-shrink:0;display:inline-flex;align-items:center;">${getInlineSvgStepIcon(stepIcons[idx] || st.icon, '#FFFFFF', accent)}</span>
                <span style="font-size:0.68rem;font-weight:700;color:#F8FAFC;line-height:1.25;">${escapeHtml(st.label)}</span>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="cinema-seat-ticket" style="position:relative;background:linear-gradient(180deg,#FBBF24 0%,${accent} 58%,#D97706 100%); color:#090D16; border:2px solid rgba(255,255,255,0.48); box-shadow:0 4px 14px rgba(245,158,11,0.42);">
          <span style="position:absolute;left:-7px;top:50%;transform:translateY(-50%);width:12px;height:12px;border-radius:50%;background:#091122;"></span>
          <svg viewBox="${STANDEE_SVG_ART.cinemaChair.viewBox}" width="24" height="24" aria-hidden="true" style="flex-shrink:0;">
            <path d="${STANDEE_SVG_ART.cinemaChair.backrest}" fill="#090D16"/>
            <path d="${STANDEE_SVG_ART.cinemaChair.armsAndBase}" fill="#090D16"/>
            <path d="${STANDEE_SVG_ART.cinemaChair.feet}" fill="#090D16"/>
          </svg>
          <span style="background:rgba(255,255,255,0.96);color:#090D16;padding:3px 15px;border-radius:8px;font-weight:900;white-space:nowrap;">${escapeHtml(badgeLabel)}</span>
        </div>

        ${showWatermark ? `
          <div style="margin-top:6px;display:inline-flex;align-items:center;justify-content:center;gap:4px;font-size:0.54rem;color:#E2E8F0;letter-spacing:0.2px;">
            <span style="font-style:italic;font-weight:500;">Powered by</span>
            ${buildTqMarkSvgHtml({ width: 22, height: 15, withPill: true })}
            <span style="font-weight:900;letter-spacing:-0.1px;"><span style="color:#22C55E;">Touch</span><span style="color:#FFCA0A;">QR</span></span>
          </div>
        ` : ''}
      </div>

      <!-- Layered 3D Velvet Red Cinema Seats Row Silhouette at Bottom -->
      <svg viewBox="0 0 320 46" preserveAspectRatio="none" style="display:block;width:calc(100% + 30px);height:40px;margin:2px -15px 0 -15px;" aria-hidden="true">
        <defs>
          <linearGradient id="${cinUid}_seatBack" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#991B1B"/>
            <stop offset="100%" stop-color="#2A0508"/>
          </linearGradient>
          <linearGradient id="${cinUid}_seatA" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#EF4444"/>
            <stop offset="35%" stop-color="#B91C1C"/>
            <stop offset="100%" stop-color="#3B070B"/>
          </linearGradient>
          <linearGradient id="${cinUid}_seatB" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#DC2626"/>
            <stop offset="40%" stop-color="#7F1D1D"/>
            <stop offset="100%" stop-color="#250406"/>
          </linearGradient>
        </defs>
        <path d="M18,46 L18,22 C18,15 36,15 44,15 C52,15 68,15 68,22 L68,46 Z" fill="url(#${cinUid}_seatBack)"/>
        <path d="M84,46 L84,21 C84,14 102,14 112,14 C122,14 138,14 138,21 L138,46 Z" fill="url(#${cinUid}_seatBack)"/>
        <path d="M156,46 L156,22 C156,15 174,15 184,15 C194,15 212,15 212,22 L212,46 Z" fill="url(#${cinUid}_seatBack)"/>
        <path d="M226,46 L226,20 C226,13 246,13 256,13 C266,13 282,13 282,20 L282,46 Z" fill="url(#${cinUid}_seatBack)"/>
        <path d="M-6,46 L-6,20 C-6,13 10,12 20,13 C30,14 38,20 38,27 L38,46 Z" fill="url(#${cinUid}_seatA)"/>
        <path d="M40,46 L40,26 C40,19 52,18 64,18 C76,18 86,20 86,27 L86,46 Z" fill="url(#${cinUid}_seatB)"/>
        <path d="M90,46 L90,24 C90,17 108,16 122,16 C136,16 148,18 148,25 L148,46 Z" fill="url(#${cinUid}_seatA)"/>
        <path d="M152,46 L152,25 C152,18 170,17 184,17 C198,17 210,19 210,26 L210,46 Z" fill="url(#${cinUid}_seatB)"/>
        <path d="M214,46 L214,22 C214,15 232,14 246,14 C260,14 270,17 270,24 L270,46 Z" fill="url(#${cinUid}_seatA)"/>
        <path d="M272,46 L272,18 C272,9 294,4 316,5 L328,7 L328,46 Z" fill="url(#${cinUid}_seatA)"/>
      </svg>
    </div>
  `;
}

/**
 * Builds HTML string for a single vertical-aware standee card markup.
 */
export function buildStandeeCardHtml({
  space = {},
  restaurant = {},
  themeId = 'emerald',
  frameStyle = 'acrylic',
  qrDataUrl = '',
  showReassurance = true,
  qrLogoMode = 'auto'
} = {}) {
  const spec = resolveStandeeSpec({ space, restaurant, themeId, frameStyle, showReassurance, qrLogoMode });
  if (spec.isCinema) {
    return buildCinemaCardHtml(spec, qrDataUrl);
  }

  const {
    theme,
    frame,
    isHotel,
    currentName,
    currentTagline,
    badgeLabel,
    scanPillText,
    instructionEn,
    subtitleEn,
    instructionHi,
    steps,
    addressText,
    phoneText,
    showWatermark
  } = spec;

  const goldAccent = theme.cardBorder || '#D4AF37';
  const met = resolveMetallicStops(goldAccent, theme.accentColor);
  const ribMet = resolveMetallicStops(theme.ribbonAccent, theme.accentColor);
  const svgUid = nextStandeeSvgId('card');
  const innerFrameHtml = frame.hasInnerFrame
    ? `<div class="inner-frame" style="border-color: ${theme.innerBorder}; border-radius: ${isHotel ? '12px' : '18px'};"></div>`
    : '';
  const glareHtml = frame.hasGlare
    ? `<div class="acrylic-glare"></div>`
    : '';

  const buildCornerLeafSvg = (sideClass, mirror) => {
    const gradId = `${svgUid}_leaf_${sideClass}`;
    const leafOpacity = isHotel ? '0.24' : '0.96';
    const art = STANDEE_SVG_ART.cornerLeaf;
    return `
      <svg viewBox="${art.viewBox}" width="58" height="58" class="leaf-corner ${sideClass}" style="opacity:${leafOpacity};${mirror ? 'transform:scaleX(-1);' : ''}" aria-hidden="true">
        <defs>
          <linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="${met.light}"/>
            <stop offset="48%" stop-color="${met.bright}"/>
            <stop offset="100%" stop-color="${met.mid}"/>
          </linearGradient>
        </defs>
        ${art.stems.map(d => `<path d="${d}" fill="none" stroke="${met.deep}" stroke-opacity="0.72" stroke-width="1.35" stroke-linecap="round"/>`).join('')}
        ${art.leaves.map(lf => `
          <path d="${lf.full}" fill="url(#${gradId})" stroke="${met.deep}" stroke-width="0.45" stroke-opacity="0.7" stroke-linejoin="round"/>
          <path d="${lf.hi}" fill="${met.light}" fill-opacity="0.58"/>
          <path d="${lf.vein}" fill="none" stroke="${met.deep}" stroke-width="0.45" stroke-opacity="0.45" stroke-linecap="round"/>
        `).join('')}
        ${art.pods.map(p => `<ellipse cx="${p.cx}" cy="${p.cy}" rx="${p.rx}" ry="${p.ry}" transform="rotate(${p.rot} ${p.cx} ${p.cy})" fill="#4D7C0F" fill-opacity="0.9"/>`).join('')}
      </svg>`;
  };

  const leafCornerLeft = buildCornerLeafSvg('leaf-left', false);
  const leafCornerRight = buildCornerLeafSvg('leaf-right', true);

  const lotusGradId = `${svgUid}_lotus`;
  const lotusSpec = STANDEE_SVG_ART.lotus;
  const lotusFill = theme.isDark ? 'rgba(253, 230, 138, 0.14)' : 'rgba(254, 245, 220, 0.78)';
  const lotusCrestHtml = `
    <svg viewBox="${lotusSpec.viewBox}" width="44" height="24" style="display:block;margin:0 auto 2px auto;flex-shrink:0;" aria-hidden="true">
      <defs>
        <linearGradient id="${lotusGradId}" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="${met.isGold ? '#DFAD30' : met.bright}"/>
          <stop offset="55%" stop-color="${met.isGold ? '#C58A16' : met.mid}"/>
          <stop offset="100%" stop-color="${met.isGold ? '#9A6708' : met.deep}"/>
        </linearGradient>
      </defs>
      <path d="${lotusSpec.lowerLeft}" fill="${lotusFill}" stroke="url(#${lotusGradId})" stroke-width="2.1" stroke-linejoin="round"/>
      <path d="${lotusSpec.lowerRight}" fill="${lotusFill}" stroke="url(#${lotusGradId})" stroke-width="2.1" stroke-linejoin="round"/>
      <path d="${lotusSpec.upperLeft}" fill="${lotusFill}" stroke="url(#${lotusGradId})" stroke-width="2.1" stroke-linejoin="round"/>
      <path d="${lotusSpec.upperRight}" fill="${lotusFill}" stroke="url(#${lotusGradId})" stroke-width="2.1" stroke-linejoin="round"/>
      <path d="${lotusSpec.centerPetal}" fill="${lotusFill}" stroke="url(#${lotusGradId})" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="${lotusSpec.innerFlame}" fill="none" stroke="url(#${lotusGradId})" stroke-width="1.5" stroke-linejoin="round"/>
    </svg>`;

  const leafFill = theme.isDark ? theme.accentColor : '#4B7F23';
  const leafEdge = theme.isDark ? theme.subtitleColor : '#2B5114';
  const smallLeafLeftHtml = `<svg viewBox="0 0 18 14" width="13" height="10" style="flex-shrink:0;transform:scaleX(-1);" aria-hidden="true"><path d="M2.2,12.2 C3.0,4.5 9.0,1.6 16.2,1.6 C14.8,8.5 9.8,12.8 3.6,12.6 Z" fill="${leafFill}" stroke="${leafEdge}" stroke-width="0.9" stroke-linejoin="round"/><path d="M1.8,12.6 L11.8,4.6 L4.2,12.8 Z" fill="${theme.cardBg}"/></svg>`;
  const smallLeafRightHtml = `<svg viewBox="0 0 18 14" width="13" height="10" style="flex-shrink:0;" aria-hidden="true"><path d="M2.2,12.2 C3.0,4.5 9.0,1.6 16.2,1.6 C14.8,8.5 9.8,12.8 3.6,12.6 Z" fill="${leafFill}" stroke="${leafEdge}" stroke-width="0.9" stroke-linejoin="round"/><path d="M1.8,12.6 L11.8,4.6 L4.2,12.8 Z" fill="${theme.cardBg}"/></svg>`;

  const smartphoneIconHtml = `
    <svg viewBox="0 0 28 38" width="22" height="30" style="transform:rotate(-8deg);flex-shrink:0;" aria-hidden="true">
      <rect x="3" y="2" width="22" height="34" rx="4" fill="#FFFDF8" stroke="${goldAccent}" stroke-width="2.2"/>
      <rect x="6" y="6" width="16" height="23" rx="1.5" fill="${theme.stepBg}" stroke="${theme.dividerColor}" stroke-width="0.9"/>
      <circle cx="14" cy="32.5" r="1.5" fill="${goldAccent}"/>
    </svg>`;

  const boltSvgHtml = `<svg viewBox="0 0 16 16" width="11" height="11" fill="${goldAccent}" style="flex-shrink:0;" aria-hidden="true"><path d="M9.5 1L3 9h4.5L6.5 15L13 7H8.5L9.5 1z"/></svg>`;
  const reassuranceHtml = spec.showReassurance
    ? `<div class="reassurance-pill" style="background:${theme.isDark ? theme.stepBg : '#EAF4E8'};border:1px solid ${theme.isDark ? theme.stepBorder : '#CBE3C7'};color:${theme.titleColor};display:inline-flex;align-items:center;gap:5px;">${boltSvgHtml}<span>Instant Digital Menu • No App Required</span></div>`
    : '';

  const pinSvgHtml = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="${goldAccent}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`;
  const phoneSvgHtml = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="${goldAccent}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>`;

  // Sweeping Metallic-Gold Corner Wings + Curved Emerald Wave Footer (always rendered on Dining/Hotel; hides TouchQR branding when white-labeled)
  const wWingGradId = `${svgUid}_wing`;
  const wTrimGradId = `${svgUid}_trim`;
  const wArchGradId = `${svgUid}_arch`;
  const waveArt = STANDEE_SVG_ART.bottomWave;
  const brandAmber = ribMet.isGold ? '#F59E0B' : theme.ribbonAccent;
  const ribbonLabelHtml = showWatermark
    ? `<span style="display:inline-flex;align-items:center;justify-content:center;gap:6px;">
         <span style="width:22px;height:1px;background:${theme.ribbonAccent};opacity:0.45;border-radius:1px;"></span>
         <span style="font-style:italic;font-weight:500;font-size:0.64rem;color:${theme.ribbonText};opacity:0.94;">Powered by</span>
         ${buildTqMarkSvgHtml({ width: 26, height: 18, withPill: true })}
         <span style="font-weight:900;font-size:0.78rem;letter-spacing:-0.2px;"><span style="color:#22C55E;">Touch</span><span style="color:#FFCA0A;">QR</span></span>
         <span style="width:22px;height:1px;background:${theme.ribbonAccent};opacity:0.45;border-radius:1px;"></span>
       </span>`
    : `<span style="letter-spacing:0.8px;font-weight:800;font-size:0.68rem;color:${theme.ribbonAccent};">✦ THANK YOU • VISIT AGAIN ✦</span>`;

  const ribbonWaveHtml = `<div class="standee-ribbon-footer" style="background:transparent;color:${theme.ribbonText};">
       <svg viewBox="${waveArt.viewBox}" preserveAspectRatio="none" class="ribbon-wave-svg" aria-hidden="true">
         <defs>
           <linearGradient id="${wWingGradId}" x1="0%" y1="0%" x2="100%" y2="0%">
             <stop offset="0%" stop-color="${ribMet.bright}"/>
             <stop offset="22%" stop-color="${ribMet.deep}"/>
             <stop offset="50%" stop-color="${ribMet.mid}"/>
             <stop offset="78%" stop-color="${ribMet.deep}"/>
             <stop offset="100%" stop-color="${ribMet.bright}"/>
           </linearGradient>
           <linearGradient id="${wTrimGradId}" x1="0%" y1="0%" x2="100%" y2="0%">
             <stop offset="0%" stop-color="${ribMet.mid}"/>
             <stop offset="50%" stop-color="${ribMet.rimCenter}"/>
             <stop offset="100%" stop-color="${ribMet.mid}"/>
           </linearGradient>
           <radialGradient id="${wArchGradId}" cx="50%" cy="25%" r="70%">
             <stop offset="0%" stop-color="${theme.pillBg || theme.ribbonBg}"/>
             <stop offset="100%" stop-color="${theme.ribbonBg}"/>
           </radialGradient>
         </defs>
         <path d="${waveArt.goldWingPath}" fill="url(#${wWingGradId})"/>
         <path d="${waveArt.leftFold}" fill="${ribMet.deep}" fill-opacity="0.34"/>
         <path d="${waveArt.leftHighlight}" fill="${ribMet.light}" fill-opacity="0.58"/>
         <path d="${waveArt.rightFold}" fill="${ribMet.deep}" fill-opacity="0.34"/>
         <path d="${waveArt.rightHighlight}" fill="${ribMet.light}" fill-opacity="0.58"/>
         <path d="${waveArt.archBody}" fill="url(#${wArchGradId})"/>
         <path d="${waveArt.archTrim}" fill="none" stroke="url(#${wTrimGradId})" stroke-width="1.9"/>
       </svg>
       <div class="ribbon-content">${ribbonLabelHtml}</div>
     </div>`;

  // Template 2 (Hotel) vs Template 3 (Restaurant/Dining/Counter)
  const titleFontCss = currentName.length > 38 ? '0.98rem' : currentName.length > 24 ? '1.14rem' : '1.36rem';
  const titleHeaderHtml = `
        <div style="position:relative;display:block;width:100%;padding:0 6px;box-sizing:border-box;">
          <h2 class="logo-title" style="color: ${theme.titleColor}; margin: 0 0 2px 0; font-size: ${titleFontCss}; line-height: 1.18; word-break: break-word;">${escapeHtml(currentName)}</h2>
        </div>
        <div style="display:flex;align-items:center;justify-content:center;gap:8px;margin:1px 0 3px 0;">
          <span style="flex:1;max-width:56px;height:1px;background:linear-gradient(90deg, transparent, ${goldAccent});"></span>
          ${lotusCrestHtml}
          <span style="flex:1;max-width:56px;height:1px;background:linear-gradient(270deg, transparent, ${goldAccent});"></span>
        </div>`;

  const bodyHtml = isHotel
    ? `
        ${titleHeaderHtml}
        <div class="subtitle" style="color: ${theme.subtitleColor};display:flex;align-items:center;justify-content:center;gap:5px;margin-top:2px;margin-bottom:16px;">
          ${smallLeafLeftHtml}
          <span>${escapeHtml(currentTagline)}</span>
          ${smallLeafRightHtml}
        </div>

        <div class="qr-box" style="
          background-color: ${theme.qrBoxBg};
          border: 2px solid ${theme.qrBoxBorder};
        ">
          <div class="scan-pill" style="
            background-color: ${theme.pillBg};
            color: ${theme.pillText};
            border: 1.5px solid ${theme.pillBorder};
          ">
            ${escapeHtml(scanPillText)}
          </div>
          <div style="position:relative;display:inline-block;">
            <img src="${escapeHtml(qrDataUrl)}" alt="${escapeHtml(badgeLabel)} QR Code" />
            ${buildQrCenterBadgeHtml(spec, goldAccent, 18, 13)}
          </div>
        </div>

        <div style="display:inline-flex;align-items:center;justify-content:center;gap:9px;margin:0 auto 8px auto;text-align:left;">
          ${smartphoneIconHtml}
          <div>
            <div class="instruction-en" style="color: ${theme.instructionEn}; margin:0; font-size:0.96rem; letter-spacing:0.2px;">${escapeHtml(instructionEn)}</div>
            ${subtitleEn ? `<div style="font-size:0.62rem;font-style:italic;color:${theme.subtitleColor};margin-top:1px;">${escapeHtml(subtitleEn)}</div>` : ''}
            <svg viewBox="0 0 130 6" width="108" height="5" style="display:block;margin:2px 0 0 auto;" aria-hidden="true">
              <path d="M4,4 Q65,0 126,3" fill="none" stroke="${goldAccent}" stroke-width="2" stroke-linecap="round"/>
            </svg>
          </div>
        </div>
      `
    : `
        ${titleHeaderHtml}
        <div class="subtitle" style="color: ${theme.subtitleColor}; display:flex;align-items:center;justify-content:center;gap:5px;margin-bottom: 8px;">
          ${smallLeafLeftHtml}
          <span>${escapeHtml(currentTagline)}</span>
          ${smallLeafRightHtml}
        </div>

        <div class="dining-top-pill" style="
          background-color: ${theme.pillBg};
          color: ${theme.pillText};
          border: 1.5px solid ${theme.pillBorder};
        ">
          ${getInlineSvgStepIcon('cloche', theme.pillText, theme.ribbonAccent)}
          <span>${escapeHtml(scanPillText)}</span>
        </div>
        <div class="instruction-hi" style="color: ${theme.instructionHi}; margin-bottom: 8px; display:flex; align-items:center; justify-content:center; gap:6px;">
          <span style="width:16px;height:1px;background:${goldAccent};opacity:0.75;"></span>
          <span>${escapeHtml(instructionHi)}</span>
          <span style="width:16px;height:1px;background:${goldAccent};opacity:0.75;"></span>
        </div>

        <div class="qr-box" style="
          background-color: ${theme.qrBoxBg};
          border: 2px solid ${theme.qrBoxBorder};
          margin-bottom: 5px;
        ">
          <div style="position:relative;display:inline-block;">
            <img src="${escapeHtml(qrDataUrl)}" alt="${escapeHtml(badgeLabel)} QR Code" />
            ${buildQrCenterBadgeHtml(spec, goldAccent, 18, 13)}
          </div>
        </div>

        <div class="instruction-en" style="color: ${theme.instructionEn}; margin-bottom: 4px; font-size:0.56rem; letter-spacing:0.6px; opacity:0.85;">${escapeHtml(instructionEn)}</div>
      `;

  return `
    <div class="standee-card ${theme.isDark ? 'theme-dark' : 'theme-light'}" style="
      background: ${theme.isDark ? theme.cardBg : `radial-gradient(circle at 50% 38%, #FFFFFF 0%, ${theme.cardBg} 68%, #F6ECD4 100%)`};
      border: ${frame.borderWidth} solid ${theme.cardBorder};
      border-radius: ${frame.borderRadius};
      padding: 16px 16px 0 16px;
      overflow: hidden;
    ">
      ${glareHtml}
      ${innerFrameHtml}
      ${leafCornerLeft}
      ${leafCornerRight}

      <div style="position:relative;z-index:2;">
        <div class="table-badge" style="
          background-color: ${theme.badgeBg};
          color: ${theme.badgeText};
          border: 1.5px solid ${theme.badgeBorder};
        ">
          ✦ ${escapeHtml(badgeLabel)} ✦
        </div>

        ${bodyHtml}

        <div class="steps-row" style="
          background:transparent;
          border:none;
          color: ${theme.stepText};
          padding: 2px 4px;
        ">
          ${steps.map((st, idx) => `
            <span class="step-chip">
              <span style="width:30px;height:30px;border-radius:50%;background:${theme.stepBg};border:1px solid ${theme.stepBorder};display:inline-flex;align-items:center;justify-content:center;">
                ${getInlineSvgStepIcon(st.icon, theme.titleColor, theme.accentColor)}
              </span>
              <span class="step-label-text" style="background:${theme.stepBg};border:1px solid ${theme.stepBorder};padding:2px 8px;border-radius:10px;display:inline-flex;align-items:center;">
                <span>${escapeHtml(st.label)}</span>
              </span>
            </span>
            ${idx < steps.length - 1 ? `<svg viewBox="0 0 18 12" width="13" height="9" style="flex-shrink:0;margin-bottom:16px;" aria-hidden="true"><path d="M1,6 H15.5 M11.5,2 L16,6 L11.5,10" fill="none" stroke="${goldAccent}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>` : ''}
          `).join('')}
        </div>

        ${reassuranceHtml}

        ${(addressText || phoneText) ? `
          <div class="footer-info" style="color:${theme.isDark ? '#CBD5E1' : '#334155'};border-top:1px solid ${goldAccent}55;display:flex;align-items:center;justify-content:center;gap:8px;text-align:left;">
            ${addressText ? `<span style="display:inline-flex;align-items:center;gap:4px;flex:1 1 auto;min-width:0;${phoneText ? `border-right:1px solid ${goldAccent}66;padding-right:8px;` : 'justify-content:center;text-align:center;'}">${pinSvgHtml}<span style="overflow-wrap:anywhere;">${escapeHtml(addressText)}</span></span>` : ''}
            ${phoneText ? (
        isHotel && /^Phone:\s*/i.test(phoneText)
          ? `<span style="display:inline-flex;align-items:center;gap:5px;flex:0 0 auto;white-space:nowrap;">${phoneSvgHtml}<span style="display:inline-flex;flex-direction:column;line-height:1.18;"><span style="font-size:0.50rem;font-weight:600;opacity:0.88;">Phone:</span><strong style="font-size:0.58rem;font-weight:800;color:${theme.titleColor};">${escapeHtml(phoneText.replace(/^Phone:\s*/i, ''))}</strong></span></span>`
          : `<span style="display:inline-flex;align-items:center;gap:4px;flex:0 0 auto;white-space:nowrap;">${phoneSvgHtml}<span>${escapeHtml(phoneText)}</span></span>`
      ) : ''}
          </div>
        ` : ''}
      </div>

      ${ribbonWaveHtml}
    </div>
  `;
}

/**
 * Builds complete printable HTML document with explicit A4 pagination.
 * Avoids page cuts: groups cards cleanly and applies break-inside: avoid.
 */
export function generateStandeePrintDocument({
  cards = [],
  restaurant = {},
  themeId = 'emerald',
  frameStyle = 'acrylic',
  showReassurance = true,
  isBulk = false,
  qrLogoMode = 'auto',
  cardsPerPage: rawCardsPerPage = 2
} = {}) {
  const safeCards = Array.isArray(cards) ? cards : [];
  const safeRestaurant = (restaurant && typeof restaurant === 'object') ? restaurant : {};
  const currentName = safeRestaurant.name || 'Digital Menu';
  const theme = STANDEE_THEMES[themeId] || STANDEE_THEMES.emerald;

  // Group cards: 2 cards per A4 page by default (or 4 in 2x2 compact sheet mode)
  const pagesHtml = [];
  const cardsPerPage = Number(rawCardsPerPage) === 4 ? 4 : 2;
  const pageClassName = cardsPerPage === 4 ? 'a4-print-page a4-grid-4' : 'a4-print-page';

  for (let i = 0; i < safeCards.length; i += cardsPerPage) {
    const chunk = safeCards.slice(i, i + cardsPerPage);
    const chunkMarkup = chunk.map(c => buildStandeeCardHtml({
      space: c?.space || {},
      restaurant: safeRestaurant,
      themeId,
      frameStyle,
      qrDataUrl: c?.qrDataUrl || '',
      showReassurance,
      qrLogoMode
    })).join('\n');

    pagesHtml.push(`
      <div class="${pageClassName}">
        ${cardsPerPage === 4 ? chunkMarkup : `<div class="a4-card-row">${chunkMarkup}</div>`}
      </div>
    `);
  }

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(currentName)} — TouchQR Standee Print</title>
    <style>
      @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700;800;900&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap');

      @page {
        size: A4 portrait;
        margin: 10mm;
      }

      * {
        box-sizing: border-box;
      }

      html, body {
        margin: 0;
        padding: 0;
        background-color: #F8FAFC;
        font-family: 'Plus Jakarta Sans', sans-serif;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }

      .a4-print-page {
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: center;
        min-height: 250mm;
        page-break-after: always;
        break-after: page;
        padding: 10px 0;
      }

      .a4-card-row {
        display: flex;
        flex-direction: row;
        justify-content: center;
        align-items: stretch;
        gap: 20px;
      }

      .a4-print-page.a4-grid-4 {
        display: grid;
        grid-template-columns: repeat(2, auto);
        gap: 10px;
        justify-content: center;
        align-content: center;
        align-items: stretch;
        min-height: 260mm;
        padding: 0;
      }

      .a4-print-page.a4-grid-4 .standee-card {
        zoom: 0.83;
      }

      .a4-print-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }

      .standee-card {
        width: 315px;
        text-align: center;
        position: relative;
        box-sizing: border-box;
        page-break-inside: avoid;
        break-inside: avoid;
        box-shadow: 0 4px 14px rgba(0,0,0,0.08);
      }

      .standee-card:not(.standee-cinema) {
        display: inline-flex;
        flex-direction: column;
        justify-content: space-between;
        min-height: 458px;
      }

      .acrylic-glare {
        position: absolute;
        top: 0;
        right: 0;
        width: 90px;
        height: 90px;
        background: radial-gradient(circle at top right, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 70%);
        border-radius: 0 24px 0 0;
        pointer-events: none;
      }

      .inner-frame {
        position: absolute;
        top: 6px;
        left: 6px;
        right: 6px;
        bottom: 6px;
        border: 1.5px solid;
        pointer-events: none;
        z-index: 1;
      }

      .leaf-corner {
        position: absolute;
        top: 7px;
        pointer-events: none;
        z-index: 2;
      }
      .leaf-left { left: 7px; }
      .leaf-right { right: 7px; }

      .table-badge {
        display: inline-block;
        padding: 5px 16px;
        border-radius: 20px;
        font-size: 0.74rem;
        font-weight: 800;
        letter-spacing: 0.6px;
        box-shadow: 0 2px 6px rgba(0,0,0,0.12);
        margin-bottom: 6px;
      }

      .logo-title {
        font-family: 'Playfair Display', Georgia, serif;
        font-size: 1.15rem;
        font-weight: 900;
        letter-spacing: -0.2px;
        line-height: 1.2;
        margin: 0 0 4px 0;
      }

      .gold-divider {
        font-size: 0.64rem;
        letter-spacing: 3px;
        margin: 2px 0 4px 0;
      }

      .subtitle {
        font-size: 0.64rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.6px;
        margin-bottom: 12px;
      }

      .qr-box {
        padding: 12px;
        border-radius: 16px;
        display: inline-block;
        margin-bottom: 10px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.06);
        position: relative;
      }

      .scan-pill {
        position: absolute;
        top: -10px;
        left: 50%;
        transform: translateX(-50%);
        font-size: 0.56rem;
        font-weight: 900;
        padding: 2px 10px;
        border-radius: 10px;
        white-space: nowrap;
      }

      .qr-box img:not(.qr-center-logo-img) {
        width: 168px;
        height: 168px;
        display: block;
      }

      .instruction-en {
        font-size: 0.80rem;
        font-weight: 800;
        letter-spacing: 0.3px;
        margin-bottom: 2px;
      }

      .instruction-hi {
        font-size: 0.72rem;
        font-weight: 800;
        margin-bottom: 8px;
      }

      .steps-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 4px;
        padding: 6px 8px;
        border-radius: 14px;
        font-size: 8.5px;
        font-weight: 800;
        margin: 0 auto 7px auto;
      }

      .step-chip {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 3px;
        flex: 1 1 0;
        min-width: 0;
        text-align: center;
      }

      .step-icon-row {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }

      .step-label-text {
        line-height: 1.15;
        white-space: nowrap;
      }

      .step-num {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 13px;
        height: 13px;
        border-radius: 50%;
        font-size: 7.5px;
        font-weight: 900;
      }

      .reassurance-pill {
        display: inline-block;
        padding: 3px 10px;
        border-radius: 12px;
        font-size: 0.60rem;
        font-weight: 800;
        margin-bottom: 8px;
      }

      .footer-info {
        padding: 6px 0 8px 0;
        font-size: 0.62rem;
        line-height: 1.35;
      }

      .dining-top-pill {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 5px 14px;
        border-radius: 18px;
        font-size: 0.66rem;
        font-weight: 900;
        letter-spacing: 0.4px;
        margin: 0 auto 6px auto;
        box-shadow: 0 2px 8px rgba(0,0,0,0.10);
      }

      .standee-ribbon-footer {
        position: relative;
        z-index: 3;
        height: 50px;
        margin: 2px -16px 0 -16px;
        padding: 0;
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.2px;
        overflow: hidden;
      }

      .ribbon-wave-svg {
        display: block;
        width: 100%;
        height: 100%;
        margin: 0;
      }

      .ribbon-content {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 7px;
        padding: 0 14px;
        margin: 0;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .cinema-step-num {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 15px;
        height: 15px;
        border-radius: 50%;
        font-size: 0.54rem;
        font-weight: 900;
        flex-shrink: 0;
      }

      /* Cinema Specific Print Styling */
      .cinema-filmstrip {
        position: absolute;
        top: 4px;
        right: 4px;
        pointer-events: none;
      }

      .cinema-center-split {
        display: flex;
        align-items: center;
        gap: 10px;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(245, 158, 11, 0.28);
        border-radius: 14px;
        padding: 10px;
        margin-bottom: 6px;
      }

      .cinema-qr-col {
        flex: 0 0 auto;
        text-align: center;
      }

      .cinema-qr-brackets {
        padding: 4px;
        border: 2px solid;
        border-radius: 14px;
        display: inline-block;
      }

      .cinema-steps-col {
        flex: 1 1 auto;
        display: flex;
        flex-direction: column;
        gap: 8px;
        text-align: left;
        border-left: 1px solid rgba(255,255,255,0.16);
        padding-left: 9px;
      }

      .cinema-step-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .cinema-step-ico {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 22px;
        height: 22px;
        border-radius: 7px;
        background: rgba(255,255,255,0.08);
        flex-shrink: 0;
      }

      .cinema-seat-ticket {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 7px 12px;
        border-radius: 10px;
        font-size: 0.88rem;
        font-weight: 900;
        letter-spacing: 0.6px;
      }

      @media print {
        body {
          background-color: transparent;
        }
        .a4-print-page {
          min-height: auto;
          height: 100vh;
        }
      }
    </style>
  </head>
  <body>
    ${pagesHtml.join('\n')}
    <script>
      (function() {
        var printed = false;
        var nativePrint = window.print;
        window.print = function() {
          if (printed) return;
          printed = true;
          try {
            nativePrint.call(window);
          } catch (e) {
            console.error('Native print error:', e);
          }
        };
        window.onload = function() {
          var images = document.images;
          var loaded = 0;
          var total = images.length;
          function trigger() {
            window.print();
          }
          if (total === 0) {
            trigger();
          } else {
            for (var i = 0; i < total; i++) {
              if (images[i].complete) {
                loaded++;
                if (loaded === total) trigger();
              } else {
                images[i].addEventListener('load', function() {
                  loaded++;
                  if (loaded === total) trigger();
                });
                images[i].addEventListener('error', function() {
                  loaded++;
                  if (loaded === total) trigger();
                });
              }
            }
          }
        };
      })();
    </script>
  </body>
</html>`;
}

/**
 * Wraps text into multiple centered lines given a maximum canvas width.
 * Splits long unbroken words if needed to prevent border overflow.
 */
export function wrapCanvasText(ctx, text, maxWidth) {
  if (!text) return [];
  const str = String(text).trim();
  if (!str) return [];

  const words = str.split(/\s+/);
  if (words.length === 0) return [];

  if (ctx.measureText(str).width <= maxWidth) {
    return [str];
  }

  if (words.length > 2) {
    let bestSplitIndex = -1;
    let minDiff = Infinity;
    const isolatedConjunctions = new Set(['&', '+', 'and', 'or', 'et']);

    for (let i = 1; i < words.length; i++) {
      const line1 = words.slice(0, i).join(' ');
      const line2 = words.slice(i).join(' ');
      const w1 = ctx.measureText(line1).width;
      const w2 = ctx.measureText(line2).width;

      if (w1 <= maxWidth && w2 <= maxWidth) {
        let penalty = 0;
        const firstWordLine2 = words[i].toLowerCase();
        if (isolatedConjunctions.has(firstWordLine2)) penalty += 250;
        const lastWordLine1 = words[i - 1].toLowerCase();
        if (isolatedConjunctions.has(lastWordLine1)) penalty -= 60;
        const diff = Math.abs(w1 - w2) + penalty;
        if (diff < minDiff) {
          minDiff = diff;
          bestSplitIndex = i;
        }
      }
    }

    if (bestSplitIndex !== -1) {
      return [
        words.slice(0, bestSplitIndex).join(' '),
        words.slice(bestSplitIndex).join(' ')
      ];
    }
  }

  const lines = [];
  let currentLine = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (ctx.measureText(word).width > maxWidth) {
      if (currentLine) {
        lines.push(currentLine);
        currentLine = '';
      }
      let chunk = '';
      for (let c = 0; c < word.length; c++) {
        const testChunk = chunk + word[c];
        if (ctx.measureText(testChunk).width <= maxWidth) {
          chunk = testChunk;
        } else {
          if (chunk) lines.push(chunk);
          chunk = word[c];
        }
      }
      currentLine = chunk;
      continue;
    }

    const testLine = currentLine ? `${currentLine} ${word}` : word;
    if (ctx.measureText(testLine).width <= maxWidth) {
      currentLine = testLine;
    } else {
      if (currentLine) lines.push(currentLine);
      currentLine = word;
    }
  }
  if (currentLine) lines.push(currentLine);
  return lines;
}

async function loadQrImageForCanvas(qrDataUrl) {
  if (!qrDataUrl) {
    throw new Error('QR code data URL is missing');
  }
  const qrImg = new Image();
  qrImg.crossOrigin = 'anonymous';
  await new Promise((resolve, reject) => {
    let settled = false;
    const clearHandlers = () => {
      qrImg.onload = null;
      qrImg.onerror = null;
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      clearHandlers();
      reject(new Error('QR code image render timed out'));
    }, 2500);
    qrImg.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearHandlers();
      resolve();
    };
    qrImg.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearHandlers();
      reject(new Error('QR code image failed to render onto canvas'));
    };
    qrImg.src = qrDataUrl;
  });
  return qrImg;
}

async function loadOptionalImageForCanvas(src, timeoutMs = 3500) {
  if (!src || typeof Image === 'undefined') return null;

  const tryDirectImage = (imgSrc) => new Promise((resolve) => {
    let settled = false;
    const img = new Image();
    const done = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(val);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    img.crossOrigin = 'anonymous';
    img.onload = () => done(Number(img.naturalWidth) > 0 ? img : null);
    img.onerror = () => done(null);
    img.src = imgSrc;
  });

  const direct = await tryDirectImage(src);
  if (direct) return direct;

  // Fallback for HTTP/HTTPS URLs when browser cache holds a non-CORS response from <img> preview
  if (/^https?:\/\//i.test(src) && typeof fetch === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const resp = await fetch(src, { mode: 'cors', cache: 'reload' });
      if (resp && resp.ok) {
        const blob = await resp.blob();
        const objectUrl = URL.createObjectURL(blob);
        try {
          const blobImg = await tryDirectImage(objectUrl);
          if (blobImg) return blobImg;
        } finally {
          // Defer revocation slightly only if loaded; if null, revoke immediately
          setTimeout(() => { try { URL.revokeObjectURL(objectUrl); } catch (_) { } }, 5000);
        }
      }
    } catch (_) { }
  }

  return null;
}

function resolveCanvasCornerRadius(frameStyle, scale) {
  if (frameStyle === 'wood') return 30 * scale;
  if (frameStyle === 'minimal') return 24 * scale;
  if (frameStyle === 'tent_card') return 28 * scale;
  if (frameStyle === 'sticker') return 22 * scale;
  return 36 * scale; // acrylic default
}

function drawCanvasFrameBase(ctx, targetWidth, targetHeight, scale, theme, frameStyle, frame) {
  ctx.fillStyle = theme.cardBg;
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  if (frame.hasGlare) {
    const glareRadius = 300 * scale;
    const glareGrad = ctx.createRadialGradient(targetWidth, 0, 0, targetWidth, 0, glareRadius);
    glareGrad.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
    glareGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glareGrad;
    ctx.fillRect(targetWidth - glareRadius, 0, glareRadius, glareRadius);
  }
}

function drawCanvasFrameBorders(ctx, targetWidth, targetHeight, scale, theme, frameStyle, frame) {
  let outerBorderWidth = 8 * scale;
  if (frameStyle === 'wood') outerBorderWidth = 14 * scale;
  else if (frameStyle === 'minimal') outerBorderWidth = 4 * scale;
  else if (frameStyle === 'sticker') outerBorderWidth = 5 * scale;
  else if (frameStyle === 'tent_card') outerBorderWidth = 7 * scale;

  const halfB = outerBorderWidth / 2;
  const outerRadius = resolveCanvasCornerRadius(frameStyle, scale);

  if (typeof ctx.clip === 'function') {
    ctx.save();
    ctx.strokeStyle = theme.cardBorder;
    ctx.lineWidth = outerBorderWidth;
    drawRoundRect(
      ctx,
      halfB,
      halfB,
      targetWidth - outerBorderWidth,
      targetHeight - outerBorderWidth,
      Math.max(0, outerRadius - halfB)
    );
    ctx.stroke();

    if (frame.hasInnerFrame) {
      const innerInset = 24 * scale;
      ctx.strokeStyle = theme.innerBorder;
      ctx.lineWidth = 2.5 * scale;
      drawRoundRect(
        ctx,
        innerInset,
        innerInset,
        targetWidth - (innerInset * 2),
        targetHeight - (innerInset * 2),
        Math.max(0, outerRadius - innerInset)
      );
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  ctx.strokeStyle = theme.cardBorder;
  ctx.lineWidth = outerBorderWidth;
  ctx.strokeRect(
    halfB,
    halfB,
    targetWidth - outerBorderWidth,
    targetHeight - outerBorderWidth
  );

  if (frame.hasInnerFrame) {
    ctx.strokeStyle = theme.innerBorder;
    ctx.lineWidth = 2.5 * scale;
    const innerInset = 24 * scale;
    ctx.strokeRect(
      innerInset,
      innerInset,
      targetWidth - (innerInset * 2),
      targetHeight - (innerInset * 2)
    );
  }
}

function drawCanvasLeafCornersAndLotus(ctx, targetWidth, scale, goldColor, lotusY, isHotel = false, isDark = false, drawCorners = true) {
  const met = resolveMetallicStops(goldColor, goldColor);
  const sprScale = 1.65 * scale;
  const cornerAlpha = isHotel ? 0.24 : 0.94;

  const paintCornerLeafBranch = (mirror) => {
    const px = (x) => (mirror ? targetWidth - ((14 * scale) + (x * sprScale)) : (14 * scale) + (x * sprScale));
    const py = (y) => (14 * scale) + (y * sprScale);
    ctx.save();
    ctx.globalAlpha = cornerAlpha;

    const grad = ctx.createLinearGradient(px(6), py(6), px(52), py(52));
    grad.addColorStop(0, met.bright);
    grad.addColorStop(0.55, met.mid);
    grad.addColorStop(1, met.deep);

    // Graceful branching corner stems tucked neatly inside top corner curve
    ctx.strokeStyle = met.deep;
    ctx.lineWidth = 2.0 * scale;
    ctx.beginPath();
    ctx.moveTo(px(1), py(21));
    ctx.bezierCurveTo(px(11), py(19), px(23), py(14), px(38), py(9));
    ctx.moveTo(px(10), py(19));
    ctx.bezierCurveTo(px(15), py(19), px(20), py(21), px(24), py(23));
    ctx.moveTo(px(2), py(21));
    ctx.bezierCurveTo(px(10), py(25), px(17), py(32), px(22), py(41));
    ctx.stroke();

    // 5 plump luminous golden-yellow leaves along both twigs
    const leafSpecs = [
      [[12, 18], [15, 10], [24, 6], [35, 7], [30, 15], [21, 19]],
      [[32, 12], [39, 6], [49, 6], [58, 12], [49, 17], [39, 17]],
      [[21, 22], [33, 19], [46, 23], [54, 32], [43, 35], [30, 31]],
      [[9, 23], [14, 31], [13, 42], [7, 52], [2, 42], [3, 31]],
      [[19, 35], [29, 40], [34, 49], [32, 60], [23, 53], [18, 44]]
    ];
    for (const [b, c1, c2, tip, c3, c4] of leafSpecs) {
      ctx.beginPath();
      ctx.moveTo(px(b[0]), py(b[1]));
      ctx.bezierCurveTo(px(c1[0]), py(c1[1]), px(c2[0]), py(c2[1]), px(tip[0]), py(tip[1]));
      ctx.bezierCurveTo(px(c3[0]), py(c3[1]), px(c4[0]), py(c4[1]), px(b[0]), py(b[1]));
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = met.deep;
      ctx.lineWidth = 0.65 * scale;
      ctx.stroke();

      // Subtle center vein
      ctx.beginPath();
      ctx.moveTo(px(b[0]), py(b[1]));
      ctx.lineTo(px((b[0] + tip[0]) * 0.52), py((b[1] + tip[1]) * 0.52));
      ctx.strokeStyle = met.light;
      ctx.lineWidth = 0.85 * scale;
      ctx.stroke();
    }

    // 2 small deep-olive seed pods nestled cleanly between leaves
    ctx.fillStyle = '#4D7C0F';
    const pods = [
      [33, 19, 43, 19],
      [16, 37.6, 16, 46.4]
    ];
    for (const [x1, y1, x2, y2] of pods) {
      ctx.beginPath();
      ctx.moveTo(px(x1), py(y1));
      ctx.quadraticCurveTo(px((x1 + x2) / 2), py((y1 + y2) / 2) - (2.4 * scale), px(x2), py(y2));
      ctx.quadraticCurveTo(px((x1 + x2) / 2), py((y1 + y2) / 2) + (2.4 * scale), px(x1), py(y1));
      ctx.fill();
    }
    ctx.restore();
  };

  if (drawCorners) {
    paintCornerLeafBranch(false);
    paintCornerLeafBranch(true);
  }

  if (typeof lotusY === 'number') {
    const cx = targetWidth / 2;
    const ls = 1.30 * scale;
    const lx = (dx) => cx + ((dx - 32) * ls);
    const ly = (dy) => lotusY + ((dy - 17.5) * ls);
    ctx.save();
    const lGrad = ctx.createLinearGradient(cx, ly(2), cx, ly(32));
    lGrad.addColorStop(0, met.isGold ? '#DFAD30' : met.bright);
    lGrad.addColorStop(0.55, met.isGold ? '#C58A16' : met.mid);
    lGrad.addColorStop(1, met.isGold ? '#9A6708' : met.deep);

    const drawPetal = (pts, strokeOnly = false) => {
      const [m, c1, c2, p1, c3, c4] = pts;
      ctx.beginPath();
      ctx.moveTo(lx(m[0]), ly(m[1]));
      ctx.bezierCurveTo(lx(c1[0]), ly(c1[1]), lx(c2[0]), ly(c2[1]), lx(p1[0]), ly(p1[1]));
      ctx.bezierCurveTo(lx(c3[0]), ly(c3[1]), lx(c4[0]), ly(c4[1]), lx(m[0]), ly(m[1]));
      ctx.closePath();
      if (!strokeOnly) {
        ctx.fillStyle = isDark ? 'rgba(253, 230, 138, 0.14)' : 'rgba(254, 245, 220, 0.78)';
        ctx.fill();
      }
      ctx.strokeStyle = lGrad;
      ctx.lineWidth = (strokeOnly ? 1.6 : 2.3) * scale;
      ctx.lineJoin = 'round';
      ctx.stroke();
    };

    // Outlined calligraphic 5-petal luxury lotus crest + center bud vein
    drawPetal([[30.4, 29.4], [20.4, 29.8], [11.2, 26.0], [7.4, 17.2], [16.0, 17.2], [24.0, 21.0]]);
    drawPetal([[33.6, 29.4], [43.6, 29.8], [52.8, 26.0], [56.6, 17.2], [48.0, 17.2], [40.0, 21.0]]);
    drawPetal([[28.8, 26.4], [20.0, 23.2], [15.2, 16.5], [16.6, 6.8], [24.0, 9.5], [27.6, 16.5]]);
    drawPetal([[35.2, 26.4], [44.0, 23.2], [48.8, 16.5], [47.4, 6.8], [40.0, 9.5], [36.4, 16.5]]);
    drawPetal([[32, 2.4], [38.8, 10.2], [38.4, 21.2], [32, 28.8], [25.6, 21.2], [25.2, 10.2]]);
    drawPetal([[32, 12.8], [34.4, 16.6], [34.2, 22.0], [32, 25.8], [29.8, 22.0], [29.6, 16.6]], true);
    ctx.restore();
  }
}

async function drawCanvasQrCenterBadge(ctx, qrX, qrY, qrSide, scale, spec, accent = '#F59E0B') {
  const logoSpec = spec?.qrCenterLogo || { kind: 'none', src: '' };
  if (logoSpec.kind === 'none') return;

  if (logoSpec.kind === 'business' && logoSpec.src) {
    const logoImg = await loadOptionalImageForCanvas(logoSpec.src, 3500);
    if (logoImg && Number(logoImg.naturalWidth) > 0 && Number(logoImg.naturalHeight) > 0) {
      const boxSize = Math.round(qrSide * 0.22);
      const boxX = qrX + ((qrSide - boxSize) / 2);
      const boxY = qrY + ((qrSide - boxSize) / 2);
      const pad = Math.max(4 * scale, Math.round(boxSize * 0.08));
      const innerSize = boxSize - (pad * 2);

      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      drawRoundRect(ctx, boxX, boxY, boxSize, boxSize, 14 * scale);
      ctx.fill();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
      ctx.lineWidth = 2 * scale;
      ctx.stroke();

      drawRoundRect(ctx, boxX + pad, boxY + pad, innerSize, innerSize, 10 * scale);
      if (typeof ctx.clip === 'function') {
        ctx.clip();
      }
      const iw = Number(logoImg.naturalWidth);
      const ih = Number(logoImg.naturalHeight);
      const imgAspect = iw / ih;
      let sx = 0, sy = 0, sW = iw, sH = ih;
      if (imgAspect > 1) {
        sW = ih;
        sx = (iw - sW) / 2;
      } else if (imgAspect < 1) {
        sH = iw;
        sy = (ih - sH) / 2;
      }
      ctx.drawImage(logoImg, sx, sy, sW, sH, boxX + pad, boxY + pad, innerSize, innerSize);
      ctx.restore();
      return;
    }
    if (!spec?.showWatermark || logoSpec.mode === 'business') {
      return;
    }
  }

  // Draw crisp official Green & Gold 3D vector TQ badge matching HTML & Live Preview
  if (logoSpec.kind === 'tq' || (logoSpec.kind === 'business' && spec?.showWatermark && spec?.isCinema)) {
    const boxW = Math.round(62 * scale);
    const boxH = Math.round(46 * scale);
    const boxX = qrX + ((qrSide - boxW) / 2);
    const boxY = qrY + ((qrSide - boxH) / 2);
    drawCanvasTqMark(ctx, boxX, boxY, boxW, boxH, {
      withPill: true,
      pillRadius: 10 * scale,
      pillBg: '#FFFFFF',
      pillBorder: 'rgba(15, 23, 42, 0.16)',
      pillBorderWidth: 2.2 * scale,
      padXRatio: 0.10,
      padYRatio: 0.12
    });
  }
}

async function renderCinemaStandeeCanvas(canvas, ctx, spec, qrDataUrl, targetWidth, targetHeight, scale) {
  const { theme, frame, currentName, currentTagline, badgeLabel, scanPillText, instructionHi, steps, showWatermark } = spec;
  const accent = theme.isDark ? theme.cardBorder : '#F59E0B';
  const darkTop = theme.isDark ? theme.cardBg : '#090E1A';

  // Exact template image mode for Cinema Amber when template bitmap loads in browser
  if (theme.id === 'cinema_amber') {
    const tplImg = await loadOptionalImageForCanvas(resolveCinemaTemplateAssetUrl());
    if (tplImg && Number(tplImg.naturalWidth) > 0) {
      const cornerR = targetWidth * (96 / 768);
      if (typeof ctx.clearRect === 'function') {
        ctx.clearRect(0, 0, targetWidth, targetHeight);
      }
      ctx.save();
      drawRoundRect(ctx, 0, 0, targetWidth, targetHeight, cornerR);
      if (typeof ctx.clip === 'function') {
        ctx.clip();
      }
      ctx.drawImage(tplImg, -(targetWidth * 0.006), -(targetHeight * 0.006), targetWidth * 1.012, targetHeight * 1.012);

      // Header Cinema Name strictly centered inside open top band
      const hdr = CINEMA_TEMPLATE_SLOTS.header;
      const hdrCenterX = targetWidth * ((hdr.leftPct + (hdr.widthPct / 2)) / 100);
      const maxHdrW = targetWidth * (hdr.widthPct / 100);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(52 * scale)}px "Plus Jakarta Sans", sans-serif`;
      const nameLines = wrapCanvasText(ctx, currentName, maxHdrW).slice(0, 2);
      const lineGap = 44 * scale;
      let startY = (targetHeight * ((hdr.topPct + (hdr.heightPct / 2)) / 100)) - (((nameLines.length - 1) * lineGap) / 2);
      for (const ln of nameLines) {
        ctx.fillText(ln, hdrCenterX, startY, maxHdrW);
        startY += lineGap;
      }

      // Square QR centered inside blank white QR box + optional TQ badge
      const qrSlot = CINEMA_TEMPLATE_SLOTS.qr;
      const qrSide = Math.round(targetWidth * (qrSlot.widthPct / 100));
      const qrX = Math.round((targetWidth * (qrSlot.centerXPct / 100)) - (qrSide / 2));
      const qrY = Math.round((targetHeight * (qrSlot.centerYPct / 100)) - (qrSide / 2));
      const qrImg = await loadQrImageForCanvas(qrDataUrl);
      ctx.drawImage(qrImg, qrX, qrY, qrSide, qrSide);
      await drawCanvasQrCenterBadge(ctx, qrX, qrY, qrSide, scale, spec, accent);

      // Dynamic Seat Label centered inside blank white ticket pill
      const seatSlot = CINEMA_TEMPLATE_SLOTS.seat;
      const seatCenterX = targetWidth * ((seatSlot.leftPct + (seatSlot.widthPct / 2)) / 100);
      const seatCenterY = targetHeight * ((seatSlot.topPct + (seatSlot.heightPct / 2)) / 100);
      const seatMaxW = targetWidth * ((seatSlot.widthPct - 3) / 100);
      ctx.fillStyle = '#090D16';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(38 * scale)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(badgeLabel, seatCenterX, seatCenterY, seatMaxW);

      if (showWatermark) {
        const pillFontSize = 15 * scale;
        const wmS = pillFontSize / (18 * scale);
        ctx.save();
        ctx.font = `italic 600 ${Math.round(15 * wmS * scale)}px "Plus Jakarta Sans", sans-serif`;
        const powW = ctx.measureText('Powered by').width;
        ctx.font = `900 ${Math.round(19 * wmS * scale)}px "Plus Jakarta Sans", sans-serif`;
        const touchQrW = ctx.measureText('TouchQR').width;
        const contentW = powW + (8 * wmS * scale) + (34 * wmS * scale) + (6 * wmS * scale) + touchQrW;
        const pillW = contentW + (36 * scale);
        const pillH = 34 * scale;
        const pillCenterY = targetHeight * 0.946;
        const pillX = (targetWidth / 2) - (pillW / 2);
        const pillY = pillCenterY - (pillH / 2);
        ctx.fillStyle = 'rgba(7, 13, 29, 0.80)';
        drawRoundRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.42)';
        ctx.lineWidth = 1.8 * scale;
        ctx.stroke();
        ctx.restore();
        drawCanvasFooterBrandMark(ctx, targetWidth / 2, pillCenterY, scale, {
          textColor: '#E2E8F0',
          brandLight: '#22C55E',
          brandAmber: '#FFCA0A',
          fontSize: pillFontSize
        });
      }
      ctx.restore();
      return;
    }
  }

  const bgGrad = ctx.createLinearGradient(0, 0, 0, targetHeight);
  bgGrad.addColorStop(0, darkTop);
  bgGrad.addColorStop(0.84, '#0F172A');
  bgGrad.addColorStop(1, '#1C0E14');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  // Perforated glossy orange filmstrip ribbon curling top-right
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.88;
  ctx.lineWidth = 34 * scale;
  ctx.beginPath();
  ctx.moveTo(targetWidth - (20 * scale), -8 * scale);
  ctx.bezierCurveTo(targetWidth - (100 * scale), 38 * scale, targetWidth - (132 * scale), 92 * scale, targetWidth - (82 * scale), 132 * scale);
  ctx.stroke();

  ctx.strokeStyle = '#070D1D';
  ctx.globalAlpha = 0.88;
  ctx.lineWidth = 26 * scale;
  ctx.setLineDash([5 * scale, 8 * scale]);
  ctx.beginPath();
  ctx.moveTo(targetWidth - (20 * scale), -8 * scale);
  ctx.bezierCurveTo(targetWidth - (100 * scale), 38 * scale, targetWidth - (132 * scale), 92 * scale, targetWidth - (82 * scale), 132 * scale);
  ctx.stroke();

  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.96;
  ctx.setLineDash([]);
  ctx.lineWidth = 17 * scale;
  ctx.beginPath();
  ctx.moveTo(targetWidth - (20 * scale), -8 * scale);
  ctx.bezierCurveTo(targetWidth - (100 * scale), 38 * scale, targetWidth - (132 * scale), 92 * scale, targetWidth - (82 * scale), 132 * scale);
  ctx.stroke();

  ctx.strokeStyle = '#070D1D';
  ctx.globalAlpha = 0.72;
  ctx.setLineDash([12 * scale, 7 * scale]);
  ctx.lineWidth = 11 * scale;
  ctx.beginPath();
  ctx.moveTo(targetWidth - (20 * scale), -8 * scale);
  ctx.bezierCurveTo(targetWidth - (100 * scale), 38 * scale, targetWidth - (132 * scale), 92 * scale, targetWidth - (82 * scale), 132 * scale);
  ctx.stroke();
  ctx.restore();

  // Theatre name (clean hero spacing without redundant subtitle)
  const maxW = targetWidth - (120 * scale);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 ${Math.round(44 * scale)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const nameLines = wrapCanvasText(ctx, currentName, maxW).slice(0, 2);
  let y = 72 * scale;
  for (const line of nameLines) {
    ctx.fillText(line, targetWidth / 2, y, maxW);
    y += 46 * scale;
  }
  y += 28 * scale;

  // Centered Hero 7-Stripe Popcorn Bucket + Tucked Red Beverage Cup w/ Lid & Straw
  const heroX = targetWidth / 2;
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4.2 * scale;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(heroX - (98 * scale), y + (22 * scale)); ctx.lineTo(heroX - (70 * scale), y + (14 * scale));
  ctx.moveTo(heroX - (94 * scale), y + (44 * scale)); ctx.lineTo(heroX - (68 * scale), y + (38 * scale));
  ctx.moveTo(heroX + (98 * scale), y + (22 * scale)); ctx.lineTo(heroX + (70 * scale), y + (14 * scale));
  ctx.moveTo(heroX + (94 * scale), y + (44 * scale)); ctx.lineTo(heroX + (68 * scale), y + (38 * scale));
  ctx.stroke();

  // Red soda cup tucked right behind right edge of popcorn bucket
  ctx.beginPath();
  ctx.moveTo(heroX + (44 * scale), y + (12 * scale));
  ctx.lineTo(heroX + (54 * scale), y - (18 * scale));
  ctx.lineTo(heroX + (74 * scale), y - (16 * scale));
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 5 * scale;
  ctx.stroke();

  const cupGrad = ctx.createLinearGradient(heroX + (14 * scale), y, heroX + (62 * scale), y);
  cupGrad.addColorStop(0, '#EF4444');
  cupGrad.addColorStop(0.55, '#B91C1C');
  cupGrad.addColorStop(1, '#7F1D1D');
  ctx.fillStyle = cupGrad;
  ctx.beginPath();
  ctx.moveTo(heroX + (14 * scale), y + (18 * scale));
  ctx.lineTo(heroX + (60 * scale), y + (18 * scale));
  ctx.lineTo(heroX + (52 * scale), y + (78 * scale));
  ctx.lineTo(heroX + (22 * scale), y + (78 * scale));
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  drawRoundRect(ctx, heroX + (10 * scale), y + (12 * scale), 54 * scale, 8 * scale, 4 * scale);
  ctx.fill();

  // Overflowing mound of buttered popcorn puffs
  const puffCoords = [
    [-46, 12, 9.5, '#F59E0B'], [-32, 2, 10.5, '#FDE047'], [-16, -2, 11.5, '#FBBF24'],
    [0, 3, 10, '#F59E0B'], [-50, 14, 8, '#FEF3C7'], [-38, 8, 9.5, '#FFFBEB'],
    [-24, 5, 10.5, '#FEF9C3'], [-8, 7, 10, '#FFFBEB'], [6, 12, 8.5, '#FEF3C7'],
    [-34, 15, 9, '#FDE68A'], [-18, 13, 9.5, '#FDE047'], [-4, 15, 8.5, '#FBBF24']
  ];
  for (const [dx, dy, r, fill] of puffCoords) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(heroX + (dx * scale), y + (dy * scale), r * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tapered 7-stripe cylindrical red & white popcorn bucket
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(heroX - (58 * scale), y + (18 * scale));
  ctx.lineTo(heroX + (20 * scale), y + (18 * scale));
  ctx.lineTo(heroX + (8 * scale), y + (80 * scale));
  ctx.lineTo(heroX - (46 * scale), y + (80 * scale));
  ctx.closePath();
  ctx.fill();

  const drawStripe = (x1, x2, x3, x4, col) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(heroX + (x1 * scale), y + (18 * scale));
    ctx.lineTo(heroX + (x2 * scale), y + (18 * scale));
    ctx.lineTo(heroX + (x3 * scale), y + (80 * scale));
    ctx.lineTo(heroX + (x4 * scale), y + (80 * scale));
    ctx.closePath();
    ctx.fill();
  };
  drawStripe(-58, -47, -39, -46, '#DC2626');
  drawStripe(-36, -24, -22, -32, '#DC2626');
  drawStripe(-14, -2, -6, -15, '#DC2626');
  drawStripe(8, 20, 8, 1, '#B91C1C');

  ctx.fillStyle = '#FFFFFF';
  drawRoundRect(ctx, heroX - (60 * scale), y + (14 * scale), 82 * scale, 7 * scale, 3.5 * scale);
  ctx.fill();
  ctx.restore();
  y += 116 * scale;

  // Bold italic "SCAN & ORDER" pill headline
  ctx.font = `italic 900 ${Math.round(46 * scale)}px "Plus Jakarta Sans", sans-serif`;
  const scanStr = 'SCAN & ';
  const orderStr = 'ORDER';
  const scanW = ctx.measureText(scanStr).width;
  const orderTextW = ctx.measureText(orderStr).width;
  const orderPillW = orderTextW + (38 * scale);
  const totalHeadW = scanW + orderPillW;
  const headStartX = (targetWidth - totalHeadW) / 2;

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(scanStr, headStartX, y);
  const pillStartX = headStartX + scanW;
  ctx.fillStyle = accent;
  drawRoundRect(ctx, pillStartX, y - (30 * scale), orderPillW, 60 * scale, 15 * scale);
  ctx.fill();
  ctx.fillStyle = '#090D16';
  ctx.textAlign = 'center';
  ctx.fillText(orderStr, pillStartX + (orderPillW / 2), y);

  y += 50 * scale;
  ctx.fillStyle = '#F8FAFC';
  ctx.font = `italic bold ${Math.round(22 * scale)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(currentTagline, targetWidth / 2, y, maxW);

  // Curved orange swoosh underline
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4.5 * scale;
  ctx.beginPath();
  ctx.moveTo((targetWidth / 2) - (90 * scale), y + (19 * scale));
  ctx.quadraticCurveTo((targetWidth / 2) + (55 * scale), y + (9 * scale), (targetWidth / 2) + (195 * scale), y + (16 * scale));
  ctx.stroke();
  ctx.restore();

  // Open 2-Column Split: L-Bracketed White QR Plaque w/ TQ Badge Left + Vertical White Rule + Illustrated Steps Right
  y += 54 * scale;
  const panelX = 52 * scale;
  const panelW = targetWidth - (104 * scale);
  const panelH = 445 * scale;

  const qrBoxSize = 350 * scale;
  const qrBoxX = panelX + (14 * scale);
  const qrBoxY = y + (18 * scale);

  // 4 Detached Orange L-Shaped Corner Brackets
  const bLen = 46 * scale;
  const bPad = 14 * scale;
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 7 * scale;
  ctx.lineCap = 'round';
  const bx1 = qrBoxX - bPad;
  const by1 = qrBoxY - bPad;
  const bx2 = qrBoxX + qrBoxSize + bPad;
  const by2 = qrBoxY + qrBoxSize + bPad;
  ctx.beginPath();
  ctx.moveTo(bx1, by1 + bLen); ctx.lineTo(bx1, by1); ctx.lineTo(bx1 + bLen, by1);
  ctx.moveTo(bx2 - bLen, by1); ctx.lineTo(bx2, by1); ctx.lineTo(bx2, by1 + bLen);
  ctx.moveTo(bx1, by2 - bLen); ctx.lineTo(bx1, by2); ctx.lineTo(bx1 + bLen, by2);
  ctx.moveTo(bx2 - bLen, by2); ctx.lineTo(bx2, by2); ctx.lineTo(bx2, by2 - bLen);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#FFFFFF';
  drawRoundRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 22 * scale);
  ctx.fill();

  const qrImg = await loadQrImageForCanvas(qrDataUrl);
  const qrPad = 20 * scale;
  ctx.drawImage(qrImg, qrBoxX + qrPad, qrBoxY + qrPad, qrBoxSize - (qrPad * 2), qrBoxSize - (qrPad * 2));
  await drawCanvasQrCenterBadge(ctx, qrBoxX + qrPad, qrBoxY + qrPad, qrBoxSize - (qrPad * 2), scale, spec, accent);

  // Crisp White Vertical Divider Line
  const divX = qrBoxX + qrBoxSize + (34 * scale);
  ctx.strokeStyle = 'rgba(255,255,255,0.68)';
  ctx.lineWidth = 2.8 * scale;
  ctx.beginPath();
  ctx.moveTo(divX, y + (22 * scale));
  ctx.lineTo(divX, y + panelH - (44 * scale));
  ctx.stroke();

  const stepTextX = divX + (26 * scale);
  const stepMaxW = panelX + panelW - stepTextX - (8 * scale);
  let stepY = y + (84 * scale);
  for (let idx = 0; idx < steps.length; idx++) {
    const st = steps[idx];
    const icX = stepTextX + (18 * scale);
    ctx.save();
    if (idx === 0) {
      // Popcorn icon
      ctx.fillStyle = '#DC2626';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2 * scale;
      drawRoundRect(ctx, icX - (11 * scale), stepY - (6 * scale), 22 * scale, 22 * scale, 3 * scale);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FDE68A';
      ctx.beginPath();
      ctx.arc(icX - (5 * scale), stepY - (9 * scale), 4.5 * scale, 0, Math.PI * 2);
      ctx.arc(icX + (3 * scale), stepY - (10 * scale), 5 * scale, 0, Math.PI * 2);
      ctx.fill();
    } else if (idx === 1) {
      // Shopping cart icon
      ctx.strokeStyle = accent;
      ctx.fillStyle = accent;
      ctx.lineWidth = 3 * scale;
      ctx.beginPath();
      ctx.moveTo(icX - (14 * scale), stepY - (10 * scale));
      ctx.lineTo(icX - (8 * scale), stepY - (10 * scale));
      ctx.lineTo(icX - (4 * scale), stepY + (6 * scale));
      ctx.lineTo(icX + (12 * scale), stepY + (6 * scale));
      ctx.lineTo(icX + (15 * scale), stepY - (4 * scale));
      ctx.lineTo(icX - (6 * scale), stepY - (4 * scale));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(icX - (2 * scale), stepY + (12 * scale), 3 * scale, 0, Math.PI * 2);
      ctx.arc(icX + (10 * scale), stepY + (12 * scale), 3 * scale, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Serving cloche icon w/ speed lines
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3 * scale;
      ctx.beginPath();
      ctx.arc(icX + (2 * scale), stepY + (6 * scale), 12 * scale, Math.PI, 0);
      ctx.moveTo(icX - (12 * scale), stepY + (8 * scale));
      ctx.lineTo(icX + (16 * scale), stepY + (8 * scale));
      ctx.moveTo(icX - (16 * scale), stepY - (2 * scale));
      ctx.lineTo(icX - (11 * scale), stepY - (2 * scale));
      ctx.moveTo(icX - (18 * scale), stepY + (3 * scale));
      ctx.lineTo(icX - (13 * scale), stepY + (3 * scale));
      ctx.stroke();
    }
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#F8FAFC';
    ctx.font = `bold ${Math.round(21 * scale)}px "Plus Jakarta Sans", sans-serif`;
    const sLines = wrapCanvasText(ctx, st.label, stepMaxW - (48 * scale)).slice(0, 2);
    let sy = sLines.length > 1 ? stepY - (11 * scale) : stepY;
    for (const sl of sLines) {
      ctx.fillText(sl, stepTextX + (48 * scale), sy, stepMaxW - (48 * scale));
      sy += 26 * scale;
    }
    stepY += 126 * scale;
  }

  // Staggered 3D velvet crimson theater seats along bottom edge
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const sx = (85 + (i * 195)) * scale;
    const backGrad = ctx.createLinearGradient(sx, targetHeight - (90 * scale), sx, targetHeight);
    backGrad.addColorStop(0, '#991B1B');
    backGrad.addColorStop(1, '#2A0508');
    ctx.fillStyle = backGrad;
    drawRoundRect(ctx, sx - (54 * scale), targetHeight - (82 * scale), 108 * scale, 90 * scale, 34 * scale);
    ctx.fill();
  }
  for (let i = 0; i < 6; i++) {
    const sx = (48 + (i * 138)) * scale;
    const isFarRight = i === 5;
    const topOffset = isFarRight ? (96 * scale) : (74 * scale);
    const seatGrad = ctx.createLinearGradient(sx, targetHeight - topOffset, sx, targetHeight);
    seatGrad.addColorStop(0, '#EF4444');
    seatGrad.addColorStop(0.4, '#B91C1C');
    seatGrad.addColorStop(1, '#2D0508');
    ctx.fillStyle = seatGrad;
    drawRoundRect(ctx, sx - (48 * scale), targetHeight - topOffset, 96 * scale, topOffset + (12 * scale), 32 * scale);
    ctx.fill();
  }
  ctx.restore();

  // Notched Orange Ticket-Stub Bottom Bar
  const ticketY = Math.min(y + panelH + (26 * scale), targetHeight - (186 * scale));
  const ticketW = Math.min(targetWidth - (100 * scale), 600 * scale);
  const ticketH = 82 * scale;
  const ticketX = (targetWidth - ticketW) / 2;
  const tGrad = ctx.createLinearGradient(ticketX, ticketY, ticketX, ticketY + ticketH);
  tGrad.addColorStop(0, '#FBBF24');
  tGrad.addColorStop(0.6, accent);
  tGrad.addColorStop(1, '#D97706');
  ctx.fillStyle = tGrad;
  drawRoundRect(ctx, ticketX, ticketY, ticketW, ticketH, 18 * scale);
  ctx.fill();

  // Ticket punch cutout notch on left edge
  ctx.fillStyle = '#091122';
  ctx.beginPath();
  ctx.arc(ticketX, ticketY + (ticketH / 2), 11 * scale, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  drawRoundRect(ctx, ticketX + (100 * scale), ticketY + (11 * scale), ticketW - (116 * scale), ticketH - (22 * scale), 12 * scale);
  ctx.fill();

  // Plush theater armchair silhouette on left of ticket stub
  const chX = ticketX + (52 * scale);
  const chY = ticketY + (ticketH / 2);
  ctx.fillStyle = '#090D16';
  drawRoundRect(ctx, chX - (13 * scale), chY - (18 * scale), 26 * scale, 22 * scale, 7 * scale);
  ctx.fill();
  drawRoundRect(ctx, chX - (21 * scale), chY - (4 * scale), 10 * scale, 18 * scale, 4 * scale);
  ctx.fill();
  drawRoundRect(ctx, chX + (11 * scale), chY - (4 * scale), 10 * scale, 18 * scale, 4 * scale);
  ctx.fill();
  drawRoundRect(ctx, chX - (18 * scale), chY + (2 * scale), 36 * scale, 14 * scale, 4 * scale);
  ctx.fill();
  ctx.fillRect(chX - (15 * scale), chY + (14 * scale), 6 * scale, 5 * scale);
  ctx.fillRect(chX + (9 * scale), chY + (14 * scale), 6 * scale, 5 * scale);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#090D16';
  ctx.font = `900 ${Math.round(28 * scale)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(badgeLabel, ticketX + (100 * scale) + ((ticketW - (116 * scale)) / 2), ticketY + (ticketH / 2), ticketW - (134 * scale));

  if (showWatermark) {
    drawCanvasFooterBrandMark(ctx, targetWidth / 2, targetHeight - (54 * scale), scale, {
      textColor: '#F8FAFC',
      brandLight: '#22C55E',
      brandAmber: '#FFCA0A',
      fontSize: 15 * scale
    });
  }

  drawCanvasFrameBorders(ctx, targetWidth, targetHeight, scale, { ...theme, cardBorder: '#FFFFFF', innerBorder: theme.innerBorder }, 'acrylic', { ...frame, hasInnerFrame: false });
}

/**
 * Draws a high-resolution 300 DPI standee card on HTML5 Canvas matching live preview & A4 print.
 */
export async function renderStandeeToCanvas(canvas, {
  space = {},
  restaurant = {},
  themeId = 'emerald',
  frameStyle = 'acrylic',
  qrDataUrl = '',
  targetWidth = 1200,
  targetHeight = 1650,
  showReassurance = true,
  qrLogoMode = 'auto'
} = {}) {
  const spec = resolveStandeeSpec({ space, restaurant, themeId, frameStyle, showReassurance, qrLogoMode });
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const scale = targetWidth / 800;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (typeof document !== 'undefined' && document.fonts?.ready && document.fonts.status !== 'loaded') {
    try {
      await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 80))]);
    } catch (_) { }
  }

  if (spec.isCinema) {
    await renderCinemaStandeeCanvas(canvas, ctx, spec, qrDataUrl, targetWidth, targetHeight, scale);
    return;
  }

  const {
    theme,
    frame,
    isHotel,
    currentName,
    currentTagline,
    badgeLabel,
    scanPillText,
    instructionEn,
    subtitleEn,
    instructionHi,
    steps,
    addressText,
    phoneText,
    showWatermark
  } = spec;

  const hasClip = typeof ctx.clip === 'function';
  if (hasClip) {
    if (typeof ctx.clearRect === 'function') {
      ctx.clearRect(0, 0, targetWidth, targetHeight);
    }
    ctx.save();
    drawRoundRect(ctx, 0, 0, targetWidth, targetHeight, resolveCanvasCornerRadius(frameStyle, scale));
    ctx.clip();
  }

  drawCanvasFrameBase(ctx, targetWidth, targetHeight, scale, theme, frameStyle, frame);

  const maxSafeTextWidth = targetWidth - (170 * scale);
  let targetFontSize = currentName.length > 42 ? Math.round(30 * scale) : currentName.length > 22 ? Math.round(44 * scale) : Math.round(46 * scale);
  let titleFontSize = targetFontSize;
  const minTitleFontSize = Math.round(24 * scale);
  let titleLines = [];

  while (titleFontSize >= minTitleFontSize) {
    ctx.font = `bold ${titleFontSize}px "Playfair Display", Georgia, serif`;
    titleLines = wrapCanvasText(ctx, currentName, maxSafeTextWidth);
    const allFit = titleLines.every(l => ctx.measureText(l).width <= maxSafeTextWidth);
    const lineCountOk = currentName.length <= 42 ? (titleLines.length <= 2) : (titleLines.length <= 3);
    if (allFit && lineCountOk) break;
    titleFontSize -= 1;
  }
  const titleLineHeight = Math.round(titleFontSize * 1.22);

  const taglineFontSize = 17 * scale;
  ctx.font = `bold ${taglineFontSize}px "Plus Jakarta Sans", sans-serif`;
  const taglineLines = wrapCanvasText(ctx, currentTagline.toUpperCase(), maxSafeTextWidth).slice(0, 2);
  const taglineLineHeight = Math.round(22 * scale);

  const contactText = [addressText, phoneText].filter(Boolean).join('  |  ');
  const contactFontSize = 14.5 * scale;
  ctx.font = `bold ${contactFontSize}px "Plus Jakarta Sans", sans-serif`;
  const contactLines = wrapCanvasText(ctx, contactText, maxSafeTextWidth).slice(0, 3);
  const contactLineHeight = Math.round(19 * scale);

  const ribbonHeight = 84 * scale;
  const badgeHeight = 40 * scale;
  const pillHeight = 32 * scale;
  const isDenseLayout = titleLines.length >= 2 || taglineLines.length >= 2 || contactLines.length >= 2;
  const qrBoxSize = isDenseLayout ? (356 * scale) : (410 * scale);
  const qrImgSize = qrBoxSize - (58 * scale);

  let curY = 48 * scale;

  // Space badge
  const badgeText = `✦ ${badgeLabel} ✦`;
  let badgeFontSize = 20 * scale;
  ctx.font = `bold ${badgeFontSize}px "Plus Jakarta Sans", sans-serif`;
  let measuredBadgeW = ctx.measureText(badgeText).width + (48 * scale);
  while (measuredBadgeW > maxSafeTextWidth && badgeFontSize > 12 * scale) {
    badgeFontSize -= 0.5 * scale;
    ctx.font = `bold ${badgeFontSize}px "Plus Jakarta Sans", sans-serif`;
    measuredBadgeW = ctx.measureText(badgeText).width + (48 * scale);
  }
  const badgeWidth = Math.min(measuredBadgeW, maxSafeTextWidth);
  const badgeX = (targetWidth - badgeWidth) / 2;

  ctx.fillStyle = theme.badgeBg;
  drawRoundRect(ctx, badgeX, curY, badgeWidth, badgeHeight, 20 * scale);
  ctx.fill();
  ctx.strokeStyle = theme.badgeBorder;
  ctx.lineWidth = 2.5 * scale;
  ctx.stroke();
  ctx.fillStyle = theme.badgeText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, targetWidth / 2, curY + (badgeHeight / 2), badgeWidth - (20 * scale));
  curY += badgeHeight + (18 * scale);

  drawCanvasLeafCornersAndLotus(ctx, targetWidth, scale, theme.cardBorder, null, isHotel, Boolean(theme.isDark), true);

  // Title (full-width centered at top so even long Hotel/Restaurant names never squeeze)
  ctx.fillStyle = theme.titleColor;
  ctx.font = `bold ${titleFontSize}px "Playfair Display", Georgia, serif`;
  for (let i = 0; i < titleLines.length; i++) {
    ctx.fillText(titleLines[i], targetWidth / 2, curY + (i * titleLineHeight) + (titleLineHeight / 2));
  }
  curY += (titleLines.length * titleLineHeight) + (14 * scale);

  // Fading gold hairline rules + Outlined Lotus Crest below Title (with clear descender breathing room)
  const lotusCenterY = curY + (16 * scale);
  const lotusRuleY = curY + (17 * scale);
  ctx.strokeStyle = theme.dividerColor;
  ctx.lineWidth = 1.8 * scale;
  ctx.beginPath();
  ctx.moveTo(110 * scale, lotusRuleY);
  ctx.lineTo((targetWidth / 2) - (40 * scale), lotusRuleY);
  ctx.moveTo((targetWidth / 2) + (40 * scale), lotusRuleY);
  ctx.lineTo(targetWidth - (110 * scale), lotusRuleY);
  ctx.stroke();
  drawCanvasLeafCornersAndLotus(ctx, targetWidth, scale, theme.cardBorder, lotusCenterY, isHotel, Boolean(theme.isDark), false);
  curY += 36 * scale;

  // Tagline (with flanking small green leaves when single-line)
  ctx.fillStyle = theme.subtitleColor;
  ctx.font = `bold ${taglineFontSize}px "Plus Jakarta Sans", sans-serif`;
  for (let i = 0; i < taglineLines.length; i++) {
    ctx.fillText(taglineLines[i], targetWidth / 2, curY + (i * taglineLineHeight) + (taglineLineHeight / 2));
  }
  if (taglineLines.length === 1) {
    const tagW = Math.min(maxSafeTextWidth, ctx.measureText(taglineLines[0]).width);
    const leafY = curY + (taglineLineHeight / 2);
    const drawSmallTagLeaf = (cxLeaf, mirror) => {
      const lx = (dx) => cxLeaf + ((mirror ? -dx : dx) * scale);
      const ly = (dy) => leafY + (dy * scale);
      ctx.save();
      ctx.fillStyle = theme.isDark ? theme.accentColor : '#4B7F23';
      ctx.strokeStyle = theme.isDark ? theme.subtitleColor : '#2B5114';
      ctx.lineWidth = 1.1 * scale;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(lx(-7.2), ly(5.6));
      ctx.bezierCurveTo(lx(-6.4), ly(-2.6), lx(0.2), ly(-5.8), lx(8.2), ly(-5.8));
      ctx.bezierCurveTo(lx(6.6), ly(1.6), lx(1.2), ly(6.2), lx(-5.6), ly(6.0));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Open stem wedge notch carving partway up midrib
      ctx.fillStyle = theme.cardBg;
      ctx.beginPath();
      ctx.moveTo(lx(-7.8), ly(6.2));
      ctx.lineTo(lx(3.4), ly(-2.4));
      ctx.lineTo(lx(-4.8), ly(6.4));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    const leftLeafX = (targetWidth / 2) - (tagW / 2) - (16 * scale);
    const rightLeafX = (targetWidth / 2) + (tagW / 2) + (16 * scale);
    if (leftLeafX > 60 * scale) {
      drawSmallTagLeaf(leftLeafX, true);
      drawSmallTagLeaf(rightLeafX, false);
    }
  }
  curY += (taglineLines.length * taglineLineHeight) + (16 * scale);

  const qrImg = await loadQrImageForCanvas(qrDataUrl);

  if (isHotel) {
    // Hotel: QR Plaque w/ overlapping IN-ROOM DINING pill FIRST -> Tilted Smartphone icon + Instructions below
    const qrBoxX = (targetWidth - qrBoxSize) / 2;
    const qrBoxY = curY + (12 * scale);
    ctx.fillStyle = theme.qrBoxBg;
    drawRoundRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 24 * scale);
    ctx.fill();
    ctx.strokeStyle = theme.qrBoxBorder;
    ctx.lineWidth = 3.5 * scale;
    ctx.stroke();

    const qrX = (targetWidth - qrImgSize) / 2;
    const qrY = qrBoxY + ((qrBoxSize - qrImgSize) / 2) + (6 * scale);
    ctx.drawImage(qrImg, qrX, qrY, qrImgSize, qrImgSize);
    await drawCanvasQrCenterBadge(ctx, qrX, qrY, qrImgSize, scale, spec, theme.cardBorder || '#D4AF37');

    ctx.font = `bold ${14.5 * scale}px "Plus Jakarta Sans", sans-serif`;
    const pillW = Math.min(maxSafeTextWidth, ctx.measureText(scanPillText).width + (40 * scale));
    const pillX = (targetWidth - pillW) / 2;
    const pillY = qrBoxY - (pillHeight / 2);
    ctx.fillStyle = theme.pillBg;
    drawRoundRect(ctx, pillX, pillY, pillW, pillHeight, 16 * scale);
    ctx.fill();
    ctx.strokeStyle = theme.pillBorder;
    ctx.lineWidth = 2.5 * scale;
    ctx.stroke();
    ctx.fillStyle = theme.pillText;
    ctx.fillText(scanPillText, targetWidth / 2, pillY + (pillHeight / 2), pillW - (16 * scale));

    curY = qrBoxY + qrBoxSize + (20 * scale);

    // Measure CTA text block + phone together so group is cleanly centered horizontally
    ctx.font = `900 ${30 * scale}px "Plus Jakarta Sans", sans-serif`;
    const enW = Math.min(maxSafeTextWidth - (70 * scale), ctx.measureText(instructionEn).width);
    ctx.font = `italic 600 ${16 * scale}px Georgia, serif`;
    const subW = subtitleEn ? Math.min(maxSafeTextWidth - (70 * scale), ctx.measureText(subtitleEn).width) : 0;
    const textColW = Math.max(enW, subW);
    const phoneW = 30 * scale;
    const phoneH = 42 * scale;
    const groupGap = 14 * scale;
    const groupTotalW = phoneW + groupGap + textColW;
    const groupStartX = (targetWidth - groupTotalW) / 2;
    const textStartX = groupStartX + phoneW + groupGap;

    // Tilted (-8 deg) Golden Smartphone Icon with Screen + Home Dot
    ctx.save();
    const phoneCx = groupStartX + (phoneW / 2);
    const phoneCy = curY + (22 * scale);
    const hasCtm = typeof ctx.translate === 'function' && typeof ctx.rotate === 'function';
    if (hasCtm) {
      ctx.translate(phoneCx, phoneCy);
      ctx.rotate(-8 * (Math.PI / 180));
    }
    const px0 = hasCtm ? (-phoneW / 2) : (phoneCx - (phoneW / 2));
    const py0 = hasCtm ? (-phoneH / 2) : (phoneCy - (phoneH / 2));
    const pCx = hasCtm ? 0 : phoneCx;
    const pBy = hasCtm ? ((phoneH / 2) - (4.5 * scale)) : (phoneCy + (phoneH / 2) - (4.5 * scale));

    ctx.fillStyle = '#FFFDF8';
    drawRoundRect(ctx, px0, py0, phoneW, phoneH, 5 * scale);
    ctx.fill();
    ctx.strokeStyle = theme.cardBorder;
    ctx.lineWidth = 2.6 * scale;
    ctx.stroke();

    ctx.fillStyle = theme.stepBg;
    drawRoundRect(ctx, px0 + (4 * scale), py0 + (5.5 * scale), phoneW - (8 * scale), phoneH - (14.5 * scale), 2 * scale);
    ctx.fill();
    ctx.strokeStyle = theme.dividerColor;
    ctx.lineWidth = 1.1 * scale;
    ctx.stroke();

    ctx.fillStyle = theme.cardBorder;
    ctx.beginPath();
    ctx.arc(pCx, pBy, 2 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // SCAN TO ORDER + italic subtitleEn + right-aligned gold swoosh + instructionHi
    ctx.save();
    ctx.textAlign = 'left';
    ctx.fillStyle = theme.instructionEn;
    ctx.font = `900 ${29 * scale}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(instructionEn, textStartX, curY + (11 * scale), maxSafeTextWidth - (68 * scale));

    if (subtitleEn) {
      ctx.fillStyle = theme.subtitleColor;
      ctx.font = `italic 600 ${16.5 * scale}px Georgia, serif`;
      ctx.fillText(subtitleEn, textStartX, curY + (39 * scale), maxSafeTextWidth - (68 * scale));
    }

    const swooshEnd = textStartX + Math.min(textColW + (8 * scale), maxSafeTextWidth - (68 * scale));
    const swooshStart = Math.max(textStartX + (textColW * 0.25), swooshEnd - (135 * scale));
    const swooshY = curY + (51 * scale);
    ctx.strokeStyle = theme.cardBorder;
    ctx.lineWidth = 3 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(swooshStart, swooshY + (2 * scale));
    ctx.quadraticCurveTo((swooshStart + swooshEnd) / 2, swooshY - (3 * scale), swooshEnd, swooshY + (1 * scale));
    ctx.stroke();
    ctx.restore();

    curY += 66 * scale;
  } else {
    // Dining / Counter: Prominent Pill Bar & Hindi line ABOVE QR -> Clean QR Plaque -> En CTA
    ctx.font = `900 ${16 * scale}px "Plus Jakarta Sans", sans-serif`;
    const pillW = Math.min(maxSafeTextWidth, ctx.measureText(scanPillText).width + (54 * scale));
    const pillX = (targetWidth - pillW) / 2;
    ctx.fillStyle = theme.pillBg;
    drawRoundRect(ctx, pillX, curY, pillW, 38 * scale, 19 * scale);
    ctx.fill();
    ctx.strokeStyle = theme.pillBorder;
    ctx.lineWidth = 2.5 * scale;
    ctx.stroke();
    ctx.fillStyle = theme.pillText;
    ctx.fillText(scanPillText, targetWidth / 2, curY + (19 * scale), pillW - (18 * scale));
    curY += 48 * scale;

    ctx.fillStyle = theme.instructionHi;
    ctx.font = `bold ${17.5 * scale}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(instructionHi, targetWidth / 2, curY + (8 * scale), maxSafeTextWidth);
    curY += 26 * scale;

    const qrBoxX = (targetWidth - qrBoxSize) / 2;
    const qrBoxY = curY;
    ctx.fillStyle = theme.qrBoxBg;
    drawRoundRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 24 * scale);
    ctx.fill();
    ctx.strokeStyle = theme.qrBoxBorder;
    ctx.lineWidth = 3.5 * scale;
    ctx.stroke();

    const qrX = (targetWidth - qrImgSize) / 2;
    const qrY = qrBoxY + ((qrBoxSize - qrImgSize) / 2);
    ctx.drawImage(qrImg, qrX, qrY, qrImgSize, qrImgSize);
    await drawCanvasQrCenterBadge(ctx, qrX, qrY, qrImgSize, scale, spec, theme.cardBorder || '#D4AF37');
    curY = qrBoxY + qrBoxSize + (22 * scale);

    ctx.fillStyle = theme.instructionEn;
    ctx.font = `bold ${21 * scale}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(instructionEn, targetWidth / 2, curY + (10 * scale), maxSafeTextWidth);
    curY += 28 * scale;
  }

  // 3 Illustrated Circular Halo Steps + Cream Pills matching Print & Live Preview
  const colW = 216 * scale;
  const gapW = 16 * scale;
  const rowTotalW = (steps.length * colW) + ((steps.length - 1) * gapW);
  const startX = (targetWidth - rowTotalW) / 2;
  const haloR = 23 * scale;
  const haloY = curY + haloR;
  const pillBoxY = curY + (51 * scale);
  const pillBoxH = 33 * scale;

  for (let idx = 0; idx < steps.length; idx++) {
    const st = steps[idx];
    const cx = startX + (idx * (colW + gapW)) + (colW / 2);

    // Circular halo icon
    ctx.save();
    ctx.fillStyle = theme.stepBg;
    ctx.strokeStyle = theme.stepBorder;
    ctx.lineWidth = 2.2 * scale;
    ctx.beginPath();
    ctx.arc(cx, haloY, haloR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = theme.titleColor;
    ctx.lineWidth = 2.4 * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (st.icon === 'camera') {
      drawRoundRect(ctx, cx - (11.5 * scale), haloY - (6.5 * scale), 23 * scale, 15.5 * scale, 3 * scale);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - (5.5 * scale), haloY - (6.5 * scale));
      ctx.lineTo(cx - (3.5 * scale), haloY - (9.8 * scale));
      ctx.lineTo(cx + (3.5 * scale), haloY - (9.8 * scale));
      ctx.lineTo(cx + (5.5 * scale), haloY - (6.5 * scale));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, haloY + (1.5 * scale), 4.2 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = theme.accentColor;
      ctx.beginPath();
      ctx.arc(cx - (7 * scale), haloY - (2.8 * scale), 1.1 * scale, 0, Math.PI * 2);
      ctx.arc(cx + (7 * scale), haloY - (2.8 * scale), 1.1 * scale, 0, Math.PI * 2);
      ctx.fill();
    } else if (st.icon === 'qr') {
      const b = 9.5 * scale;
      const len = 4.6 * scale;
      ctx.beginPath();
      // 4 crisp corner brackets
      ctx.moveTo(cx - b, haloY - b + len); ctx.lineTo(cx - b, haloY - b); ctx.lineTo(cx - b + len, haloY - b);
      ctx.moveTo(cx + b - len, haloY - b); ctx.lineTo(cx + b, haloY - b); ctx.lineTo(cx + b, haloY - b + len);
      ctx.moveTo(cx + b, haloY + b - len); ctx.lineTo(cx + b, haloY + b); ctx.lineTo(cx + b - len, haloY + b);
      ctx.moveTo(cx - b + len, haloY + b); ctx.lineTo(cx - b, haloY + b); ctx.lineTo(cx - b, haloY + b - len);
      ctx.stroke();
      ctx.fillStyle = `${theme.cardBorder}44`;
      ctx.strokeStyle = theme.cardBorder;
      ctx.lineWidth = 1.6 * scale;
      drawRoundRect(ctx, cx - (5 * scale), haloY - (5 * scale), 10 * scale, 10 * scale, 2 * scale);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(cx - (1 * scale), haloY + (6 * scale), 9.5 * scale, Math.PI, 0);
      ctx.moveTo(cx - (12.5 * scale), haloY + (7.5 * scale));
      ctx.lineTo(cx + (10.5 * scale), haloY + (7.5 * scale));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - (1 * scale), haloY - (5.2 * scale), 1.6 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = theme.cardBorder;
      ctx.lineWidth = 1.7 * scale;
      ctx.beginPath();
      ctx.arc(cx - (1 * scale), haloY + (6 * scale), 6.2 * scale, Math.PI * 1.12, Math.PI * 1.42);
      ctx.stroke();
      // Subtle steam wisps
      ctx.strokeStyle = theme.titleColor;
      ctx.lineWidth = 1.5 * scale;
      for (const sx of [6.5, 9.5, 12.2]) {
        ctx.beginPath();
        ctx.moveTo(cx + (sx * scale), haloY - (4.5 * scale));
        ctx.quadraticCurveTo(cx + ((sx + 1) * scale), haloY - (6.8 * scale), cx + (sx * scale), haloY - (9.2 * scale));
        ctx.stroke();
      }
    }
    ctx.restore();

    // Label pill below icon
    const lPillW = colW - (4 * scale);
    const lPillX = cx - (lPillW / 2);
    ctx.fillStyle = theme.stepBg;
    drawRoundRect(ctx, lPillX, pillBoxY, lPillW, pillBoxH, 16.5 * scale);
    ctx.fill();
    ctx.strokeStyle = theme.stepBorder;
    ctx.lineWidth = 1.6 * scale;
    ctx.stroke();

    ctx.fillStyle = theme.stepText;
    ctx.font = `bold ${17.5 * scale}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(st.label, cx, pillBoxY + (pillBoxH / 2), lPillW - (12 * scale));

    if (idx < steps.length - 1) {
      const arrX = startX + (idx * (colW + gapW)) + colW + (gapW / 2);
      ctx.save();
      ctx.strokeStyle = theme.cardBorder;
      ctx.lineWidth = 2.1 * scale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(arrX - (7.5 * scale), haloY);
      ctx.lineTo(arrX + (6.5 * scale), haloY);
      ctx.moveTo(arrX + (2.5 * scale), haloY - (4 * scale));
      ctx.lineTo(arrX + (7 * scale), haloY);
      ctx.lineTo(arrX + (2.5 * scale), haloY + (4 * scale));
      ctx.stroke();
      ctx.restore();
    }
  }
  curY += 91 * scale;

  if (spec.showReassurance) {
    const rText = 'Instant Digital Menu • No App Required';
    const rFontSize = 17.5 * scale;
    ctx.font = `bold ${rFontSize}px "Plus Jakarta Sans", sans-serif`;
    const rTextW = Math.min(maxSafeTextWidth - (46 * scale), ctx.measureText(rText).width);
    const rPillW = rTextW + (46 * scale);
    const rPillH = 32 * scale;
    const rPillX = (targetWidth - rPillW) / 2;
    const rPillY = curY;

    ctx.fillStyle = theme.isDark ? theme.stepBg : '#EAF4E8';
    drawRoundRect(ctx, rPillX, rPillY, rPillW, rPillH, 16 * scale);
    ctx.fill();
    ctx.strokeStyle = theme.isDark ? theme.stepBorder : '#CBE3C7';
    ctx.lineWidth = 1.6 * scale;
    ctx.stroke();

    // Vector lightning bolt inside pill
    const bx = rPillX + (18 * scale);
    const by = rPillY + (rPillH / 2);
    ctx.fillStyle = theme.cardBorder;
    ctx.beginPath();
    ctx.moveTo(bx + (2 * scale), by - (8.5 * scale));
    ctx.lineTo(bx - (5 * scale), by + (1 * scale));
    ctx.lineTo(bx, by + (1 * scale));
    ctx.lineTo(bx - (2 * scale), by + (8.5 * scale));
    ctx.lineTo(bx + (5 * scale), by - (1 * scale));
    ctx.lineTo(bx, by - (1 * scale));
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = theme.titleColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(rText, (targetWidth / 2) + (8 * scale), rPillY + (rPillH / 2), rPillW - (34 * scale));
    curY += 38 * scale;
  }

  // Footer contact guaranteed strictly above ribbon boundary
  const ribTopEdge = targetHeight - ribbonHeight;
  if (addressText || phoneText) {
    const canTwoColHotel = isHotel && addressText && phoneText;
    let addrLinesTwoCol = [];
    if (canTwoColHotel) {
      ctx.font = `bold ${15.5 * scale}px "Plus Jakarta Sans", sans-serif`;
      addrLinesTwoCol = wrapCanvasText(ctx, addressText, 365 * scale);
    }

    if (canTwoColHotel && addrLinesTwoCol.length <= 2) {
      const contactBlockH = Math.max(46 * scale, (addrLinesTwoCol.length * 20 * scale) + (18 * scale));
      const idealStart = ribTopEdge - contactBlockH - (8 * scale);
      const footerStartY = Math.min(Math.max(curY + (6 * scale), idealStart), ribTopEdge - contactBlockH);

      ctx.strokeStyle = `${theme.cardBorder}88`;
      ctx.lineWidth = 1.6 * scale;
      ctx.beginPath();
      ctx.moveTo(74 * scale, footerStartY);
      ctx.lineTo(targetWidth - (74 * scale), footerStartY);
      ctx.stroke();

      const rowCenterY = footerStartY + (contactBlockH / 2) + (4 * scale);
      const sepX = (targetWidth * 0.62);

      // Vertical gold separator
      ctx.strokeStyle = `${theme.cardBorder}99`;
      ctx.lineWidth = 1.5 * scale;
      ctx.beginPath();
      ctx.moveTo(sepX, footerStartY + (11 * scale));
      ctx.lineTo(sepX, footerStartY + contactBlockH - (4 * scale));
      ctx.stroke();

      // Left column: gold map pin + wrapped address
      const pinX = 88 * scale;
      ctx.save();
      ctx.strokeStyle = theme.cardBorder;
      ctx.lineWidth = 2.2 * scale;
      ctx.beginPath();
      ctx.arc(pinX, rowCenterY - (3 * scale), 6 * scale, Math.PI, 0, false);
      ctx.lineTo(pinX, rowCenterY + (7.5 * scale));
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pinX, rowCenterY - (3 * scale), 2.2 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.fillStyle = theme.isDark ? '#CBD5E1' : '#334155';
      ctx.font = `bold ${15.5 * scale}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'left';
      const firstLineY = addrLinesTwoCol.length === 1 ? rowCenterY : (rowCenterY - (10 * scale));
      for (let i = 0; i < addrLinesTwoCol.length; i++) {
        ctx.fillText(addrLinesTwoCol[i], pinX + (16 * scale), firstLineY + (i * 20 * scale), sepX - pinX - (26 * scale));
      }

      // Right column: gold handset icon + stacked "Phone:" over bold number
      const phX = sepX + (26 * scale);
      ctx.strokeStyle = theme.cardBorder;
      ctx.lineWidth = 2.2 * scale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(phX - (5 * scale), rowCenterY - (6 * scale));
      ctx.quadraticCurveTo(phX - (7 * scale), rowCenterY + (1 * scale), phX + (4 * scale), rowCenterY + (7 * scale));
      ctx.lineTo(phX + (7 * scale), rowCenterY + (4 * scale));
      ctx.lineTo(phX + (3.5 * scale), rowCenterY + (1.5 * scale));
      ctx.lineTo(phX + (1 * scale), rowCenterY + (3 * scale));
      ctx.quadraticCurveTo(phX - (2 * scale), rowCenterY, phX - (1.5 * scale), rowCenterY - (3 * scale));
      ctx.lineTo(phX - (3 * scale), rowCenterY - (6 * scale));
      ctx.closePath();
      ctx.stroke();

      const rawDigits = phoneText.replace(/^Phone:\s*/i, '');
      ctx.fillStyle = theme.isDark ? '#94A3B8' : '#475569';
      ctx.font = `600 ${13.5 * scale}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText('Phone:', phX + (17 * scale), rowCenterY - (9 * scale));
      ctx.fillStyle = theme.titleColor;
      ctx.font = `900 ${17 * scale}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(rawDigits, phX + (17 * scale), rowCenterY + (9.5 * scale), targetWidth - (phX + (90 * scale)));
      ctx.restore();
    } else if (contactLines.length > 0) {
      const contactBlockH = (contactLines.length * contactLineHeight) + (22 * scale);
      const idealStart = ribTopEdge - contactBlockH - (6 * scale);
      const footerStartY = Math.min(Math.max(curY + (6 * scale), idealStart), ribTopEdge - contactBlockH);

      ctx.strokeStyle = theme.isDark ? 'rgba(255, 255, 255, 0.14)' : `${theme.cardBorder}77`;
      ctx.lineWidth = 1.5 * scale;
      ctx.beginPath();
      ctx.moveTo(90 * scale, footerStartY);
      ctx.lineTo(targetWidth - (90 * scale), footerStartY);
      ctx.stroke();

      ctx.fillStyle = theme.isDark ? '#CBD5E1' : '#475569';
      ctx.font = `bold ${contactFontSize}px "Plus Jakarta Sans", sans-serif`;
      let cy = footerStartY + (16 * scale);
      for (const cLine of contactLines) {
        ctx.fillText(cLine, targetWidth / 2, cy, maxSafeTextWidth);
        cy += contactLineHeight;
      }
    }
  }

  // Sweeping Metallic-Gold Corner Wings + Curved Emerald Arch Footer (always rendered on Dining/Hotel)
  const ribMet = resolveMetallicStops(theme.ribbonAccent, theme.accentColor);
  const ribHeight = 84 * scale;
  const ribY = targetHeight - ribHeight;
  const wx = (u) => (u / 360) * targetWidth;
  const wy = (v) => ribY + ((v / 56) * ribHeight);

  ctx.save();
  // 1. Back metallic gold wing base
  const wingGrad = ctx.createLinearGradient(0, ribY, targetWidth, ribY);
  wingGrad.addColorStop(0, ribMet.bright);
  wingGrad.addColorStop(0.24, ribMet.deep);
  wingGrad.addColorStop(0.5, ribMet.mid);
  wingGrad.addColorStop(0.76, ribMet.deep);
  wingGrad.addColorStop(1, ribMet.bright);

  ctx.beginPath();
  ctx.moveTo(wx(0), wy(3));
  ctx.bezierCurveTo(wx(46), wy(32), wx(108), wy(35), wx(180), wy(22));
  ctx.bezierCurveTo(wx(252), wy(35), wx(314), wy(32), wx(360), wy(3));
  ctx.lineTo(targetWidth, targetHeight);
  ctx.lineTo(0, targetHeight);
  ctx.closePath();
  ctx.fillStyle = wingGrad;
  ctx.fill();

  // 2. Folded shadow wings + luminous champagne silk specular sweeps (left & right)
  ctx.fillStyle = ribMet.deep;
  ctx.globalAlpha = 0.34;
  ctx.beginPath();
  ctx.moveTo(wx(0), wy(23));
  ctx.bezierCurveTo(wx(36), wy(37), wx(74), wy(39), wx(118), wy(28));
  ctx.lineTo(wx(118), wy(48));
  ctx.lineTo(0, wy(48));
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(wx(360), wy(23));
  ctx.bezierCurveTo(wx(324), wy(37), wx(286), wy(39), wx(242), wy(28));
  ctx.lineTo(wx(242), wy(48));
  ctx.lineTo(targetWidth, wy(48));
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = ribMet.light;
  ctx.globalAlpha = 0.58;
  ctx.beginPath();
  ctx.moveTo(wx(0), wy(3));
  ctx.bezierCurveTo(wx(24), wy(25), wx(58), wy(36), wx(106), wy(30));
  ctx.bezierCurveTo(wx(62), wy(40), wx(24), wy(38), wx(0), wy(24));
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(wx(360), wy(3));
  ctx.bezierCurveTo(wx(336), wy(25), wx(302), wy(36), wx(254), wy(30));
  ctx.bezierCurveTo(wx(298), wy(40), wx(336), wy(38), wx(360), wy(24));
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // 3. Center deep emerald arch
  const archGrad = ctx.createRadialGradient(targetWidth / 2, wy(22), 10 * scale, targetWidth / 2, wy(36), targetWidth * 0.55);
  archGrad.addColorStop(0, theme.pillBg || theme.ribbonBg);
  archGrad.addColorStop(1, theme.ribbonBg);
  ctx.beginPath();
  ctx.moveTo(wx(0), wy(39));
  ctx.bezierCurveTo(wx(58), wy(35), wx(114), wy(12), wx(180), wy(12));
  ctx.bezierCurveTo(wx(246), wy(12), wx(302), wy(35), wx(360), wy(39));
  ctx.lineTo(targetWidth, targetHeight);
  ctx.lineTo(0, targetHeight);
  ctx.closePath();
  ctx.fillStyle = archGrad;
  ctx.fill();

  // 4. Crisp metallic rim along arch
  const trimGrad = ctx.createLinearGradient(0, ribY, targetWidth, ribY);
  trimGrad.addColorStop(0, ribMet.mid);
  trimGrad.addColorStop(0.5, ribMet.rimCenter);
  trimGrad.addColorStop(1, ribMet.mid);
  ctx.beginPath();
  ctx.moveTo(wx(0), wy(39));
  ctx.bezierCurveTo(wx(58), wy(35), wx(114), wy(12), wx(180), wy(12));
  ctx.bezierCurveTo(wx(246), wy(12), wx(302), wy(35), wx(360), wy(39));
  ctx.strokeStyle = trimGrad;
  ctx.lineWidth = 3.6 * scale;
  ctx.stroke();
  ctx.restore();

  if (showWatermark) {
    drawCanvasFooterBrandMark(ctx, targetWidth / 2, wy(36), scale, {
      textColor: theme.ribbonText,
      brandLight: '#22C55E',
      brandAmber: '#FFCA0A',
      fontSize: 18 * scale
    });
  } else {
    ctx.fillStyle = theme.ribbonAccent;
    ctx.font = `bold ${16.5 * scale}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✦  THANK YOU • VISIT AGAIN  ✦', targetWidth / 2, wy(36));
  }

  if (hasClip) {
    ctx.restore();
  }

  // Paint outer & inner card borders cleanly (frame sits outside wave)
  drawCanvasFrameBorders(ctx, targetWidth, targetHeight, scale, theme, frameStyle, { ...frame, hasInnerFrame: false });
}

function traceSimpleSvgPath(ctx, d, ix, iy) {
  const tokens = d.trim().split(/\s+/);
  let i = 0;
  ctx.beginPath();
  while (i < tokens.length) {
    const cmd = tokens[i++];
    if (cmd === 'M') {
      ctx.moveTo(ix(Number(tokens[i++])), iy(Number(tokens[i++])));
    } else if (cmd === 'L') {
      ctx.lineTo(ix(Number(tokens[i++])), iy(Number(tokens[i++])));
    } else if (cmd === 'C') {
      ctx.bezierCurveTo(
        ix(Number(tokens[i++])), iy(Number(tokens[i++])),
        ix(Number(tokens[i++])), iy(Number(tokens[i++])),
        ix(Number(tokens[i++])), iy(Number(tokens[i++]))
      );
    } else if (cmd === 'Z') {
      ctx.closePath();
    }
  }
}

export function drawCanvasTqMark(ctx, boxX, boxY, boxW, boxH, {
  withPill = true,
  pillRadius = 6,
  pillBg = '#FFFFFF',
  pillBorder = 'rgba(15, 23, 42, 0.14)',
  pillBorderWidth = 1,
  padXRatio = 0.07,
  padYRatio = 0.09
} = {}) {
  const m = STANDEE_SVG_ART.tqMark;
  ctx.save();
  if (withPill) {
    ctx.fillStyle = pillBg;
    drawRoundRect(ctx, boxX, boxY, boxW, boxH, pillRadius);
    ctx.fill();
    if (pillBorder && pillBorderWidth > 0) {
      ctx.strokeStyle = pillBorder;
      ctx.lineWidth = pillBorderWidth;
      ctx.stroke();
    }
  }
  const padX = withPill ? boxW * padXRatio : 0;
  const padY = withPill ? boxH * padYRatio : 0;
  const artW = boxW - (padX * 2);
  const artH = boxH - (padY * 2);
  const ix = (u) => boxX + padX + ((u / 100) * artW);
  const iy = (v) => boxY + padY + ((v / 66) * artH);

  // Q Green left arc
  const qGreenG = ctx.createLinearGradient(ix(36), iy(14), ix(72), iy(59));
  qGreenG.addColorStop(0, '#003B0C');
  qGreenG.addColorStop(0.42, '#00821C');
  qGreenG.addColorStop(0.80, '#005812');
  qGreenG.addColorStop(1, '#003008');
  ctx.fillStyle = qGreenG;
  traceSimpleSvgPath(ctx, m.qGreen, ix, iy);
  ctx.fill();

  // Q Gold lower-right back fold
  const qGoldBackG = ctx.createLinearGradient(ix(68), iy(14), ix(90), iy(52));
  qGoldBackG.addColorStop(0, '#FFCA0A');
  qGoldBackG.addColorStop(0.48, '#F59E0B');
  qGoldBackG.addColorStop(1, '#B45309');
  ctx.fillStyle = qGoldBackG;
  traceSimpleSvgPath(ctx, m.qGoldBack, ix, iy);
  ctx.fill();

  // Q Gold inner right fold cylinder
  const qGoldInnerG = ctx.createLinearGradient(ix(69), iy(26), ix(91), iy(39));
  qGoldInnerG.addColorStop(0, '#FFF056');
  qGoldInnerG.addColorStop(0.48, '#FFBB00');
  qGoldInnerG.addColorStop(1, '#C86A00');
  ctx.fillStyle = qGoldInnerG;
  traceSimpleSvgPath(ctx, m.qGoldInner, ix, iy);
  ctx.fill();

  // Q Gold luminous upper-right crescent fold
  const qGoldFrontG = ctx.createLinearGradient(ix(48), iy(14), ix(92), iy(38));
  qGoldFrontG.addColorStop(0, '#E59800');
  qGoldFrontG.addColorStop(0.28, '#FFE638');
  qGoldFrontG.addColorStop(0.64, '#FFC400');
  qGoldFrontG.addColorStop(1, '#E28400');
  ctx.fillStyle = qGoldFrontG;
  traceSimpleSvgPath(ctx, m.qGoldFront, ix, iy);
  ctx.fill();

  // Subtle shadow under Q tail
  ctx.fillStyle = 'rgba(0, 34, 6, 0.22)';
  traceSimpleSvgPath(ctx, m.qTailShadow, ix, iy);
  ctx.fill();

  // Q Gold diagonal tail
  const qTailG = ctx.createLinearGradient(ix(58), iy(41), ix(90), iy(61));
  qTailG.addColorStop(0, '#FFF05A');
  qTailG.addColorStop(0.40, '#FFCA08');
  qTailG.addColorStop(1, '#C86A00');
  ctx.fillStyle = qTailG;
  traceSimpleSvgPath(ctx, m.qTail, ix, iy);
  ctx.fill();

  // T Metallic green body
  const tGreenG = ctx.createLinearGradient(ix(6), iy(16), ix(50), iy(40));
  tGreenG.addColorStop(0, '#00440F');
  tGreenG.addColorStop(0.35, '#009022');
  tGreenG.addColorStop(0.72, '#006616');
  tGreenG.addColorStop(1, '#002607');
  ctx.fillStyle = tGreenG;
  traceSimpleSvgPath(ctx, m.tMain, ix, iy);
  ctx.fill();

  // T crossbar overhang crease shadow
  const tFoldG = ctx.createLinearGradient(ix(30), iy(18.2), ix(30), iy(25.6));
  tFoldG.addColorStop(0, 'rgba(0, 29, 5, 0.92)');
  tFoldG.addColorStop(1, 'rgba(0, 82, 18, 0)');
  ctx.fillStyle = tFoldG;
  traceSimpleSvgPath(ctx, m.tShadow, ix, iy);
  ctx.fill();
  ctx.restore();
}

function drawCanvasFooterBrandMark(ctx, centerX, centerY, scale, { textColor, brandLight, brandAmber, fontSize }) {
  const s = fontSize / (18 * scale);
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.font = `italic 600 ${Math.round(15 * s * scale)}px "Plus Jakarta Sans", sans-serif`;
  const powTxt = 'Powered by';
  const powW = ctx.measureText(powTxt).width;

  const iconW = 34 * s * scale;
  const iconH = 23 * s * scale;
  const gap = 8 * s * scale;

  ctx.font = `900 ${Math.round(19 * s * scale)}px "Plus Jakarta Sans", sans-serif`;
  const touchW = ctx.measureText('Touch').width;
  const qrW = ctx.measureText('QR').width;
  const totalW = powW + gap + iconW + (6 * s * scale) + touchW + qrW;
  let curX = centerX - (totalW / 2);

  // "Powered by"
  ctx.fillStyle = textColor;
  ctx.textAlign = 'left';
  ctx.font = `italic 600 ${Math.round(15 * s * scale)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(powTxt, curX, centerY + (1 * scale));
  curX += powW + gap;

  // Official Green & Gold TQ Ribbon Monogram inside clean white pill
  drawCanvasTqMark(ctx, curX, centerY - (iconH / 2), iconW, iconH, {
    withPill: true,
    pillRadius: 5 * s * scale,
    pillBg: '#FFFFFF',
    pillBorder: 'rgba(15, 23, 42, 0.16)',
    pillBorderWidth: 1.2 * s * scale
  });
  curX += iconW + (6 * s * scale);

  // "Touch" (emerald green) + "QR" (metallic gold) matching TQ emblem
  ctx.font = `900 ${Math.round(19 * s * scale)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = brandLight;
  ctx.fillText('Touch', curX, centerY);
  curX += touchW;
  ctx.fillStyle = brandAmber;
  ctx.fillText('QR', curX, centerY);

  // Subtle flanking gold hairline rules matching print/preview wave
  const ruleW = 28 * s * scale;
  const ruleGap = 14 * s * scale;
  ctx.globalAlpha = 0.42;
  ctx.strokeStyle = brandAmber;
  ctx.lineWidth = 1.4 * s * scale;
  ctx.beginPath();
  ctx.moveTo(centerX - (totalW / 2) - ruleGap - ruleW, centerY);
  ctx.lineTo(centerX - (totalW / 2) - ruleGap, centerY);
  ctx.moveTo(centerX + (totalW / 2) + ruleGap, centerY);
  ctx.lineTo(centerX + (totalW / 2) + ruleGap + ruleW, centerY);
  ctx.stroke();
  ctx.restore();
}

function drawRoundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
