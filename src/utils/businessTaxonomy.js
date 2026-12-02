/**
 * TouchQR Canonical Business Profile Taxonomy Source of Truth (Frontend)
 * 
 * Provides UI metadata, labels, icons, descriptions, allowed values,
 * and profile resolution for the customer app, admin setup, and onboarding.
 */

export const BUSINESS_TYPES = Object.freeze([
  'restaurant',
  'cafe',
  'bakery_confectionery',
  'sweet_shop',
  'fast_food_qsr',
  'dhaba',
  'food_court',
  'cloud_kitchen',
  'canteen_cafeteria',
  'hotel_resort',
  'cinema_theatre',
  'lounge',
  'pub_bar',
  'club',
  'juice_beverage',
  'ice_cream_dessert',
  'food_truck',
  'catering',
  'institutional',
  'other'
]);

export const FOOD_TYPES = Object.freeze([
  'pure_veg',
  'veg_nonveg',
  'non_veg'
]);

export const SERVICE_MODELS = Object.freeze([
  'dine_in',
  'hotel',
  'cinema'
]);

export const DINE_IN_SUBTYPES = Object.freeze([
  'restaurant',
  'cafe',
  'bakery_confectionery',
  'sweet_shop',
  'fast_food_qsr',
  'dhaba',
  'lounge'
]);

export const BUSINESS_TYPE_METADATA = Object.freeze({
  restaurant: { label: 'Restaurant / Family Dine', icon: '🍽️', banner_badge: '🍽️ RESTAURANT', desc: 'Full-service dine-in restaurant with table ordering' },
  cafe: { label: 'Cafe / Coffee House', icon: '☕', banner_badge: '☕ CAFE', desc: 'Coffee, beverages, and cafe snacks' },
  bakery_confectionery: { label: 'Bakery & Confectionery', icon: '🍰', banner_badge: '🍰 BAKERY', desc: 'Cakes, pastries, breads, and confectionery' },
  sweet_shop: { label: 'Sweet Shop / Mithai', icon: '🍬', banner_badge: '🍬 SWEETS', desc: 'Traditional sweets, mithai, and namkeen/farsan' },
  fast_food_qsr: { label: 'Fast Food / QSR', icon: '🍔', banner_badge: '🍔 FAST FOOD', desc: 'Quick-service burgers, rolls, pizzas, and chaat' },
  dhaba: { label: 'Dhaba / Highway Eatery', icon: '🥘', banner_badge: '🥘 DHABA', desc: 'Authentic local cuisine and highway dining' },
  food_court: { label: 'Food Court / Multi-Vendor Hub', icon: '🏬', banner_badge: '🏬 FOOD COURT', desc: 'Mall or collective multi-brand food court' },
  cloud_kitchen: { label: 'Cloud Kitchen / Takeaway', icon: '🏪', banner_badge: '🏪 CLOUD KITCHEN', desc: 'Commercial kitchen with food preparation & dining operations' },
  canteen_cafeteria: { label: 'Canteen / Cafeteria', icon: '🏢', banner_badge: '🏢 CANTEEN', desc: 'Corporate, office, or campus food facility' },
  hotel_resort: { label: 'Hotel & Resort Dining', icon: '🏨', banner_badge: '🏨 HOTEL & RESORT', desc: 'In-room guest dining and resort dining rooms' },
  cinema_theatre: { label: 'Cinema & Theatre Dining', icon: '🎬', banner_badge: '🎬 CINEMA & THEATRE', desc: 'Multiplex seat food ordering and concessions' },
  lounge: { label: 'Lounge', icon: '🛋️', banner_badge: '🛋️ LOUNGE', desc: 'Relaxed ambient lounge and mocktail bar' },
  pub_bar: { label: 'Pub & Bar', icon: '🍺', banner_badge: '🍺 PUB & BAR', desc: 'Pub, craft beer, and bar bites' },
  club: { label: 'Club / Nightclub', icon: '🪩', banner_badge: '🪩 NIGHTCLUB', desc: 'Nightclub, DJ lounge, and table bottle service' },
  juice_beverage: { label: 'Juice & Beverage Bar', icon: '🥤', banner_badge: '🥤 JUICE BAR', desc: 'Fresh juices, smoothies, shakes, and mocktails' },
  ice_cream_dessert: { label: 'Ice Cream & Dessert Parlor', icon: '🍨', banner_badge: '🍨 DESSERT PARLOR', desc: 'Ice creams, waffles, sundaes, and desserts' },
  food_truck: { label: 'Food Truck / Kiosk', icon: '🚚', banner_badge: '🚚 FOOD TRUCK', desc: 'Mobile food truck or outdoor pop-up kiosk' },
  catering: { label: 'Catering Service', icon: '👨‍🍳', banner_badge: '👨‍🍳 CATERING', desc: 'Event catering and banquet food service' },
  institutional: { label: 'Institutional Cafeteria', icon: '🏥', banner_badge: '🏥 INSTITUTIONAL', desc: 'Hospital, university, or school cafeteria' },
  other: { label: 'Other Hospitality Venue', icon: '🏪', banner_badge: '🏪 VENUE', desc: 'General venue or custom food & beverage concept' }
});

export const FOOD_TYPE_METADATA = Object.freeze({
  pure_veg: { label: '100% Pure Veg 🟢', icon: '🟢', desc: 'Strictly vegetarian menu (No meat, fish, or egg)' },
  veg_nonveg: { label: 'Veg & Non-Veg 🟢🔴', icon: '🟢🔴', desc: 'Serves both vegetarian and non-vegetarian dishes' },
  non_veg: { label: 'Non-Veg Only 🔴', icon: '🔴', desc: 'Strictly non-vegetarian menu (Chicken, mutton, seafood)' }
});

export const SERVICE_MODEL_METADATA = Object.freeze({
  dine_in: { label: '🍽️ Dine-In', icon: '🍽️', emoji: '🍽️', desc: 'Restaurant table QR and dine-in ordering' },
  hotel: { label: '🏨 Hotel', icon: '🏨', emoji: '🏨', desc: 'Hotel dining and guest room service' },
  cinema: { label: '🎬 Cinema', icon: '🎬', emoji: '🎬', desc: 'Cinema snacks and seat-based ordering' }
});

export const BUSINESS_TYPE_ALIASES = Object.freeze({
  'bakery': 'bakery_confectionery',
  'sweets': 'sweet_shop',
  'sweet': 'sweet_shop',
  'fast_food': 'fast_food_qsr',
  'qsr': 'fast_food_qsr',
  'hotel': 'hotel_resort',
  'resort': 'hotel_resort',
  'cinema': 'cinema_theatre',
  'theater': 'cinema_theatre',
  'theatre': 'cinema_theatre',
  'pub': 'pub_bar',
  'bar': 'pub_bar',
  'canteen': 'canteen_cafeteria',
  'cafeteria': 'canteen_cafeteria',
  'ice_cream': 'ice_cream_dessert',
  'dessert': 'ice_cream_dessert',
  'juice': 'juice_beverage',
  'entertainment_venue': 'other',
  'entertainment': 'other'
});

export const FOOD_TYPE_ALIASES = Object.freeze({
  'veg': 'pure_veg',
  'vegetarian': 'pure_veg',
  'pure_veg': 'pure_veg',
  'only_veg': 'pure_veg',
  'vegan': 'pure_veg',
  'veg_nonveg': 'veg_nonveg',
  'both': 'veg_nonveg',
  'veg_non_veg': 'veg_nonveg',
  'nonveg': 'non_veg',
  'non_veg': 'non_veg',
  'non-veg': 'non_veg',
  'egg': 'veg_nonveg',
  'eggitarian': 'veg_nonveg',
  'mixed': 'veg_nonveg',
  'not_applicable': 'veg_nonveg',
  'na': 'veg_nonveg'
});

export const SERVICE_MODEL_ALIASES = Object.freeze({
  'table': 'dine_in',
  'dine_in': 'dine_in',
  'dine_in_table': 'dine_in',
  'room': 'hotel',
  'room_service': 'hotel',
  'in_room_dining': 'hotel',
  'hotel': 'hotel',
  'seat': 'cinema',
  'seat_service': 'cinema',
  'seat_delivery': 'cinema',
  'cinema': 'cinema'
});

export const BUSINESS_TYPE_DEFAULT_SERVICE_MODEL = Object.freeze({
  restaurant: 'dine_in',
  cafe: 'dine_in',
  bakery_confectionery: 'dine_in',
  sweet_shop: 'dine_in',
  fast_food_qsr: 'dine_in',
  dhaba: 'dine_in',
  food_court: 'dine_in',
  cloud_kitchen: 'dine_in',
  canteen_cafeteria: 'dine_in',
  hotel_resort: 'hotel',
  cinema_theatre: 'cinema',
  lounge: 'dine_in',
  pub_bar: 'dine_in',
  club: 'dine_in',
  juice_beverage: 'dine_in',
  ice_cream_dessert: 'dine_in',
  food_truck: 'dine_in',
  catering: 'dine_in',
  institutional: 'dine_in',
  other: 'dine_in'
});

export const BUSINESS_TYPE_ALLOWED_SERVICE_MODELS = Object.freeze({
  restaurant: Object.freeze(['dine_in']),
  cafe: Object.freeze(['dine_in']),
  bakery_confectionery: Object.freeze(['dine_in']),
  sweet_shop: Object.freeze(['dine_in']),
  fast_food_qsr: Object.freeze(['dine_in']),
  dhaba: Object.freeze(['dine_in']),
  food_court: Object.freeze(['dine_in']),
  cloud_kitchen: Object.freeze(['dine_in']),
  canteen_cafeteria: Object.freeze(['dine_in']),
  hotel_resort: Object.freeze(['hotel']),
  cinema_theatre: Object.freeze(['cinema']),
  lounge: Object.freeze(['dine_in']),
  pub_bar: Object.freeze(['dine_in']),
  club: Object.freeze(['dine_in']),
  juice_beverage: Object.freeze(['dine_in']),
  ice_cream_dessert: Object.freeze(['dine_in']),
  food_truck: Object.freeze(['dine_in']),
  catering: Object.freeze(['dine_in']),
  institutional: Object.freeze(['dine_in']),
  other: Object.freeze(['dine_in'])
});

export function isValidBusinessType(value) {
  if (!value || typeof value !== 'string') return false;
  return BUSINESS_TYPES.includes(value.trim().toLowerCase());
}

export function isValidFoodType(value) {
  if (!value || typeof value !== 'string') return false;
  return FOOD_TYPES.includes(value.trim().toLowerCase());
}

export function isValidServiceModel(value) {
  if (!value || typeof value !== 'string') return false;
  return SERVICE_MODELS.includes(value.trim().toLowerCase());
}

/**
 * Resolves the canonical business category / service_model from a business type.
 * @param {string} businessType
 * @returns {'dine_in'|'hotel'|'cinema'}
 */
export function resolveBusinessCategoryFromType(businessType) {
  const cleanBiz = businessType ? String(businessType).trim().toLowerCase() : 'restaurant';
  const canonicalBiz = BUSINESS_TYPE_ALIASES[cleanBiz] || (isValidBusinessType(cleanBiz) ? cleanBiz : 'restaurant');
  return BUSINESS_TYPE_DEFAULT_SERVICE_MODEL[canonicalBiz] || 'dine_in';
}

/**
 * Validates whether a service model is allowed for the given business type.
 * @param {string} businessType
 * @param {string} serviceModel
 * @returns {boolean}
 */
export function isServiceModelValidForBusinessType(businessType, serviceModel) {
  if (!businessType || !serviceModel) return false;
  const cleanBiz = String(businessType).trim().toLowerCase();
  const canonicalBiz = BUSINESS_TYPE_ALIASES[cleanBiz] || (isValidBusinessType(cleanBiz) ? cleanBiz : 'restaurant');
  const cleanService = String(serviceModel).trim().toLowerCase();
  const canonicalService = SERVICE_MODEL_ALIASES[cleanService] || cleanService;

  const allowed = BUSINESS_TYPE_ALLOWED_SERVICE_MODELS[canonicalBiz];
  if (!allowed) return false;
  return allowed.includes(canonicalService);
}

/**
 * Resolves the authoritative service model (category) for a business type.
 * @param {string} businessType
 * @param {string|null} [currentServiceModel=null]
 * @returns {string}
 */
export function resolveServiceModelForBusinessType(businessType, currentServiceModel = null) {
  if (currentServiceModel && isServiceModelValidForBusinessType(businessType, currentServiceModel)) {
    const cleanService = String(currentServiceModel).trim().toLowerCase();
    return SERVICE_MODEL_ALIASES[cleanService] || cleanService;
  }
  return resolveBusinessCategoryFromType(businessType);
}

export function resolveBusinessProfile(restaurant = {}) {
  const safeResto = (restaurant && typeof restaurant === 'object') ? restaurant : {};
  const rawBiz = safeResto.business_type ? String(safeResto.business_type).trim().toLowerCase() : '';
  const rawFood = safeResto.food_type ? String(safeResto.food_type).trim().toLowerCase() : '';
  const rawService = safeResto.service_model ? String(safeResto.service_model).trim().toLowerCase() : '';
  const legacyResto = (safeResto.resto_type ? String(safeResto.resto_type) : '').trim().toLowerCase();

  let business_type = null;
  let food_type = null;
  let service_model = null;

  if (rawBiz && isValidBusinessType(rawBiz)) {
    business_type = rawBiz;
  } else if (rawBiz && BUSINESS_TYPE_ALIASES[rawBiz]) {
    business_type = BUSINESS_TYPE_ALIASES[rawBiz];
  } else if (!rawBiz && (SERVICE_MODEL_ALIASES[rawService] || rawService) === 'hotel') {
    business_type = 'hotel_resort';
  } else if (!rawBiz && (SERVICE_MODEL_ALIASES[rawService] || rawService) === 'cinema') {
    business_type = 'cinema_theatre';
  } else if (legacyResto === 'bakery') {
    business_type = 'bakery_confectionery';
  } else if (legacyResto === 'cafe') {
    business_type = 'cafe';
  } else if (legacyResto === 'fast_food') {
    business_type = 'fast_food_qsr';
  } else if (legacyResto === 'pure_veg' || legacyResto === 'veg_nonveg' || legacyResto === 'non_veg') {
    business_type = 'restaurant';
  } else {
    business_type = 'restaurant';
  }

  // Food Type is completely independent
  if (rawFood && isValidFoodType(rawFood)) {
    food_type = rawFood;
  } else if (rawFood && FOOD_TYPE_ALIASES[rawFood]) {
    food_type = FOOD_TYPE_ALIASES[rawFood];
  } else if (legacyResto === 'pure_veg' || legacyResto === 'only_veg') {
    food_type = 'pure_veg';
  } else if (legacyResto === 'non_veg') {
    food_type = 'non_veg';
  } else if (legacyResto === 'veg_nonveg') {
    food_type = 'veg_nonveg';
  } else {
    food_type = null;
  }

  // Service Model is determined by Business Type dependency
  if (rawService && isServiceModelValidForBusinessType(business_type, rawService)) {
    service_model = SERVICE_MODEL_ALIASES[rawService] || rawService;
  } else if (rawService && SERVICE_MODEL_ALIASES[rawService] && isServiceModelValidForBusinessType(business_type, SERVICE_MODEL_ALIASES[rawService])) {
    service_model = SERVICE_MODEL_ALIASES[rawService];
  } else if (rawService) {
    service_model = resolveServiceModelForBusinessType(business_type, rawService);
  } else {
    service_model = resolveServiceModelForBusinessType(business_type);
  }

  const is_pure_veg = food_type === 'pure_veg' || (food_type === null && legacyResto === 'pure_veg');

  return {
    business_type,
    food_type,
    service_model,
    legacy_resto_type: safeResto.resto_type || food_type || 'veg_nonveg',
    is_pure_veg
  };
}

/**
 * Resolves whether a business is strictly Pure Veg from authoritative dietary
 * settings (food_type, explicit is_pure_veg, legacy resto_type), never
 * business_type alone. Explicit food_type values take precedence over derived
 * is_pure_veg booleans from resolveBusinessProfile.
 * @param {object} [restaurant={}]
 * @returns {boolean}
 */
export function isAuthoritativePureVeg(restaurant = {}) {
  const safeResto = (restaurant && typeof restaurant === 'object') ? restaurant : {};
  const rawFood = safeResto.food_type ? String(safeResto.food_type).trim().toLowerCase() : '';
  const canonicalFood = rawFood
    ? (isValidFoodType(rawFood) ? rawFood : (FOOD_TYPE_ALIASES[rawFood] || null))
    : null;

  if (canonicalFood === 'non_veg' || canonicalFood === 'veg_nonveg') {
    return false;
  }
  if (canonicalFood === 'pure_veg') {
    return true;
  }

  const rawPureVeg = safeResto.is_pure_veg;
  const hasExplicitFalse = rawPureVeg === false || rawPureVeg === 0 || rawPureVeg === '0'
    || (typeof rawPureVeg === 'string' && rawPureVeg.trim().toLowerCase() === 'false');
  if (hasExplicitFalse) {
    return false;
  }

  const hasExplicitTrue = rawPureVeg === true || rawPureVeg === 1 || rawPureVeg === '1'
    || (typeof rawPureVeg === 'string' && rawPureVeg.trim().toLowerCase() === 'true');
  if (hasExplicitTrue) {
    return true;
  }

  const profile = resolveBusinessProfile(safeResto);
  return profile.is_pure_veg;
}

export function resolveBannerBadge(restaurant = {}) {
  const safeResto = (restaurant && typeof restaurant === 'object') ? restaurant : {};
  const profile = resolveBusinessProfile(safeResto);
  const { business_type, food_type, is_pure_veg } = profile;

  if (is_pure_veg) {
    if (business_type === 'bakery_confectionery') return '100% Pure Veg Bakery';
    if (business_type === 'sweet_shop') return '100% Pure Veg Sweets';
    if (business_type === 'cafe') return '100% Pure Veg Cafe';
    if (business_type === 'cinema_theatre') return '100% Pure Veg Cinema';
    if (business_type === 'hotel_resort') return '100% Pure Veg Hotel';
    return '100% Pure Veg';
  }

  if (food_type === 'non_veg') {
    if (business_type === 'cinema_theatre') return 'Cinema Non-Veg Concessions';
    if (business_type === 'hotel_resort') return 'Hotel Non-Veg Dining';
    return 'Non-Veg Only';
  }

  if (food_type === 'veg_nonveg') return 'Veg & Non-Veg';

  if (business_type === 'bakery_confectionery') return 'Bakery & Confectionery';
  if (business_type === 'sweet_shop') return 'Sweets & Confectionery';
  if (business_type === 'cafe') return 'Cafe & Bakery';
  if (business_type === 'fast_food_qsr') return 'Fast Food & Snacks';
  if (business_type === 'cinema_theatre') return 'Cinema & Theatre Dining';
  if (business_type === 'hotel_resort') return 'Hotel & Resort Dining';

  return 'Veg & Non-Veg';
}

/**
 * Returns the list of valid physical space types for a given business type and service model.
 * @param {string} businessType
 * @param {string} serviceModel
 * @param {object} [options={}] - { total_tables, total_cabins, total_rooms, total_vip }
 * @returns {Array<{ id: string, label: string, singular: string, plural: string, badge: string, param: string }>}
 */
export function getAvailableSpaceTypesForBusiness(businessType, serviceModel, options = {}) {
  const safeOptions = (options && typeof options === 'object') ? options : {};
  const cleanBiz = businessType ? String(businessType).trim().toLowerCase() : 'restaurant';
  const canonicalBiz = BUSINESS_TYPE_ALIASES[cleanBiz] || (isValidBusinessType(cleanBiz) ? cleanBiz : 'restaurant');
  const cleanService = serviceModel ? String(serviceModel).trim().toLowerCase() : resolveServiceModelForBusinessType(canonicalBiz);
  const canonicalService = SERVICE_MODEL_ALIASES[cleanService] || cleanService;

  if (canonicalBiz === 'cinema_theatre' || canonicalService === 'cinema') {
    return [
      { id: 'cinema_seat', label: '🎬 Cinema Seat', singular: 'Cinema Seat', plural: 'Cinema Seats', badge: 'CINEMA SEAT', param: 'cinema' }
    ];
  }

  if (canonicalBiz === 'hotel_resort' || canonicalService === 'hotel') {
    return [
      { id: 'room', label: '🏨 Hotel Room', singular: 'Room', plural: 'Rooms', badge: 'ROOM NO.', param: 'room' }
    ];
  }

  // All other dining / food service models (dine_in_table)
  return [
    { id: 'table', label: '🍽️ Dining Table', singular: 'Table', plural: 'Tables', badge: 'TABLE NO.', param: 'table' },
    { id: 'cabin', label: '🛋️ Private Cabin', singular: 'Cabin', plural: 'Cabins', badge: 'CABIN NO.', param: 'cabin' },
    { id: 'vip', label: '👑 VIP Lounge', singular: 'VIP Lounge', plural: 'VIP Lounges', badge: 'VIP LOUNGE', param: 'vip' }
  ];
}

/**
 * Resolves standard space configuration (singular, plural, badge, param) for a given space type prefix.
 * @param {string} prefix - 'table' | 'cabin' | 'room' | 'vip' | 'cinema_seat'
 * @returns {{ id: string, label: string, singular: string, plural: string, badge: string, param: string }}
 */
export function getSpaceConfig(prefix = 'table') {
  const t = String(prefix || 'table').trim().toLowerCase();
  if (t === 'cinema_seat' || t === 'cinema' || t === 'seat' || t.includes('cinema')) {
    return { id: 'cinema_seat', label: '🎬 Cinema Seat', singular: 'Cinema Seat', plural: 'Cinema Seats', badge: 'CINEMA SEAT', param: 'cinema' };
  }
  if (t === 'cabin') {
    return { id: 'cabin', label: '🛋️ Private Cabin', singular: 'Cabin', plural: 'Cabins', badge: 'CABIN NO.', param: 'cabin' };
  }
  if (t === 'room') {
    return { id: 'room', label: '🏨 Hotel Room', singular: 'Room', plural: 'Rooms', badge: 'ROOM NO.', param: 'room' };
  }
  if (t === 'vip' || t === 'lounge') {
    return { id: 'vip', label: '👑 VIP Lounge', singular: 'VIP Lounge', plural: 'VIP Lounges', badge: 'VIP LOUNGE', param: 'vip' };
  }
  if (t === 'counter' || t === 'takeaway' || t === 'billing_counter') {
    return { id: 'counter', label: '⚡ Billing Counter', singular: 'Counter', plural: 'Counters', badge: 'BILLING COUNTER', param: 'counter' };
  }
  return { id: 'table', label: '🍽️ Dining Table', singular: 'Table', plural: 'Tables', badge: 'TABLE NO.', param: 'table' };
}

/**
 * Dynamic business terminology based on business_type and service_model.
 * Adapts UI labels so hotels, cinemas, bakeries, sweet shops, cafes, and restaurants
 * each have native, industry-standard language.
 * 
 * @param {object} restaurant 
 * @returns {object} Terminology mappings
 */
export function getBusinessTerminology(restaurant = {}) {
  const safeResto = (restaurant && typeof restaurant === 'object') ? restaurant : {};
  const profile = resolveBusinessProfile(safeResto);
  const bType = profile.business_type || 'restaurant';
  const sModel = profile.service_model || 'dine_in';

  if (bType === 'hotel_resort' || sModel === 'hotel') {
    return {
      businessType: bType,
      serviceModel: sModel,
      venueName: 'Hotel & Resort',
      itemSingular: 'Item',
      itemPlural: 'Items',
      dishSingular: 'Menu Item',
      dishPlural: 'In-Room Menu',
      spaceSingular: 'Room',
      spacePlural: 'Rooms',
      spaceIcon: '🏨',
      serviceStation: 'In-Room Dining Kitchen',
      kdsTitle: 'In-Room Dining Dispatch',
      callStaffLabel: 'Room Service',
      standeeLabel: 'Room QR Standee',
      catalogTitle: 'In-Room Dining Catalog'
    };
  }

  if (bType === 'cinema_theatre' || sModel === 'cinema') {
    return {
      businessType: bType,
      serviceModel: sModel,
      venueName: 'Cinema & Multiplex',
      itemSingular: 'Snack & Beverage',
      itemPlural: 'Snacks & Concessions',
      dishSingular: 'Concession Item',
      dishPlural: 'Concessions & Snacks',
      spaceSingular: 'Seat',
      spacePlural: 'Seats',
      spaceIcon: '🎬',
      serviceStation: 'Concession Pantry',
      kdsTitle: 'Seat Dispatch Terminal',
      callStaffLabel: 'Help & Usher',
      standeeLabel: 'Seat QR Sticker',
      catalogTitle: 'Concessions Menu'
    };
  }

  if (bType === 'bakery_confectionery') {
    return {
      businessType: bType,
      serviceModel: sModel,
      venueName: 'Bakery & Confectionery',
      itemSingular: 'Bakery Item',
      itemPlural: 'Bakery & Cakes',
      dishSingular: 'Cake / Pastry',
      dishPlural: 'Cakes & Bakery Items',
      spaceSingular: 'Table',
      spacePlural: 'Dining Tables',
      spaceIcon: '🍽️',
      serviceStation: 'Kitchen',
      kdsTitle: 'Kitchen Display System',
      callStaffLabel: 'Store Staff',
      standeeLabel: 'Table QR Standee',
      catalogTitle: 'Bakery & Pastry Catalog'
    };
  }

  if (bType === 'sweet_shop') {
    return {
      businessType: bType,
      serviceModel: sModel,
      venueName: 'Sweet Shop & Mithai',
      itemSingular: 'Mithai / Sweet',
      itemPlural: 'Sweets & Namkeen',
      dishSingular: 'Mithai Item',
      dishPlural: 'Sweets & Farsan',
      spaceSingular: 'Table',
      spacePlural: 'Dining Tables',
      spaceIcon: '🍽️',
      serviceStation: 'Kitchen',
      kdsTitle: 'Kitchen Display System',
      callStaffLabel: 'Store Staff',
      standeeLabel: 'Table QR Standee',
      catalogTitle: 'Mithai & Sweets Catalog'
    };
  }

  if (bType === 'cafe') {
    return {
      businessType: bType,
      serviceModel: sModel,
      venueName: 'Cafe & Roastery',
      itemSingular: 'Cafe Item',
      itemPlural: 'Cafe Items & Brews',
      dishSingular: 'Beverage / Bite',
      dishPlural: 'Cafe Menu',
      spaceSingular: 'Table',
      spacePlural: 'Tables',
      spaceIcon: '☕',
      serviceStation: 'Barista & Kitchen',
      kdsTitle: 'Barista & Kitchen Display',
      callStaffLabel: 'Call Server',
      standeeLabel: 'Table QR Standee',
      catalogTitle: 'Cafe & Beverage Menu'
    };
  }

  if (bType === 'fast_food_qsr' || bType === 'cloud_kitchen') {
    return {
      businessType: bType,
      serviceModel: sModel,
      venueName: 'Quick Service / Takeaway',
      itemSingular: 'Food Item',
      itemPlural: 'Menu Items',
      dishSingular: 'Item',
      dishPlural: 'Dishes & Combos',
      spaceSingular: 'Table',
      spacePlural: 'Dining Tables',
      spaceIcon: '🍽️',
      serviceStation: 'Kitchen',
      kdsTitle: 'Kitchen Display System',
      callStaffLabel: 'Staff Support',
      standeeLabel: 'Table QR Standee',
      catalogTitle: 'QSR Menu'
    };
  }

  // Default Restaurant / Family Dining / Dhaba
  return {
    businessType: bType,
    serviceModel: sModel,
    venueName: 'Restaurant & Dining',
    itemSingular: 'Dish',
    itemPlural: 'Dishes',
    dishSingular: 'Dish',
    dishPlural: 'Dishes',
    spaceSingular: 'Table',
    spacePlural: 'Tables',
    spaceIcon: '🍽️',
    serviceStation: 'Kitchen',
    kdsTitle: 'Kitchen Display (KDS)',
    callStaffLabel: 'Call Staff',
    standeeLabel: 'Table QR Standee',
    catalogTitle: 'Digital Menu'
  };
}

/**
 * Uniform Combo / Combo Deals terminology across all businesses (Option 1):
 * - Section headings & detail headers use "Combo Deals" / "Special Combo Deal"
 * - Compact chips, nav pills, filter tabs & add buttons use "Combos" / "ADD COMBO TO CART"
 *
 * @param {object} [restaurant={}]
 * @returns {object} Combo labels in English & Hindi
 */
export function getComboTerminology(restaurant = {}) {
  void restaurant;
  return {
    icon: '🍱',
    sectionEn: 'Combo Deals',
    sectionHi: 'कॉम्बो डील्स',
    navEn: 'Combos',
    navHi: 'कॉम्बो',
    quickFilterEn: '🍱 Combos',
    quickFilterHi: '🍱 कॉम्बो',
    tagEn: 'Special Combo Deal',
    tagHi: 'स्पेशल कॉम्बो डील',
    includedEn: (count) => `What's Included (${count} Items)`,
    includedHi: (count) => `कॉम्बो में शामिल (${count} आइटम)`,
    freshEn: '100% Freshly prepared combo deal.',
    freshHi: '100% ताज़ा और स्वादिष्ट कॉम्बो डील।',
    unavailableEn: 'Currently unavailable — an included item is sold out.',
    unavailableHi: 'यह कॉम्बो अभी उपलब्ध नहीं है क्योंकि इसका एक आइटम समाप्त हो चुका है।',
    addBtnEn: 'ADD COMBO TO CART',
    addBtnHi: 'कॉम्बो कार्ट में जोड़ें',
    fallbackCardEn: 'Special combo deal',
    fallbackCardHi: 'स्पेशल कॉम्बो डील',
    adminTitle: 'Combo Deals',
    adminSubtitle: 'Bundle popular items together to boost average order value & customer savings.',
    namePlaceholder: 'e.g. Value Combo Deal, Duo Pack',
    descPlaceholder: 'e.g. Complete combo deal with popular items & drinks.'
  };
}

export default {
  BUSINESS_TYPES,
  FOOD_TYPES,
  SERVICE_MODELS,
  BUSINESS_TYPE_METADATA,
  FOOD_TYPE_METADATA,
  SERVICE_MODEL_METADATA,
  BUSINESS_TYPE_ALIASES,
  FOOD_TYPE_ALIASES,
  SERVICE_MODEL_ALIASES,
  BUSINESS_TYPE_DEFAULT_SERVICE_MODEL,
  BUSINESS_TYPE_ALLOWED_SERVICE_MODELS,
  isValidBusinessType,
  isValidFoodType,
  isValidServiceModel,
  isServiceModelValidForBusinessType,
  resolveBusinessCategoryFromType,
  resolveServiceModelForBusinessType,
  resolveBusinessProfile,
  resolveBannerBadge,
  getAvailableSpaceTypesForBusiness,
  getSpaceConfig,
  getBusinessTerminology,
  getComboTerminology
};
