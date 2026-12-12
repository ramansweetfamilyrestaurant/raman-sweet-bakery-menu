import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  Printer,
  CheckCircle2,
  ShoppingBag,
  CreditCard,
  QrCode,
  DollarSign,
  ArrowRight,
  RefreshCw,
  X,
  Sparkles,
  ChevronRight,
  User,
  Phone,
  ChefHat,
  UtensilsCrossed,
  Receipt,
  ChevronDown
} from 'lucide-react';
import QRCode from 'qrcode';
import { createAdminPosOrder, fetchCinemaScreens, fetchCinemaSeats } from '../../../api/client';
import { buildUpiPaymentUri, calculateBillDetails, getValidDishModifiers } from '../../../utils/billingHelper';
import { resolveImageUrl, getDishImageUrl, getComboImageUrl } from '../../../utils/imageHelper';
import { formatPriceNumber, getCurrencySymbol } from '../../../utils/currencyHelper.js';
import { isPosItemNonVeg } from '../../../utils/dietHelper.js';
import { formatOrderLabel, resolveTakeawayToken } from '../../../utils/orderNumberHelper';
import { resolveComboMeta } from '../../../utils/comboHelper.js';
import { isFlagEnabled } from '../../../utils/customerHelpers.js';
import { isAuthoritativePureVeg, resolveBusinessProfile } from '../../../utils/businessTaxonomy.js';

export default function PosBillingView({
  dishes = [],
  categories = [],
  combos = [],
  orders = [],
  onUpdateStatus,
  restaurantInfo = {},
  settingsForm = {},
  modifiersEnabled = true,
  token,
  currencySymbol = '₹',
  intervalRushEnabled = true,
  onPrintBill,
  onPrintKot,
  onOrderCreated,
  onNavigateToOrders
}) {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [dietFilter, setDietFilter] = useState('all'); // 'all' | 'veg' | 'nonveg'
  const [cart, setCart] = useState([]); // [{ cartKey, dish, quantity, selectedVariant: 'full' | 'half', modifiers: [], price }]
  const [orderType, setOrderType] = useState('takeaway'); // 'takeaway' | 'dine_in'
  const [tableNumber, setTableNumber] = useState('1');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash'); // 'cash' | 'upi' | 'card'
  const [deliverySlot, setDeliverySlot] = useState('now'); // 'now' | 'interval'
  const [cashTendered, setCashTendered] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successOrder, setSuccessOrder] = useState(null); // { order, token_display, change_to_return }
  const [addonModalData, setAddonModalData] = useState(null); // { dish, variant, availableModifiers, selectedModifiers }
  const [upiQrDataUrl, setUpiQrDataUrl] = useState(null);
  const [upiQrError, setUpiQrError] = useState(false);
  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);
  const [isTokensQueueCollapsed, setIsTokensQueueCollapsed] = useState(false);

  const searchInputRef = useRef(null);
  const billSessionIdRef = useRef(null);
  const lastUpiUriRef = useRef(null);
  const submitLockRef = useRef(false);
  const attemptIdempKeyRef = useRef(null);
  const offerTransitionTimerRef = useRef(null);
  const [liveMenuSnapshot, setLiveMenuSnapshot] = useState(null);

  const effectiveDishesSource = useMemo(() => {
    if (!Array.isArray(liveMenuSnapshot?.dishes)) return dishes;
    const snapMap = new Map(liveMenuSnapshot.dishes.map(d => [String(d.id), d]));
    return (Array.isArray(dishes) ? dishes : []).map(d => {
      if (!d) return d;
      const live = snapMap.get(String(d.id));
      if (live) {
        return {
          ...d,
          offer: live.offer ?? null,
          offer_price: live.offer_price,
          offer_badge: live.offer_badge,
          regular_price: live.regular_price ?? d.regular_price ?? d.price
        };
      }
      if (d.offer_price !== undefined || d.offer_badge || d.offer) {
        const { offer, offer_price, offer_badge, ...rest } = d;
        return rest;
      }
      return d;
    });
  }, [liveMenuSnapshot, dishes]);

  const effectiveCombosSource = useMemo(() => {
    if (!Array.isArray(liveMenuSnapshot?.combos)) return combos;
    const snapMap = new Map(liveMenuSnapshot.combos.map(c => [String(c.id), c]));
    return (Array.isArray(combos) ? combos : []).map(c => {
      if (!c) return c;
      const live = snapMap.get(String(c.id));
      if (live) {
        return {
          ...c,
          offer: live.offer ?? null,
          offer_price: live.offer_price,
          offer_badge: live.offer_badge,
          regular_price: live.regular_price ?? c.regular_price ?? c.price
        };
      }
      if (c.offer_price !== undefined || c.offer_badge || c.offer) {
        const { offer, offer_price, offer_badge, ...rest } = c;
        return rest;
      }
      return c;
    });
  }, [liveMenuSnapshot, combos]);

  // Keep POS offer prices synchronized with live /api/menu-bundle transitions
  useEffect(() => {
    const slug = restaurantInfo?.slug || settingsForm?.slug || '';
    if (!slug) return undefined;
    let isCancelled = false;

    const refreshPosOfferSnapshot = async () => {
      try {
        const res = await fetch(`/api/menu-bundle?slug=${encodeURIComponent(slug)}&scan=0`);
        if (!res.ok || isCancelled) return;
        const bundle = await res.json();
        if (isCancelled || !bundle) return;
        setLiveMenuSnapshot({
          dishes: Array.isArray(bundle.dishes) ? bundle.dishes : null,
          combos: Array.isArray(bundle.combos) ? bundle.combos : null
        });
        if (offerTransitionTimerRef.current) {
          clearTimeout(offerTransitionTimerRef.current);
          offerTransitionTimerRef.current = null;
        }
        if (bundle.next_transition_at) {
          const nextMs = new Date(bundle.next_transition_at).getTime();
          if (!Number.isNaN(nextMs)) {
            const delay = Math.min(2147483647, Math.max(500, nextMs - Date.now() + 250));
            offerTransitionTimerRef.current = setTimeout(refreshPosOfferSnapshot, delay);
          }
        }
      } catch {
        // Ignore transient network errors; server remains authoritative on submit
      }
    };

    refreshPosOfferSnapshot();
    return () => {
      isCancelled = true;
      if (offerTransitionTimerRef.current) {
        clearTimeout(offerTransitionTimerRef.current);
        offerTransitionTimerRef.current = null;
      }
    };
  }, [restaurantInfo?.slug, settingsForm?.slug]);

  // Synchronize existing cart item prices whenever live dishes/combos update (e.g. offer expiry)
  useEffect(() => {
    setCart(prev => {
      if (!Array.isArray(prev) || prev.length === 0) return prev;
      let changed = false;
      const dishMap = new Map((effectiveDishesSource || []).map(d => [String(d.id), d]));
      const comboMap = new Map((effectiveCombosSource || []).map(c => [`combo_${c.id}`, c]));
      const next = prev.map(item => {
        const lookup = item.dish?.isCombo
          ? comboMap.get(String(item.dish.id))
          : dishMap.get(String(item.dish?.id));
        if (!lookup) return item;
        const extraPrice = Array.isArray(item.modifiers)
          ? item.modifiers.reduce((acc, m) => acc + (Number(m.price) || 0), 0)
          : 0;
        const normalizedLookup = item.dish?.isCombo
          ? {
              ...lookup,
              id: item.dish.id,
              comboId: lookup.id,
              isCombo: true,
              comboIncludes: item.dish.comboIncludes || ''
            }
          : lookup;
        const basePrice = getDishBasePrice(normalizedLookup, item.selectedVariant || 'full');
        const nextPrice = Math.round((basePrice + extraPrice) * 100) / 100;
        if (Math.abs((Number(item.price) || 0) - nextPrice) >= 0.01) {
          changed = true;
          return { ...item, dish: { ...item.dish, ...normalizedLookup }, price: nextPrice };
        }
        return item;
      });
      return changed ? next : prev;
    });
  }, [effectiveDishesSource, effectiveCombosSource]);

  useEffect(() => {
    attemptIdempKeyRef.current = null;
  }, [cart, orderType, tableNumber, paymentMethod, deliverySlot, customerName, customerPhone, orderNotes]);

  // Active Counter Tokens Queue (orders currently being prepared or ready for customer pickup)
  const activeTokensQueue = useMemo(() => {
    if (!Array.isArray(orders)) return [];
    return orders.filter(o => {
      if (!o || o.status === 'completed' || o.status === 'rejected' || o.status === 'cancelled') return false;
      const isTakeawayOrToken = Boolean(
        o.order_type === 'takeaway' ||
        o.token_display ||
        o.token_number ||
        String(o.table_number || '').toLowerCase().includes('counter')
      );
      return isTakeawayOrToken;
    });
  }, [orders]);

  const posProfile = useMemo(
    () => resolveBusinessProfile({ ...(restaurantInfo || {}), ...(settingsForm || {}) }),
    [restaurantInfo, settingsForm]
  );
  const isHotelPos = posProfile.service_model === 'hotel';
  const isCinemaPos = posProfile.service_model === 'cinema';

  const [posCinemaScreens, setPosCinemaScreens] = useState([]);
  const [posCinemaSeats, setPosCinemaSeats] = useState([]);
  const [loadingPosCinema, setLoadingPosCinema] = useState(false);
  const [posCinemaScreenFilter, setPosCinemaScreenFilter] = useState('all');

  useEffect(() => {
    if (!isCinemaPos || !token) return;
    let active = true;
    setLoadingPosCinema(true);
    Promise.all([
      fetchCinemaScreens(token).catch(() => null),
      fetchCinemaSeats(token).catch(() => null)
    ]).then(([scRes, stRes]) => {
      if (!active) return;
      if (scRes?.screens) setPosCinemaScreens(scRes.screens);
      if (stRes?.seats) setPosCinemaSeats(stRes.seats);
    }).finally(() => {
      if (active) setLoadingPosCinema(false);
    });
    return () => { active = false; };
  }, [isCinemaPos, token]);

  // Multi-vertical Dine-In / Room / Seat Space Options (Tables, Rooms, Cabins, VIP, Cinema Seats)
  const dineInSpaceOptions = useMemo(() => {
    const merged = { ...(restaurantInfo || {}), ...(settingsForm || {}) };
    const options = [];
    const tableCount = Number(merged.total_tables ?? 0) || 0;
    const roomCount = Number(merged.total_rooms ?? 0) || 0;
    const cabinCount = Number(merged.total_cabins ?? 0) || 0;
    const vipCount = Number(merged.total_vip ?? 0) || 0;
    const seatCount = Number(merged.total_seats ?? 0) || 0;
    const pausedSet = new Set(
      String(merged.inactive_spaces || '')
        .split(',')
        .map(s => s.trim().toLowerCase())
        .filter(Boolean)
    );
    const rawPrefix = String(merged.table_prefix || 'Table').trim() || 'Table';
    const tablePrefixLabel = rawPrefix.charAt(0).toUpperCase() + rawPrefix.slice(1);
    const hasOnlyTables = !isHotelPos && !isCinemaPos && tableCount > 0 && roomCount === 0 && cabinCount === 0 && vipCount === 0 && seatCount === 0;

    if (isCinemaPos) {
      if (loadingPosCinema && posCinemaSeats.length === 0) {
        return [];
      }
      const activeScreenSet = new Set(
        (posCinemaScreens || [])
          .filter(sc => sc.active !== false && sc.active !== 0 && sc.active !== '0')
          .map(sc => Number(sc.screen_number))
      );
      const activeSeats = (posCinemaSeats || []).filter(st =>
        st.active !== false && st.active !== 0 && st.active !== '0' &&
        st.screen_active !== false && st.screen_active !== 0 && st.screen_active !== '0' &&
        ((posCinemaScreens || []).length === 0 || activeScreenSet.has(Number(st.screen_number)))
      );
      if (activeSeats.length > 0) {
        activeSeats.forEach((seat) => {
          const sNum = Number(seat.screen_number || 1);
          const rLabel = String(seat.row_label || 'A').trim().toUpperCase();
          const stNum = Number(seat.seat_number || 1);
          const code = `S${sNum}-${rLabel}-${stNum}`;
          if (pausedSet.has(`cinema_seat:${code.toLowerCase()}`)) return;
          if (posCinemaScreenFilter !== 'all' && String(sNum) !== String(posCinemaScreenFilter)) return;
          options.push({
            value: code,
            label: `Screen ${sNum} • Row ${rLabel} • Seat ${stNum}`,
            screenNumber: sNum,
            space_type: 'cinema_seat'
          });
        });
      } else if (seatCount > 0) {
        for (let i = 1; i <= seatCount; i++) {
          if (pausedSet.has(`cinema_seat:${i}`)) continue;
          options.push({ value: `Seat ${i}`, label: `Seat ${i}`, space_type: 'cinema_seat' });
        }
      }
      return options;
    }

    if (isHotelPos) {
      const count = roomCount > 0 ? roomCount : 20;
      for (let i = 1; i <= count; i++) {
        options.push({ value: `Room ${i}`, label: `Room ${i}`, space_type: 'room' });
      }
      return options;
    }

    for (let i = 1; i <= tableCount; i++) {
      options.push({
        value: hasOnlyTables ? String(i) : `${tablePrefixLabel} ${i}`,
        label: `${tablePrefixLabel} ${i}`,
        space_type: 'table'
      });
    }
    for (let i = 1; i <= roomCount; i++) {
      options.push({ value: `Room ${i}`, label: `Room ${i}`, space_type: 'room' });
    }
    for (let i = 1; i <= cabinCount; i++) {
      options.push({ value: `Cabin ${i}`, label: `Cabin ${i}`, space_type: 'cabin' });
    }
    for (let i = 1; i <= vipCount; i++) {
      options.push({ value: `VIP ${i}`, label: `VIP Lounge ${i}`, space_type: 'vip' });
    }
    for (let i = 1; i <= seatCount; i++) {
      options.push({ value: `Seat ${i}`, label: `Seat ${i}`, space_type: 'cinema_seat' });
    }

    if (options.length === 0) {
      for (let i = 1; i <= 20; i++) {
        options.push({ value: String(i), label: `${tablePrefixLabel} ${i}`, space_type: 'table' });
      }
    }
    return options;
  }, [restaurantInfo, settingsForm, isHotelPos, isCinemaPos, posCinemaScreens, posCinemaSeats, loadingPosCinema, posCinemaScreenFilter]);

  useEffect(() => {
    if (dineInSpaceOptions.length > 0 && !dineInSpaceOptions.some(opt => opt.value === tableNumber)) {
      setTableNumber(dineInSpaceOptions[0].value);
    } else if (isCinemaPos && !loadingPosCinema && dineInSpaceOptions.length === 0 && tableNumber) {
      setTableNumber('');
    }
  }, [dineInSpaceOptions, tableNumber, isCinemaPos, loadingPosCinema]);

  const formatSpaceDisplayLabel = (rawSpace) => {
    const str = String(rawSpace || '').trim();
    if (!str) return isHotelPos ? 'Room 1' : isCinemaPos ? 'Seat 1' : 'Table 1';
    const matched = dineInSpaceOptions.find(opt => opt.value === str);
    if (matched?.label) return matched.label;
    if (/^\d+$/.test(str)) {
      if (isHotelPos) return `Room ${str}`;
      if (isCinemaPos) return `Seat ${str}`;
      return `Table ${str}`;
    }
    return str;
  };

  // Master dietary profile resolution (matches DishFormModal & MenuView canonical policy)
  const mergedDietaryInfo = useMemo(() => ({ ...(restaurantInfo || {}), ...(settingsForm || {}) }), [restaurantInfo, settingsForm]);
  const resolvedFoodType = String(mergedDietaryInfo?.food_type || mergedDietaryInfo?.resto_type || '').trim().toLowerCase();
  const isPureVegRestaurant = useMemo(() => isAuthoritativePureVeg(mergedDietaryInfo), [mergedDietaryInfo]);
  const isPureNonVegRestaurant = resolvedFoodType === 'non_veg';

  // Reset dietary filter if switching to a pure veg configuration
  useEffect(() => {
    if (isPureVegRestaurant && dietFilter === 'nonveg') {
      setDietFilter('all');
    }
  }, [isPureVegRestaurant, dietFilter]);

  // Currency resolver
  const curr = getCurrencySymbol(restaurantInfo?.currency_symbol !== undefined ? restaurantInfo.currency_symbol : (settingsForm?.currency_symbol !== undefined ? settingsForm.currency_symbol : currencySymbol));

  // Helper to format portion label cleanly (e.g. "Half Portion" -> "Half")
  const formatHalfLabel = (lbl) => {
    if (!lbl) return 'Half';
    const clean = String(lbl).replace(/\s*portion$/i, '').trim();
    return clean || 'Half';
  };

  const handleCloseSuccess = () => {
    setSuccessOrder(null);
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 50);
  };

  // Keyboard shortcut: Ctrl+K or / to focus search, Esc to close modal/cart/search
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey && e.key === 'k') || (e.key === '/' && document.activeElement !== searchInputRef.current)) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        if (addonModalData) {
          setAddonModalData(null);
        } else if (successOrder) {
          handleCloseSuccess();
        } else if (isMobileCartOpen) {
          setIsMobileCartOpen(false);
        } else if (search) {
          setSearch('');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [addonModalData, successOrder, isMobileCartOpen, search]);

  const posDishMap = useMemo(() => {
    return new Map((Array.isArray(effectiveDishesSource) ? effectiveDishesSource : []).map(d => [String(d.id), d]));
  }, [effectiveDishesSource]);

  // Filter dishes & combos
  const filteredDishes = useMemo(() => {
    const list = [];
    if (selectedCategory !== 'combos') {
      (Array.isArray(effectiveDishesSource) ? effectiveDishesSource : []).forEach(dish => {
        if (!dish) return;
        if (selectedCategory !== 'all' && String(dish.category_id) !== String(selectedCategory)) return;
        const isNonVeg = isPosItemNonVeg(dish);
        if (dietFilter === 'veg' && isNonVeg) return;
        if (dietFilter === 'nonveg' && !isNonVeg) return;
        if (search.trim()) {
          const q = search.toLowerCase().trim();
          const nameMatch = (dish.name || '').toLowerCase().includes(q);
          const nameHiMatch = (dish.name_hi || '').toLowerCase().includes(q);
          const descMatch = (dish.description || '').toLowerCase().includes(q);
          const badgeMatch = (dish.badge || '').toLowerCase().includes(q);
          const catMatch = (dish.category_name || '').toLowerCase().includes(q);
          if (!nameMatch && !nameHiMatch && !descMatch && !badgeMatch && !catMatch) return;
        }
        list.push(dish);
      });
    }

    if (selectedCategory === 'all' || selectedCategory === 'combos') {
      (Array.isArray(effectiveCombosSource) ? effectiveCombosSource : []).forEach(combo => {
        if (!combo) return;
        const comboMeta = resolveComboMeta(combo, posDishMap);
        const enrichedCombo = {
          ...combo,
          items: comboMeta.comboItems,
          diet_type: comboMeta.dietType
        };
        const isNonVeg = isPosItemNonVeg(enrichedCombo);
        if (dietFilter === 'veg' && isNonVeg) return;
        if (dietFilter === 'nonveg' && !isNonVeg) return;
        if (search.trim()) {
          const q = search.toLowerCase().trim();
          const nameMatch = (combo.name || '').toLowerCase().includes(q);
          const descMatch = (combo.description || '').toLowerCase().includes(q);
          const itemsMatch = (comboMeta.itemsSummaryText || '').toLowerCase().includes(q);
          if (!nameMatch && !descMatch && !itemsMatch) return;
        }
        const regularPrice = Number(combo.price) || 0;
        const hasValidComboOffer = combo.offer_price !== undefined && combo.offer_price !== null && combo.offer_price !== '' && Number(combo.offer_price) >= 0 && Number(combo.offer_price) < regularPrice;
        const effectiveComboPrice = hasValidComboOffer ? Number(combo.offer_price) : regularPrice;

        list.push({
          ...enrichedCombo,
          id: `combo_${combo.id}`,
          isCombo: true,
          price: regularPrice,
          offer_price: hasValidComboOffer ? effectiveComboPrice : undefined,
          regular_price: regularPrice,
          comboIncludes: comboMeta.itemsSummaryText,
          has_unavailable_items: comboMeta.hasUnavailableItems
        });
      });
    }
    return list;
  }, [effectiveDishesSource, effectiveCombosSource, posDishMap, selectedCategory, dietFilter, search]);

  // Cart operations
  const getDishBasePrice = (dish, variant = 'full') => {
    const effectiveFullPrice = (dish.offer_price !== undefined && dish.offer_price !== null && dish.offer_price !== '' && Number(dish.offer_price) >= 0 && Number(dish.offer_price) < Number(dish.price))
      ? Number(dish.offer_price)
      : (Number(dish.price) || 0);
    return variant === 'half' && dish.price_half
      ? (Number(dish.price_half) || 0)
      : effectiveFullPrice;
  };

  const addToCart = (dish, variant = 'full', selectedModifiers = []) => {
    const normalizedMods = Array.isArray(selectedModifiers) ? selectedModifiers : [];
    const extraPrice = normalizedMods.reduce((acc, m) => acc + (Number(m.price) || 0), 0);
    const modKey = normalizedMods.map(m => m.name).sort().join('_');
    const cartKey = `${dish.id}_${variant}${modKey ? '_' + modKey : ''}`;
    const price = getDishBasePrice(dish, variant) + extraPrice;

    setCart(prev => {
      const existingIdx = prev.findIndex(item =>
        (item.cartKey && item.cartKey === cartKey) ||
        (!item.cartKey && String(item.dish.id) === String(dish.id) && item.selectedVariant === variant && normalizedMods.length === 0)
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          quantity: next[existingIdx].quantity + 1
        };
        return next;
      }
      return [
        ...prev,
        {
          cartKey,
          dish,
          quantity: 1,
          selectedVariant: variant,
          modifiers: normalizedMods,
          price
        }
      ];
    });
  };

  const handleDishAddClick = (dish, variant = 'full') => {
    const isItemSoldOut = !isFlagEnabled(dish?.available, true) || !isFlagEnabled(dish?.is_available, true) || Boolean(dish?.has_unavailable_items);
    if (isItemSoldOut) return;
    const availableModifiers = (modifiersEnabled !== false && !dish.isCombo)
      ? getValidDishModifiers(dish?.modifiers)
      : [];
    if (availableModifiers.length > 0) {
      setAddonModalData({
        dish,
        variant,
        availableModifiers,
        selectedModifiers: []
      });
    } else {
      addToCart(dish, variant, []);
    }
  };

  const updateCartQuantityByKey = (cartKey, delta) => {
    setCart(prev => prev.map(item => {
      if (item.cartKey === cartKey) {
        const newQty = item.quantity + delta;
        return newQty > 0 ? { ...item, quantity: newQty } : null;
      }
      return item;
    }).filter(Boolean));
  };

  const removeCartItemByKey = (cartKey) => {
    setCart(prev => prev.filter(item => item.cartKey !== cartKey));
  };

  const updateQuantity = (dishId, variant, delta) => {
    setCart(prev => prev.map(item => {
      if (String(item.dish.id) === String(dishId) && item.selectedVariant === variant && (!item.modifiers || item.modifiers.length === 0)) {
        const newQty = item.quantity + delta;
        return newQty > 0 ? { ...item, quantity: newQty } : null;
      }
      return item;
    }).filter(Boolean));
  };

  const clearCart = () => {
    setCart([]);
    setCustomerName('');
    setCustomerPhone('');
    setOrderNotes('');
    setPaymentMethod('cash');
    setCashTendered('');
    setUpiQrDataUrl(null);
    setAddonModalData(null);
    billSessionIdRef.current = null;
    lastUpiUriRef.current = null;
  };

  // Cart Totals calculation
  const subtotal = useMemo(() => {
    return cart.reduce((acc, it) => acc + (it.price * it.quantity), 0);
  }, [cart]);

  const rawPlanGst = restaurantInfo?.gst_invoice_enabled !== undefined && restaurantInfo?.gst_invoice_enabled !== null
    ? restaurantInfo.gst_invoice_enabled
    : settingsForm?.gst_invoice_enabled;
  const isPlanGstAllowed = !(
    rawPlanGst === false ||
    rawPlanGst === 0 ||
    rawPlanGst === '0' ||
    String(rawPlanGst || '').trim().toLowerCase() === 'false'
  );
  const rawGstEnabled = restaurantInfo?.gst_enabled !== undefined && restaurantInfo?.gst_enabled !== null
    ? restaurantInfo.gst_enabled
    : settingsForm?.gst_enabled;
  const isGstEnabled = Boolean(
    isPlanGstAllowed && (
      rawGstEnabled === 1 ||
      rawGstEnabled === true ||
      rawGstEnabled === '1' ||
      String(rawGstEnabled || '').trim().toLowerCase() === 'true'
    )
  );

  const cgstAmount = isGstEnabled ? Math.round(subtotal * 0.025 * 100) / 100 : 0;
  const sgstAmount = isGstEnabled ? Math.round(subtotal * 0.025 * 100) / 100 : 0;
  const taxAmount = Math.round((cgstAmount + sgstAmount) * 100) / 100;
  const grandTotal = Math.round((subtotal + taxAmount) * 100) / 100;

  // Dynamic Cash Tendered Chips (ensures options exist even for large bills > ₹1000)
  const quickCashChips = useMemo(() => {
    if (grandTotal <= 0) return [];
    const baseAmounts = [100, 200, 500, 1000, 2000, 5000];
    const higherDenoms = baseAmounts.filter(amt => amt >= grandTotal);
    const nextHundred = Math.ceil(grandTotal / 100) * 100;
    const nextFiveHundred = Math.ceil(grandTotal / 500) * 500;
    const set = new Set();
    if (nextHundred > grandTotal) set.add(nextHundred);
    if (nextFiveHundred > grandTotal) set.add(nextFiveHundred);
    higherDenoms.forEach(a => set.add(a));
    return Array.from(set).sort((a, b) => a - b).slice(0, 4);
  }, [grandTotal]);

  const posUpiId = restaurantInfo?.upi_id || settingsForm?.upi_id || '';
  const posPayeeName = restaurantInfo?.upi_payee_name || settingsForm?.upi_payee_name || restaurantInfo?.name || settingsForm?.name || '';

  // Generate Dynamic UPI QR when payment method is UPI (stable per active bill session)
  useEffect(() => {
    if (grandTotal <= 0) {
      billSessionIdRef.current = null;
      lastUpiUriRef.current = null;
      setUpiQrDataUrl(null);
      setUpiQrError(false);
      return;
    }

    if (paymentMethod !== 'upi' || !posUpiId) {
      lastUpiUriRef.current = null;
      setUpiQrDataUrl(null);
      setUpiQrError(false);
      return;
    }

    if (!billSessionIdRef.current) {
      billSessionIdRef.current = `POS_${Date.now().toString().slice(-4)}`;
    }

    const uri = buildUpiPaymentUri({
      upiId: posUpiId,
      payeeName: posPayeeName,
      amount: grandTotal,
      invoiceId: billSessionIdRef.current,
      spaceLabel: orderType === 'takeaway' ? 'Counter' : formatSpaceDisplayLabel(tableNumber)
    });

    if (!uri) {
      lastUpiUriRef.current = null;
      setUpiQrDataUrl(null);
      setUpiQrError(true);
      return;
    }

    if (lastUpiUriRef.current === uri) return;

    let cancelled = false;
    setUpiQrError(false);
    QRCode.toDataURL(uri, {
      width: 180,
      margin: 1,
      color: { dark: '#0F172A', light: '#FFFFFF' }
    }).then((url) => {
      if (!cancelled) {
        lastUpiUriRef.current = uri;
        setUpiQrError(false);
        setUpiQrDataUrl(url);
      }
    }).catch(() => {
      if (!cancelled) {
        lastUpiUriRef.current = null;
        setUpiQrDataUrl(null);
        setUpiQrError(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [paymentMethod, grandTotal, posUpiId, posPayeeName, orderType, tableNumber]);

  // Handle Order Submit (Receive Payment & Print)
  const handleSubmitOrder = async () => {
    if (cart.length === 0 || (orderType === 'dine_in' && !String(tableNumber || '').trim()) || isSubmitting || submitLockRef.current) return;

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      if (!attemptIdempKeyRef.current) {
        attemptIdempKeyRef.current = `pos_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      }
      const itemsPayload = cart.map(it => ({
        dish_id: it.dish.id,
        name: it.dish.isCombo ? `[Combo] ${it.dish.name}` : it.dish.name,
        price: it.price,
        quantity: it.quantity,
        variant: it.selectedVariant,
        portion: it.selectedVariant === 'half' ? formatHalfLabel(it.dish.portion_half_label) : '',
        modifiers: Array.isArray(it.modifiers) ? it.modifiers : [],
        ...(it.dish.isCombo ? { type: 'combo', includes: it.dish.comboIncludes || '' } : {})
      }));

      const trimmedPosNotes = String(orderNotes || '').trim().slice(0, 500);
      const selectedSpaceOpt = dineInSpaceOptions.find(opt => opt.value === tableNumber);
      const payload = {
        items: itemsPayload,
        order_type: orderType,
        space_type: orderType === 'takeaway' ? 'counter' : (selectedSpaceOpt?.space_type || (isHotelPos ? 'room' : isCinemaPos ? 'cinema_seat' : 'table')),
        table_number: orderType === 'takeaway' ? 'Counter' : tableNumber,
        customer_name: customerName,
        customer_phone: customerPhone,
        ...(trimmedPosNotes ? { notes: trimmedPosNotes } : {}),
        payment_method: paymentMethod,
        ...(isCinemaPos && orderType === 'dine_in' && intervalRushEnabled ? { delivery_slot: deliverySlot } : {}),
        idempotency_key: attemptIdempKeyRef.current
      };

      const result = await createAdminPosOrder(token, payload);
      if (result && result.order) {
        const orderData = result.order;
        const authoritativeTotal = Number(orderData.grand_total_amount ?? orderData.total_amount ?? grandTotal);
        const effectiveBillTotal = Number.isFinite(authoritativeTotal) && authoritativeTotal >= 0 ? authoritativeTotal : grandTotal;
        const hasPosPriceDrift = Math.abs(effectiveBillTotal - grandTotal) >= 0.05;
        const tenderVal = Number(cashTendered);
        const changeToReturn = (paymentMethod === 'cash' && Number.isFinite(tenderVal) && tenderVal > effectiveBillTotal)
          ? Math.round((tenderVal - effectiveBillTotal) * 100) / 100
          : 0;

        setSuccessOrder({
          order: orderData,
          token_display: result.token_display || orderData.token_display,
          change_to_return: changeToReturn,
          ...(hasPosPriceDrift ? { _priceAdjustedFrom: grandTotal, _authoritativeTotal: effectiveBillTotal } : {})
        });
        setDeliverySlot('now');
        setOrderNotes('');
        attemptIdempKeyRef.current = null;

        // Notify parent state
        if (onOrderCreated) {
          onOrderCreated(orderData);
        }

        // Auto print KOT if enabled in settings (skip for unfired Interval Hold tickets)
        const shouldAutoKot = Boolean(
          settingsForm?.auto_print_kot === 1 ||
          settingsForm?.auto_print_kot === true ||
          restaurantInfo?.auto_print_kot === 1 ||
          restaurantInfo?.auto_print_kot === true
        ) && !(String(orderData?.delivery_slot || '').toLowerCase() === 'interval' && Number(orderData?.interval_batch_fired) !== 1);
        if (shouldAutoKot && typeof onPrintKot === 'function') {
          try {
            await onPrintKot(orderData);
          } catch (printErr) {
            console.error('Auto KOT print error:', printErr);
          }
        }

        // Auto print Bill if enabled in settings
        const shouldAutoBill = Boolean(
          settingsForm?.auto_print_bill === 1 ||
          settingsForm?.auto_print_bill === true ||
          restaurantInfo?.auto_print_bill === 1 ||
          restaurantInfo?.auto_print_bill === true
        );
        if (shouldAutoBill && typeof onPrintBill === 'function') {
          try {
            await onPrintBill(orderData, paymentMethod.toUpperCase());
          } catch (printErr) {
            console.error('Auto Bill print error:', printErr);
          }
        }

        // Reset cart & close mobile sheet
        clearCart();
        setIsMobileCartOpen(false);
      }
    } catch (err) {
      alert(`Error creating order: ${err.message || 'Please check network and try again'}`);
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="pos-view-root" style={{
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
    }}>
      <style>{`
        .pos-view-root {
          width: 100%;
          max-width: 100%;
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .pos-grid-container {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 380px;
          gap: 16px;
          align-items: stretch;
          width: 100%;
          box-sizing: border-box;
        }
        .pos-left-column {
          min-width: 0;
          width: 100%;
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .pos-dishes-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
          gap: 12px;
          min-width: 0;
          width: 100%;
          box-sizing: border-box;
        }
        .pos-cart-panel {
          display: flex;
          flex-direction: column;
          position: sticky;
          top: 20px;
          width: 100%;
          max-width: 380px;
          box-sizing: border-box;
        }
        .pos-mobile-cart-bar {
          display: none;
        }
        .pos-mobile-cart-backdrop {
          display: none;
        }
        .pos-mobile-close-btn {
          display: none;
        }

        /* DESKTOP & TABLET LANDSCAPE: VIEWPORT LOCK (CART FIXED, ONLY MENU SCROLLS) */
        @media (min-width: 901px) {
          .pos-view-root {
            flex: 1;
            height: 100%;
            max-height: 100%;
            min-height: 0;
            overflow: hidden;
            gap: 10px;
          }
          .pos-header-wrap {
            flex-shrink: 0;
          }
          .pos-tokens-wrap {
            flex-shrink: 0;
          }
          .pos-grid-container {
            flex: 1;
            min-height: 0;
            height: 100%;
            overflow: hidden;
          }
          .pos-left-column {
            height: 100% !important;
            min-height: 0 !important;
            overflow-y: auto !important;
            overflow-x: hidden !important;
            padding-right: 6px;
          }
          .pos-cart-panel {
            position: static !important;
            top: auto !important;
            height: 100% !important;
            max-height: 100% !important;
            min-height: 0 !important;
            overflow-y: auto !important;
            overflow-x: hidden !important;
            display: flex !important;
            flex-direction: column !important;
          }
        }

        /* Custom Sleek Scrollbars */
        .pos-left-column::-webkit-scrollbar {
          width: 6px;
        }
        .pos-left-column::-webkit-scrollbar-track {
          background: #F1F5F9;
          border-radius: 4px;
        }
        .pos-left-column::-webkit-scrollbar-thumb {
          background: #CBD5E1;
          border-radius: 4px;
        }
        .pos-left-column::-webkit-scrollbar-thumb:hover {
          background: #94A3B8;
        }

        .pos-cart-items-scroll::-webkit-scrollbar {
          width: 5px;
        }
        .pos-cart-items-scroll::-webkit-scrollbar-track {
          background: #F8FAFC;
          border-radius: 4px;
        }
        .pos-cart-items-scroll::-webkit-scrollbar-thumb {
          background: #CBD5E1;
          border-radius: 4px;
        }
        .pos-cart-items-scroll::-webkit-scrollbar-thumb:hover {
          background: #94A3B8;
        }

        .pos-cart-panel::-webkit-scrollbar {
          width: 5px;
        }
        .pos-cart-panel::-webkit-scrollbar-track {
          background: #F8FAFC;
          border-radius: 4px;
        }
        .pos-cart-panel::-webkit-scrollbar-thumb {
          background: #CBD5E1;
          border-radius: 4px;
        }
        .pos-cart-panel::-webkit-scrollbar-thumb:hover {
          background: #94A3B8;
        }

        /* TABLET LANDSCAPE & COMPACT DESKTOPS (901px - 1180px) */
        @media (min-width: 901px) and (max-width: 1180px) {
          .pos-grid-container {
            grid-template-columns: minmax(0, 1fr) 330px;
            gap: 12px;
          }
          .pos-cart-panel {
            max-width: 330px;
            padding: 14px !important;
          }
          .pos-dishes-grid {
            grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
            gap: 10px;
          }
        }
        /* TABLET PORTRAIT & MOBILE SCREENS (<= 900px) */
        @media (max-width: 900px) {
          .pos-grid-container {
            padding-bottom: calc(140px + env(safe-area-inset-bottom)) !important;
          }
          .pos-dishes-grid {
            grid-template-columns: repeat(auto-fill, minmax(145px, 1fr));
            gap: 10px;
          }
          .pos-grid-container {
            grid-template-columns: minmax(0, 1fr);
          }
          .pos-cart-panel {
            display: none !important;
            position: fixed !important;
            bottom: 0 !important;
            top: auto !important;
            left: 0 !important;
            right: 0 !important;
            max-width: 520px !important;
            margin: 0 auto !important;
            z-index: 1050 !important;
            max-height: 85dvh !important;
            overflow-y: auto !important;
            border-radius: 20px 20px 0 0 !important;
            box-shadow: 0 -8px 30px rgba(0,0,0,0.3) !important;
            padding-bottom: calc(24px + env(safe-area-inset-bottom)) !important;
          }
          .pos-cart-panel.mobile-open {
            display: flex !important;
            flex-direction: column !important;
            animation: posSlideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1) !important;
          }
          .pos-cart-items-scroll {
            min-height: 140px !important;
            flex: 1 0 auto !important;
          }
          .pos-mobile-cart-bar {
            display: flex !important;
            position: fixed;
            bottom: calc(64px + env(safe-area-inset-bottom) + 8px);
            left: 12px;
            right: 12px;
            max-width: 520px;
            margin: 0 auto;
            z-index: 990;
            background: linear-gradient(135deg, #059669 0%, #10B981 100%);
            color: #FFFFFF;
            padding: 12px 18px;
            border-radius: 14px;
            box-shadow: 0 6px 22px rgba(5, 150, 105, 0.5);
            align-items: center;
            justify-content: space-between;
            cursor: pointer;
            border: 1px solid rgba(255, 255, 255, 0.25);
            transition: transform 0.15s ease;
          }
          .pos-mobile-cart-bar:active {
            transform: scale(0.98);
          }
          .pos-mobile-cart-backdrop {
            display: block !important;
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(0, 0, 0, 0.55);
            z-index: 1040;
            backdrop-filter: blur(2px);
          }
          .pos-mobile-close-btn {
            display: inline-flex !important;
          }
        }
        @media (max-width: 768px) {
          .pos-dishes-grid {
            grid-template-columns: minmax(0, 1fr) !important;
            gap: 8px !important;
          }
          .pos-dish-card {
            flex-direction: row !important;
            align-items: center !important;
            gap: 10px !important;
            padding: 8px 10px !important;
          }
          .pos-dish-card-top {
            display: flex !important;
            align-items: center !important;
            gap: 10px !important;
            flex: 1 1 auto !important;
            min-width: 0 !important;
          }
          .pos-dish-img-wrap {
            width: 56px !important;
            height: 56px !important;
            margin-bottom: 0 !important;
            flex-shrink: 0 !important;
          }
          .pos-dish-title {
            margin-bottom: 0 !important;
            font-size: 0.88rem !important;
            flex: 1 1 auto !important;
            min-width: 0 !important;
          }
          .pos-dish-actions {
            margin-top: 0 !important;
            padding-top: 0 !important;
            border-top: none !important;
            flex-shrink: 0 !important;
            max-width: 48% !important;
          }
          .pos-compact-input, .pos-compact-select {
            font-size: 16px !important;
            min-height: 38px !important;
            height: 38px !important;
          }
          .pos-cash-input {
            font-size: 16px !important;
            min-height: 36px !important;
            height: 36px !important;
          }
        }
        @media (max-width: 420px) {
          .pos-customer-inputs-grid {
            grid-template-columns: minmax(0, 1fr) !important;
          }
          .pos-cart-item-row {
            flex-wrap: wrap !important;
            gap: 8px !important;
          }
          .pos-cart-item-controls {
            width: 100%;
            justify-content: flex-end !important;
          }
        }
        @media (max-width: 360px) {
          .pos-dishes-grid {
            grid-template-columns: minmax(0, 1fr) !important;
          }
        }
        @keyframes posSlideUp {
          from { transform: translateY(100%); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
        .pos-dish-card {
          transition: all 0.15s ease;
        }
        .pos-dish-card:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 12px rgba(0,0,0,0.06);
        }
      `}</style>

      {/* ========================================================
          1. HEADER & CONTROLS
         ======================================================== */}
      <div className="pos-header-wrap" style={{
        background: '#FFFFFF',
        borderRadius: '14px',
        border: '1px solid #E2E8F0',
        padding: '10px 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '10px',
        boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            width: '36px',
            height: '36px',
            borderRadius: '10px',
            background: 'linear-gradient(135deg, #059669 0%, #10B981 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#FFFFFF'
          }}>
            <Receipt size={19} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <h1 style={{ fontSize: '1.15rem', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.02em' }}>
                Counter Quick POS
              </h1>
              <span style={{
                background: '#ECFDF5',
                color: '#059669',
                fontSize: '0.66rem',
                fontWeight: 800,
                padding: '2px 7px',
                borderRadius: '6px',
                border: '1px solid #A7F3D0'
              }}>
                ⚡ FAST BILLING
              </span>
            </div>
            <p style={{ fontSize: '0.74rem', color: '#64748B', margin: '1px 0 0 0' }}>
              Direct counter orders, instant takeaway tokens, and thermal printing.
            </p>
          </div>
        </div>

        {/* Quick Order Console Link */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={onNavigateToOrders}
            style={{
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#334155',
              fontSize: '0.76rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <ShoppingBag size={14} />
            <span>View Live Orders</span>
          </button>
        </div>
      </div>

      {/* ========================================================
          1.5. LIVE COUNTER PICKUP QUEUE (TOKENS TRACKER)
         ======================================================== */}
      {activeTokensQueue.length > 0 && (
        <div className="pos-tokens-wrap" style={{
          flexShrink: 0,
          background: '#FFFFFF',
          borderRadius: '14px',
          border: '1px solid #E2E8F0',
          padding: '10px 14px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: isTokensQueueCollapsed ? '0' : '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', minWidth: 0 }}>
              <span style={{ fontSize: '1rem' }}>⚡</span>
              <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800 }}>
                Active Tokens in Queue ({activeTokensQueue.length})
              </strong>
              <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                • Track kitchen prep & handover food
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <button
                onClick={() => setIsTokensQueueCollapsed(prev => !prev)}
                style={{
                  background: '#F1F5F9',
                  border: '1px solid #CBD5E1',
                  borderRadius: '6px',
                  padding: '3px 8px',
                  color: '#475569',
                  fontSize: '0.70rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {isTokensQueueCollapsed ? '▼ Expand Queue' : '▲ Collapse'}
              </button>
              <button
                onClick={onNavigateToOrders}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#059669',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Open Full Console →
              </button>
            </div>
          </div>

          {!isTokensQueueCollapsed && (
            <div style={{ display: 'flex', gap: '10px', overflowX: 'auto', paddingBottom: '4px' }}>
              {activeTokensQueue.map(order => {
                const isReady = order.status === 'served' || order.status === 'ready' || order.kitchen_prepared === 1 || order.kitchen_prepared === '1' || order.kitchen_prepared === true;
                const resolvedToken = resolveTakeawayToken(order);
                const orderLabel = formatOrderLabel(order);
                const tokenText = resolvedToken ? `${resolvedToken} (${orderLabel})` : orderLabel;

                return (
                  <div
                    key={order.id}
                    style={{
                      flexShrink: 0,
                      minWidth: '220px',
                      borderRadius: '12px',
                      border: isReady ? '1.5px solid #86EFAC' : '1.5px solid #BAE6FD',
                      background: isReady ? '#F0FDF4' : '#F0F9FF',
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '8px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{
                        fontWeight: 950,
                        fontSize: '1.05rem',
                        color: isReady ? '#166534' : '#0369A1',
                        letterSpacing: '0.02em'
                      }}>
                        {tokenText}
                      </span>
                      <span style={{
                        fontSize: '0.68rem',
                        fontWeight: 800,
                        padding: '2px 8px',
                        borderRadius: '6px',
                        background: isReady ? '#DCFCE7' : '#E0F2FE',
                        color: isReady ? '#15803D' : '#0284C7'
                      }}>
                        {isReady ? '🔔 READY FOR PICKUP' : '🍳 PREPARING'}
                      </span>
                    </div>

                    <div style={{ fontSize: '0.72rem', color: '#475569', display: 'flex', justifyContent: 'space-between' }}>
                      <span>{order.customer_name ? order.customer_name : `${(order.items?.length || 1)} items`}</span>
                      <span>{curr}{formatPriceNumber(order.total_amount)}</span>
                    </div>

                    <div style={{ display: 'flex', gap: '6px', marginTop: '2px' }}>
                      {isReady ? (
                        <button
                          onClick={() => {
                            const isSettled = Boolean(order.is_settled === 1 || order.is_settled === '1' || order.is_settled === true);
                            if (!isSettled) {
                              alert('Payment is not settled yet for this token. Please settle the bill in Live Orders before completing handover.');
                              if (onNavigateToOrders) onNavigateToOrders();
                              return;
                            }
                            if (onUpdateStatus) onUpdateStatus(order.id, 'completed');
                          }}
                          style={{
                            flex: 1,
                            padding: '6px 10px',
                            borderRadius: '8px',
                            border: 'none',
                            background: '#16A34A',
                            color: '#FFFFFF',
                            fontSize: '0.74rem',
                            fontWeight: 800,
                            cursor: 'pointer'
                          }}
                        >
                          ✓ Handover (Done)
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            if (onUpdateStatus) onUpdateStatus(order.id, 'served');
                          }}
                          style={{
                            flex: 1,
                            padding: '6px 10px',
                            borderRadius: '8px',
                            border: 'none',
                            background: '#0284C7',
                            color: '#FFFFFF',
                            fontSize: '0.74rem',
                            fontWeight: 800,
                            cursor: 'pointer'
                          }}
                        >
                          ✓ Mark Ready
                        </button>
                      )}
                      <button
                        onClick={() => {
                          if (onPrintBill) onPrintBill(order, order.payment_method?.toUpperCase());
                        }}
                        title="Print Customer Bill"
                        style={{
                          padding: '6px 8px',
                          borderRadius: '8px',
                          border: '1px solid #CBD5E1',
                          background: '#FFFFFF',
                          color: '#334155',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        <Printer size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================
          2. MAIN POS WORKSPACE: DISHES (LEFT) + BILLING (RIGHT)
         ======================================================== */}
      <div className="pos-grid-container">

        {/* LEFT COLUMN: FILTERS & DISH GRID */}
        <div className="pos-left-column">

          {/* Sticky Filters Header inside Left Menu Column */}
          <div className="pos-filters-sticky-wrap" style={{
            position: 'sticky',
            top: 0,
            zIndex: 10,
            background: '#F8FAFC',
            paddingTop: '2px',
            paddingBottom: '8px',
            borderBottom: '1px solid #E2E8F0',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px'
          }}>
            {/* Search & Diet Toggle Bar */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '14px',
              border: '1px solid #E2E8F0',
              padding: '12px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
            }}>
              {/* Search Input */}
              <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
                <Search size={16} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search dishes or sweets... (Press Ctrl+K)"
                  style={{
                    width: '100%',
                    padding: '9px 34px 9px 36px',
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    fontSize: '0.84rem',
                    outline: 'none',
                    background: '#F8FAFC',
                    color: '#0F172A',
                    boxSizing: 'border-box'
                  }}
                />
                {search && (
                  <button
                    onClick={() => setSearch('')}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: '#94A3B8',
                      padding: 0
                    }}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>

              {/* Diet Filter Pills & Photos Toggle */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  onClick={() => setDietFilter('all')}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: '1px solid',
                    borderColor: dietFilter === 'all' ? '#0F172A' : '#E2E8F0',
                    background: dietFilter === 'all' ? '#0F172A' : '#FFFFFF',
                    color: dietFilter === 'all' ? '#FFFFFF' : '#475569',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  All
                </button>
                {!isPureNonVegRestaurant && (
                  <button
                    onClick={() => setDietFilter(prev => prev === 'veg' ? 'all' : 'veg')}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      border: '1px solid',
                      borderColor: dietFilter === 'veg' ? '#16A34A' : '#E2E8F0',
                      background: dietFilter === 'veg' ? '#DCFCE7' : '#FFFFFF',
                      color: '#15803D',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    🟢 Pure Veg
                  </button>
                )}
                {!isPureVegRestaurant && (
                  <button
                    onClick={() => setDietFilter(prev => prev === 'nonveg' ? 'all' : 'nonveg')}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      border: '1px solid',
                      borderColor: dietFilter === 'nonveg' ? '#DC2626' : '#E2E8F0',
                      background: dietFilter === 'nonveg' ? '#FEE2E2' : '#FFFFFF',
                      color: '#B91C1C',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    🔴 Non-Veg
                  </button>
                )}
              </div>
            </div>

            {/* Category Filter Horizontal Scroll */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              overflowX: 'auto',
              paddingBottom: '4px'
            }}>
              <button
                onClick={() => setSelectedCategory('all')}
                style={{
                  padding: '7px 14px',
                  borderRadius: '10px',
                  border: '1px solid',
                  borderColor: selectedCategory === 'all' ? '#059669' : '#CBD5E1',
                  background: selectedCategory === 'all' ? '#059669' : '#FFFFFF',
                  color: selectedCategory === 'all' ? '#FFFFFF' : '#334155',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0
                }}
              >
                All Categories ({dishes.length})
              </button>
              {categories.map(cat => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  style={{
                    padding: '7px 14px',
                    borderRadius: '10px',
                    border: '1px solid',
                    borderColor: selectedCategory === cat.id ? '#059669' : '#CBD5E1',
                    background: selectedCategory === cat.id ? '#059669' : '#FFFFFF',
                    color: selectedCategory === cat.id ? '#FFFFFF' : '#334155',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}
                >
                  {cat.name}
                </button>
              ))}
              {Array.isArray(combos) && combos.length > 0 && (
                <button
                  onClick={() => setSelectedCategory('combos')}
                  style={{
                    padding: '7px 14px',
                    borderRadius: '10px',
                    border: '1px solid',
                    borderColor: selectedCategory === 'combos' ? '#059669' : '#CBD5E1',
                    background: selectedCategory === 'combos' ? '#059669' : '#FFFFFF',
                    color: selectedCategory === 'combos' ? '#FFFFFF' : '#334155',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}
                >
                  🎁 Combos ({combos.length})
                </button>
              )}
            </div>
          </div>

          {/* Dishes Grid */}
          <div className="pos-dishes-grid">
            {filteredDishes.length === 0 ? (
              <div style={{
                gridColumn: '1 / -1',
                padding: '40px 20px',
                textAlign: 'center',
                background: '#FFFFFF',
                borderRadius: '16px',
                border: '1px solid #E2E8F0',
                color: '#64748B'
              }}>
                <UtensilsCrossed size={32} color="#94A3B8" style={{ marginBottom: '8px' }} />
                <p style={{ margin: 0, fontWeight: 700, fontSize: '0.90rem' }}>No matching dishes found</p>
                <span style={{ fontSize: '0.76rem', color: '#94A3B8' }}>Try searching another keyword or select All Categories</span>
              </div>
            ) : (
              filteredDishes.map(dish => {
                const hasModifiers = modifiersEnabled !== false && !dish.isCombo && getValidDishModifiers(dish?.modifiers).length > 0;
                const fullCartCount = cart.filter(it => String(it.dish.id) === String(dish.id) && it.selectedVariant === 'full').reduce((s, it) => s + it.quantity, 0);
                const halfCartCount = cart.filter(it => String(it.dish.id) === String(dish.id) && it.selectedVariant === 'half').reduce((s, it) => s + it.quantity, 0);
                const fullItemInCart = hasModifiers ? null : cart.find(it => String(it.dish.id) === String(dish.id) && it.selectedVariant === 'full');
                const halfItemInCart = hasModifiers ? null : cart.find(it => String(it.dish.id) === String(dish.id) && it.selectedVariant === 'half');
                const hasHalfPrice = Boolean(dish.price_half && Number(dish.price_half) > 0);
                const isNonVeg = isPosItemNonVeg(dish);
                const isSoldOut = !isFlagEnabled(dish.is_available, true) || !isFlagEnabled(dish.available, true) || Boolean(dish.has_unavailable_items);

                const effectiveFullPrice = (dish.offer_price !== undefined && dish.offer_price !== null && dish.offer_price !== '' && Number(dish.offer_price) >= 0 && Number(dish.offer_price) < Number(dish.price))
                  ? Number(dish.offer_price)
                  : (Number(dish.price) || 0);
                const hasFullOffer = effectiveFullPrice < Number(dish.price);

                return (
                  <div
                    key={dish.id}
                    className="pos-dish-card"
                    style={{
                      background: '#FFFFFF',
                      borderRadius: '14px',
                      border: '1px solid #E2E8F0',
                      padding: '10px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      boxSizing: 'border-box',
                      opacity: isSoldOut ? 0.8 : 1
                    }}
                  >
                    <div className="pos-dish-card-top">
                      {/* Food Image Container with Floating Badges (Identical to Menu Page) */}
                      <div className="pos-dish-img-wrap" style={{
                        position: 'relative',
                        width: '100%',
                        height: '110px',
                        marginBottom: '8px'
                      }}>
                        <div style={{
                          width: '100%',
                          height: '100%',
                          borderRadius: '10px',
                          background: '#F8FAFC',
                          overflow: 'hidden',
                          border: '1px solid #F1F5F9'
                        }}>
                          <img
                            src={dish.isCombo ? getComboImageUrl(dish.image) : getDishImageUrl(dish.image || dish.image_url)}
                            alt={dish.name}
                            loading="lazy"
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = dish.isCombo ? '/images/default-combo.webp?v=3' : '/images/default-dish.webp';
                            }}
                          />
                        </div>

                        {/* Dietary Indicator (Floating Top-Left on Image) */}
                        <div style={{ position: 'absolute', top: '6px', left: '6px', zIndex: 2 }}>
                          <span style={{
                            width: '15px',
                            height: '15px',
                            background: '#FFFFFF',
                            border: `1.5px solid ${isNonVeg ? '#DC2626' : '#16A34A'}`,
                            borderRadius: '3px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 1px 3px rgba(0,0,0,0.18)'
                          }}>
                            <span style={{
                              width: '5px',
                              height: '5px',
                              borderRadius: '50%',
                              backgroundColor: isNonVeg ? '#DC2626' : '#16A34A'
                            }} />
                          </span>
                        </div>

                        {/* Low stock / Sold out / Combo / Special Badge (Floating Top-Right on Image) */}
                        <div style={{ position: 'absolute', top: '6px', right: '6px', zIndex: 2 }}>
                          {isSoldOut ? (
                            <span style={{ fontSize: '0.62rem', background: '#FEE2E2', color: '#B91C1C', padding: '1px 6px', borderRadius: '4px', fontWeight: 800, boxShadow: '0 1px 3px rgba(0,0,0,0.15)' }}>
                              🔴 Sold Out
                            </span>
                          ) : hasFullOffer ? (
                            <span style={{ fontSize: '0.62rem', background: '#FEF3C7', color: '#D97706', padding: '1px 6px', borderRadius: '4px', fontWeight: 800, boxShadow: '0 1px 3px rgba(0,0,0,0.15)' }}>
                              🔥 {dish.offer_badge || 'Special'}
                            </span>
                          ) : dish.isCombo ? (
                            <span style={{ fontSize: '0.62rem', background: '#FEF3C7', color: '#92400E', padding: '1px 6px', borderRadius: '4px', fontWeight: 800, boxShadow: '0 1px 3px rgba(0,0,0,0.15)' }}>
                              🎁 COMBO
                            </span>
                          ) : (dish.available === 0 && (
                            <span style={{ fontSize: '0.62rem', background: '#FEE2E2', color: '#B91C1C', padding: '1px 6px', borderRadius: '4px', fontWeight: 800, boxShadow: '0 1px 3px rgba(0,0,0,0.15)' }}>
                              Low Stock
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* Title */}
                      <strong className="pos-dish-title" style={{
                        fontSize: '0.86rem',
                        fontWeight: 800,
                        color: '#0F172A',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        lineHeight: 1.25,
                        marginBottom: '6px'
                      }}>
                        {dish.name}
                      </strong>
                    </div>

                    {/* Price & Action Buttons */}
                    <div className="pos-dish-actions" style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid #F1F5F9', minWidth: 0 }}>
                      {hasHalfPrice ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
                          {/* Half Portion Option */}
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px', minWidth: 0 }}>
                            <span style={{ fontSize: '0.72rem', color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {formatHalfLabel(dish.portion_half_label)}: <strong style={{ color: '#0F172A' }}>{curr}{formatPriceNumber(dish.price_half)}</strong>
                            </span>
                            {halfItemInCart ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '3px', flexShrink: 0 }}>
                                <button
                                  onClick={() => updateQuantity(dish.id, 'half', -1)}
                                  style={{ width: '22px', height: '22px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                >
                                  <Minus size={11} />
                                </button>
                                <span style={{ fontSize: '0.76rem', fontWeight: 800, minWidth: '14px', textAlign: 'center' }}>{halfItemInCart.quantity}</span>
                                <button
                                  onClick={() => updateQuantity(dish.id, 'half', 1)}
                                  style={{ width: '22px', height: '22px', borderRadius: '6px', border: 'none', background: '#059669', color: '#FFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                >
                                  <Plus size={11} />
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => handleDishAddClick(dish, 'half')}
                                disabled={isSoldOut}
                                style={{ padding: '3px 8px', borderRadius: '6px', border: '1px solid #E2E8F0', background: isSoldOut ? '#E2E8F0' : '#F8FAFC', color: isSoldOut ? '#64748B' : '#0F172A', fontSize: '0.70rem', fontWeight: 700, cursor: isSoldOut ? 'not-allowed' : 'pointer', opacity: isSoldOut ? 0.65 : 1, flexShrink: 0 }}
                              >
                                + {formatHalfLabel(dish.portion_half_label)}{hasModifiers && halfCartCount > 0 ? ` (${halfCartCount})` : ''}
                              </button>
                            )}
                          </div>

                          {/* Full Portion Option */}
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px', minWidth: 0 }}>
                            <span style={{ fontSize: '0.72rem', color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              Full: <strong style={{ color: '#0F172A' }}>{curr}{formatPriceNumber(effectiveFullPrice)}</strong>
                              {hasFullOffer && (
                                <del style={{ color: '#94A3B8', fontSize: '0.66rem', marginLeft: '3px' }}>{curr}{formatPriceNumber(dish.price)}</del>
                              )}
                            </span>
                            {fullItemInCart ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '3px', flexShrink: 0 }}>
                                <button
                                  onClick={() => updateQuantity(dish.id, 'full', -1)}
                                  style={{ width: '22px', height: '22px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                >
                                  <Minus size={11} />
                                </button>
                                <span style={{ fontSize: '0.76rem', fontWeight: 800, minWidth: '14px', textAlign: 'center' }}>{fullItemInCart.quantity}</span>
                                <button
                                  onClick={() => updateQuantity(dish.id, 'full', 1)}
                                  style={{ width: '22px', height: '22px', borderRadius: '6px', border: 'none', background: '#059669', color: '#FFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                >
                                  <Plus size={11} />
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => handleDishAddClick(dish, 'full')}
                                disabled={isSoldOut}
                                style={{ padding: '3px 8px', borderRadius: '6px', border: isSoldOut ? '1px solid #CBD5E1' : '1px solid #059669', background: isSoldOut ? '#E2E8F0' : '#ECFDF5', color: isSoldOut ? '#64748B' : '#065F46', fontSize: '0.70rem', fontWeight: 800, cursor: isSoldOut ? 'not-allowed' : 'pointer', opacity: isSoldOut ? 0.65 : 1, flexShrink: 0 }}
                              >
                                + Full{hasModifiers && fullCartCount > 0 ? ` (${fullCartCount})` : ''}
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        /* Standard Single Portion */
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '6px',
                          minWidth: 0
                        }}>
                          <span style={{
                            fontSize: '0.90rem',
                            fontWeight: 900,
                            color: '#0F172A',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            minWidth: 0
                          }}>
                            {curr}{formatPriceNumber(effectiveFullPrice)}
                            {hasFullOffer && (
                              <del style={{ color: '#94A3B8', fontSize: '0.70rem', fontWeight: 600, marginLeft: '4px' }}>
                                {curr}{formatPriceNumber(dish.price)}
                              </del>
                            )}
                          </span>
                          {fullItemInCart ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                              <button
                                onClick={() => updateQuantity(dish.id, 'full', -1)}
                                style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                              >
                                <Minus size={12} />
                              </button>
                              <span style={{ fontSize: '0.80rem', fontWeight: 900, minWidth: '14px', textAlign: 'center' }}>{fullItemInCart.quantity}</span>
                              <button
                                onClick={() => updateQuantity(dish.id, 'full', 1)}
                                style={{ width: '24px', height: '24px', borderRadius: '6px', border: 'none', background: '#059669', color: '#FFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                              >
                                <Plus size={12} />
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => handleDishAddClick(dish, 'full')}
                              disabled={isSoldOut}
                              style={{
                                padding: '5px 11px',
                                borderRadius: '8px',
                                border: 'none',
                                background: isSoldOut ? '#CBD5E1' : '#059669',
                                color: isSoldOut ? '#475569' : '#FFFFFF',
                                fontSize: '0.75rem',
                                fontWeight: 800,
                                cursor: isSoldOut ? 'not-allowed' : 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '3px',
                                flexShrink: 0,
                                whiteSpace: 'nowrap',
                                transition: 'all 0.15s ease'
                              }}
                            >
                              {!isSoldOut && <Plus size={12} strokeWidth={2.5} />}
                              <span>{isSoldOut ? 'Sold Out' : (hasModifiers && fullCartCount > 0 ? `Add (${fullCartCount})` : 'Add')}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* ========================================================
            RIGHT COLUMN: STICKY BILLING & PAYMENT DRAWER
           ======================================================== */}
        <div className={`pos-cart-panel ${isMobileCartOpen ? 'mobile-open' : ''}`} style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E2E8F0',
          padding: '14px 16px',
          gap: '10px',
          boxShadow: '0 4px 16px rgba(0,0,0,0.03)',
          boxSizing: 'border-box'
        }}>
          {/* Panel Header & Clear / Close Buttons */}
          <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #F1F5F9', paddingBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Receipt size={17} color="#059669" />
              <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800 }}>Active Bill / Cart</strong>
              <span style={{
                fontSize: '0.70rem',
                background: '#F1F5F9',
                color: '#475569',
                padding: '2px 7px',
                borderRadius: '10px',
                fontWeight: 700
              }}>
                {cart.reduce((s, it) => s + it.quantity, 0)} items
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              {cart.length > 0 && (
                <button
                  onClick={clearCart}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#EF4444',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '3px'
                  }}
                >
                  <Trash2 size={13} />
                  <span>Clear</span>
                </button>
              )}
              <button
                className="pos-mobile-close-btn"
                onClick={() => setIsMobileCartOpen(false)}
                style={{
                  background: '#F1F5F9',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '4px 8px',
                  color: '#475569',
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <ChevronDown size={15} />
                <span>Close</span>
              </button>
            </div>
          </div>

          {/* Order Type Toggle: Takeaway vs Dine-In Table */}
          <div style={{ flexShrink: 0, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', background: '#F8FAFC', padding: '4px', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
            <button
              onClick={() => setOrderType('takeaway')}
              style={{
                padding: '8px',
                borderRadius: '8px',
                border: 'none',
                background: orderType === 'takeaway' ? '#059669' : 'transparent',
                color: orderType === 'takeaway' ? '#FFFFFF' : '#64748B',
                fontSize: '0.76rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px'
              }}
            >
              <span>📦 Takeaway (Token)</span>
            </button>
            <button
              onClick={() => setOrderType('dine_in')}
              style={{
                padding: '8px',
                borderRadius: '8px',
                border: 'none',
                background: orderType === 'dine_in' ? '#059669' : 'transparent',
                color: orderType === 'dine_in' ? '#FFFFFF' : '#64748B',
                fontSize: '0.76rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px'
              }}
            >
              <span>{isHotelPos ? '🏨 Room Service' : isCinemaPos ? '🎬 In-Seat Order' : '🍽️ Dine-In'}</span>
            </button>
          </div>

          {/* If Dine-In / Room / Seat selected, Multi-Vertical Space Selector */}
          {orderType === 'dine_in' && (
            <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', background: '#F0FDF4', padding: '8px 12px', borderRadius: '8px', border: '1px solid #BBF7D0' }}>
              <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#166534', flexShrink: 0, whiteSpace: 'nowrap' }}>{isHotelPos ? 'Select Room:' : isCinemaPos ? 'Select Seat:' : 'Select Space:'}</span>
              {isCinemaPos && posCinemaScreens.length > 1 && (
                <select
                  aria-label="Filter Screen"
                  value={posCinemaScreenFilter}
                  onChange={e => setPosCinemaScreenFilter(e.target.value)}
                  style={{
                    padding: '5px 8px',
                    borderRadius: '6px',
                    border: '1px solid #86EFAC',
                    background: '#FFFFFF',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: '#14532D',
                    outline: 'none'
                  }}
                >
                  <option value="all">All Screens</option>
                  {posCinemaScreens
                    .filter(sc => sc.active !== false && sc.active !== 0 && sc.active !== '0')
                    .map(sc => (
                      <option key={sc.id || sc.screen_number} value={String(sc.screen_number)}>
                        Screen {sc.screen_number}
                      </option>
                    ))}
                </select>
              )}
              <select
                className="pos-compact-select"
                value={dineInSpaceOptions.length > 0 ? tableNumber : ''}
                disabled={dineInSpaceOptions.length === 0}
                onChange={e => setTableNumber(e.target.value)}
                style={{
                  flex: '1 1 120px',
                  minWidth: 0,
                  padding: '5px 8px',
                  borderRadius: '6px',
                  border: '1px solid #86EFAC',
                  background: '#FFFFFF',
                  fontSize: '0.80rem',
                  fontWeight: 800,
                  color: '#14532D',
                  outline: 'none'
                }}
              >
                {loadingPosCinema && dineInSpaceOptions.length === 0 ? (
                  <option value="">Loading cinema seats...</option>
                ) : dineInSpaceOptions.length === 0 ? (
                  <option value="">No active seats configured</option>
                ) : dineInSpaceOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
              {isCinemaPos && intervalRushEnabled && (
                <div style={{ display: 'flex', gap: '4px', width: '100%' }}>
                  <button
                    type="button"
                    onClick={() => setDeliverySlot('now')}
                    style={{
                      flex: 1,
                      padding: '5px 8px',
                      borderRadius: '6px',
                      border: deliverySlot === 'now' ? '1.5px solid #059669' : '1px solid #CBD5E1',
                      background: deliverySlot === 'now' ? '#059669' : '#FFFFFF',
                      color: deliverySlot === 'now' ? '#FFFFFF' : '#334155',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    ⚡ Serve Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliverySlot('interval')}
                    style={{
                      flex: 1,
                      padding: '5px 8px',
                      borderRadius: '6px',
                      border: deliverySlot === 'interval' ? '1.5px solid #D97706' : '1px solid #CBD5E1',
                      background: deliverySlot === 'interval' ? '#FEF3C7' : '#FFFFFF',
                      color: deliverySlot === 'interval' ? '#92400E' : '#334155',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    ⏸️ Hold for Interval
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Optional Customer Name / Phone Inputs */}
          <div className="pos-customer-inputs-grid" style={{ flexShrink: 0, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
            <div style={{ position: 'relative', minWidth: 0 }}>
              <User size={13} color="#94A3B8" style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                className="pos-compact-input"
                type="text"
                value={customerName}
                onChange={e => setCustomerName(e.target.value)}
                placeholder="Name (Optional)"
                style={{
                  width: '100%',
                  padding: '7px 8px 7px 26px',
                  borderRadius: '8px',
                  border: '1px solid #E2E8F0',
                  fontSize: '0.76rem',
                  outline: 'none',
                  boxSizing: 'border-box'
                }}
              />
            </div>
            <div style={{ position: 'relative', minWidth: 0 }}>
              <Phone size={13} color="#94A3B8" style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                className="pos-compact-input"
                type="text"
                value={customerPhone}
                onChange={e => setCustomerPhone(e.target.value)}
                placeholder="Phone (Optional)"
                style={{
                  width: '100%',
                  padding: '7px 8px 7px 26px',
                  borderRadius: '8px',
                  border: '1px solid #E2E8F0',
                  fontSize: '0.76rem',
                  outline: 'none',
                  boxSizing: 'border-box'
                }}
              />
            </div>
          </div>
          <div style={{ position: 'relative', minWidth: 0, flexShrink: 0 }}>
            <input
              className="pos-compact-input"
              type="text"
              maxLength={500}
              value={orderNotes}
              onChange={e => setOrderNotes(e.target.value)}
              placeholder="Kitchen / Packing note (e.g. Less sugar, Cake message)"
              style={{
                width: '100%',
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px dashed #CBD5E1',
                background: '#F8FAFC',
                fontSize: '0.74rem',
                color: '#0F172A',
                outline: 'none',
                boxSizing: 'border-box'
              }}
            />
          </div>

          {/* Cart Items List (Independent Scrollable Container) */}
          <div className="pos-cart-items-scroll" style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            flex: 1,
            minHeight: '70px',
            overflowY: 'auto',
            paddingRight: '4px'
          }}>
            {cart.length === 0 ? (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '24px 12px', textAlign: 'center', color: '#94A3B8' }}>
                <ShoppingBag size={28} color="#CBD5E1" style={{ marginBottom: '6px' }} />
                <p style={{ margin: 0, fontSize: '0.80rem', fontWeight: 600 }}>Cart is empty</p>
                <span style={{ fontSize: '0.70rem' }}>Tap any item from menu to add</span>
              </div>
            ) : (
              cart.map((item, idx) => (
                <div
                  className="pos-cart-item-row"
                  key={item.cartKey || `${item.dish.id}_${item.selectedVariant}_${idx}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '6px',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    background: '#F8FAFC',
                    border: '1px solid #F1F5F9'
                  }}
                >
                  <div style={{ flex: '1 1 130px', minWidth: 0, paddingRight: '6px' }}>
                    <strong style={{ fontSize: '0.80rem', color: '#0F172A', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {item.dish.name}
                    </strong>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px', flexWrap: 'wrap' }}>
                      {item.selectedVariant === 'half' && (
                        <span style={{ fontSize: '0.62rem', background: '#FEF3C7', color: '#92400E', padding: '1px 5px', borderRadius: '4px', fontWeight: 800 }}>
                          {formatHalfLabel(item.dish.portion_half_label)}
                        </span>
                      )}
                      {item.dish.isCombo && (
                        <span style={{ fontSize: '0.62rem', background: '#FEF3C7', color: '#92400E', padding: '1px 5px', borderRadius: '4px', fontWeight: 800 }}>
                          Combo
                        </span>
                      )}
                      <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                        {curr}{formatPriceNumber(item.price)} each
                      </span>
                    </div>
                    {item.dish.isCombo && item.dish.comboIncludes && (
                      <div style={{ fontSize: '0.64rem', color: '#047857', marginTop: '2px', lineHeight: 1.25, overflowWrap: 'anywhere', fontStyle: 'italic' }}>
                        📦 {item.dish.comboIncludes}
                      </div>
                    )}
                    {Array.isArray(item.modifiers) && item.modifiers.length > 0 && (
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '3px' }}>
                        {item.modifiers.map((m, mIdx) => (
                          <span key={mIdx} style={{ fontSize: '0.62rem', background: '#ECFDF5', color: '#065F46', border: '1px solid #A7F3D0', padding: '1px 5px', borderRadius: '4px', fontWeight: 700 }}>
                            + {m.name}{Number(m.price) > 0 ? ` (+${curr}${formatPriceNumber(m.price)})` : ''}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Quantity Stepper & Subtotal */}
                  <div className="pos-cart-item-controls" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    <div style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      background: '#FFFFFF',
                      border: '1px solid #CBD5E1',
                      borderRadius: '9999px',
                      padding: '2px',
                      flexShrink: 0
                    }}>
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() => updateCartQuantityByKey(item.cartKey, -1)}
                        style={{ width: '24px', height: '24px', padding: 0, borderRadius: '50%', border: '1px solid #E2E8F0', background: '#F8FAFC', color: '#0F172A', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                      >
                        <Minus size={11} />
                      </button>
                      <span style={{ fontSize: '0.78rem', fontWeight: 800, minWidth: '18px', textAlign: 'center', color: '#0F172A' }}>{item.quantity}</span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => updateCartQuantityByKey(item.cartKey, 1)}
                        style={{ width: '24px', height: '24px', padding: 0, borderRadius: '50%', border: 'none', background: '#059669', color: '#FFFFFF', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                      >
                        <Plus size={11} />
                      </button>
                    </div>

                    <strong style={{ fontSize: '0.82rem', color: '#0F172A', minWidth: '52px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {curr}{formatPriceNumber(item.price * item.quantity)}
                    </strong>

                    <button
                      type="button"
                      aria-label="Remove Item"
                      onClick={() => removeCartItemByKey(item.cartKey)}
                      style={{
                        width: '26px',
                        height: '26px',
                        padding: 0,
                        borderRadius: '50%',
                        background: '#FEE2E2',
                        border: '1px solid #FECACA',
                        color: '#DC2626',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0
                      }}
                      title="Remove Item"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Financial Breakdown */}
          <div style={{
            flexShrink: 0,
            background: '#F8FAFC',
            borderRadius: '12px',
            padding: '12px',
            border: '1px solid #E2E8F0',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.76rem', color: '#64748B' }}>
              <span>Items Subtotal:</span>
              <span>{curr}{formatPriceNumber(subtotal)}</span>
            </div>
            {isGstEnabled && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.76rem', color: '#64748B' }}>
                <span>GST (5% CGST+SGST):</span>
                <span>{curr}{formatPriceNumber(taxAmount)}</span>
              </div>
            )}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingTop: '6px',
              borderTop: '1.5px dashed #CBD5E1',
              fontSize: '1rem',
              fontWeight: 900,
              color: '#0F172A'
            }}>
              <span>Total Payable:</span>
              <span style={{ color: '#059669' }}>{curr}{formatPriceNumber(grandTotal)}</span>
            </div>
          </div>

          {/* Payment Method Selector */}
          <div style={{ flexShrink: 0 }}>
            <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '6px' }}>
              Select Upfront Payment Mode:
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
              <button
                onClick={() => setPaymentMethod('cash')}
                style={{
                  padding: '8px 4px',
                  borderRadius: '8px',
                  border: '1px solid',
                  borderColor: paymentMethod === 'cash' ? '#059669' : '#CBD5E1',
                  background: paymentMethod === 'cash' ? '#ECFDF5' : '#FFFFFF',
                  color: paymentMethod === 'cash' ? '#065F46' : '#334155',
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '3px'
                }}
              >
                <DollarSign size={15} />
                <span>💵 Cash</span>
              </button>

              <button
                onClick={() => setPaymentMethod('upi')}
                style={{
                  padding: '8px 4px',
                  borderRadius: '8px',
                  border: '1px solid',
                  borderColor: paymentMethod === 'upi' ? '#059669' : '#CBD5E1',
                  background: paymentMethod === 'upi' ? '#ECFDF5' : '#FFFFFF',
                  color: paymentMethod === 'upi' ? '#065F46' : '#334155',
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '3px'
                }}
              >
                <QrCode size={15} />
                <span>📱 UPI QR</span>
              </button>

              <button
                onClick={() => setPaymentMethod('card')}
                style={{
                  padding: '8px 4px',
                  borderRadius: '8px',
                  border: '1px solid',
                  borderColor: paymentMethod === 'card' ? '#059669' : '#CBD5E1',
                  background: paymentMethod === 'card' ? '#ECFDF5' : '#FFFFFF',
                  color: paymentMethod === 'card' ? '#065F46' : '#334155',
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '3px'
                }}
              >
                <CreditCard size={15} />
                <span>💳 Card</span>
              </button>
            </div>
          </div>

          {/* Cash Tendered & Change Return Calculator */}
          {paymentMethod === 'cash' && grandTotal > 0 && (
            <div style={{
              flexShrink: 0,
              background: '#F8FAFC',
              borderRadius: '10px',
              border: '1px solid #E2E8F0',
              padding: '8px 10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#475569' }}>
                  Cash Received:
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 700 }}>{curr}</span>
                  <input
                    className="pos-cash-input"
                    type="number"
                    value={cashTendered}
                    onChange={(e) => setCashTendered(e.target.value)}
                    placeholder={String(Math.ceil(grandTotal))}
                    style={{
                      width: '82px',
                      height: '28px',
                      padding: '0 6px',
                      borderRadius: '6px',
                      border: '1px solid #CBD5E1',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      color: '#0F172A',
                      textAlign: 'right',
                      outline: 'none',
                      background: '#FFFFFF'
                    }}
                  />
                </div>
              </div>

              {/* Quick Cash Chips */}
              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setCashTendered(String(Math.ceil(grandTotal)))}
                  style={{
                    padding: '3px 7px',
                    borderRadius: '5px',
                    border: '1px solid #CBD5E1',
                    background: Number(cashTendered) === Math.ceil(grandTotal) ? '#ECFDF5' : '#FFFFFF',
                    color: Number(cashTendered) === Math.ceil(grandTotal) ? '#059669' : '#334155',
                    fontSize: '0.66rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Exact
                </button>
                {quickCashChips.map(amt => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setCashTendered(String(amt))}
                    style={{
                      padding: '3px 7px',
                      borderRadius: '5px',
                      border: '1px solid #CBD5E1',
                      background: Number(cashTendered) === amt ? '#ECFDF5' : '#FFFFFF',
                      color: Number(cashTendered) === amt ? '#059669' : '#334155',
                      fontSize: '0.66rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    {curr}{amt}
                  </button>
                ))}
              </div>

              {/* Change Return or Balance Short Alert */}
              {Number(cashTendered) > grandTotal && (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '5px 8px',
                  borderRadius: '6px',
                  background: '#ECFDF5',
                  border: '1px solid #A7F3D0'
                }}>
                  <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#065F46' }}>
                    Change to Return:
                  </span>
                  <span style={{ fontSize: '0.82rem', fontWeight: 900, color: '#059669' }}>
                    {curr}{formatPriceNumber(Number(cashTendered) - grandTotal)}
                  </span>
                </div>
              )}
              {cashTendered !== '' && Number(cashTendered) > 0 && Number(cashTendered) < grandTotal && (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '5px 8px',
                  borderRadius: '6px',
                  background: '#FFFBEB',
                  border: '1px solid #FDE68A'
                }}>
                  <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#B45309' }}>
                    Short by:
                  </span>
                  <span style={{ fontSize: '0.82rem', fontWeight: 900, color: '#D97706' }}>
                    {curr}{formatPriceNumber(grandTotal - Number(cashTendered))}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Dynamic UPI QR Display on screen if UPI selected */}
          {paymentMethod === 'upi' && (
            upiQrDataUrl ? (
              <div style={{
                flexShrink: 0,
                background: '#F0FDF4',
                borderRadius: '12px',
                border: '1px solid #BBF7D0',
                padding: '8px 10px',
                textAlign: 'center'
              }}>
                <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#166534', display: 'block', marginBottom: '4px' }}>
                  Customer can scan with PhonePe / GPay / Paytm:
                </span>
                <img
                  src={upiQrDataUrl}
                  alt="UPI Payment QR"
                  style={{ width: '100px', height: '100px', margin: '0 auto', display: 'block', borderRadius: '8px' }}
                />
                <span style={{ fontSize: '0.68rem', color: '#15803D', fontWeight: 700, marginTop: '3px', display: 'block' }}>
                  Amount: {curr}{formatPriceNumber(grandTotal)}
                </span>
              </div>
            ) : (
              <div style={{
                flexShrink: 0,
                background: upiQrError ? '#FEF2F2' : '#FEF3C7',
                borderRadius: '12px',
                border: upiQrError ? '1px solid #FECACA' : '1px solid #FDE68A',
                padding: '10px 12px',
                fontSize: '0.74rem',
                color: upiQrError ? '#991B1B' : '#92400E',
                textAlign: 'center'
              }}>
                {upiQrError
                  ? 'Unable to render UPI QR image. Check your UPI ID format in Settings or use Cash/Card/Soundbox.'
                  : 'UPI ID not configured in Settings. Customer can pay via external soundbox / scanner or Cash.'}
              </div>
            )
          )}

          {/* Big Green Action Button: Receive Payment & Print Token */}
          <button
            onClick={handleSubmitOrder}
            disabled={cart.length === 0 || isSubmitting}
            style={{
              flexShrink: 0,
              padding: '14px',
              borderRadius: '12px',
              border: 'none',
              background: cart.length === 0 || isSubmitting ? '#94A3B8' : 'linear-gradient(135deg, #059669 0%, #10B981 100%)',
              color: '#FFFFFF',
              fontSize: '0.92rem',
              fontWeight: 900,
              cursor: cart.length === 0 || isSubmitting ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              boxShadow: cart.length === 0 || isSubmitting ? 'none' : '0 4px 14px rgba(16, 185, 129, 0.35)',
              transition: 'all 0.15s ease'
            }}
          >
            {isSubmitting ? (
              <>
                <RefreshCw size={18} className="animate-spin" />
                <span>Processing Order...</span>
              </>
            ) : (
              <>
                <Printer size={18} />
                <span>
                  {orderType === 'takeaway'
                    ? 'Pay & Generate Token'
                    : `Pay & Punch ${formatSpaceDisplayLabel(tableNumber)}`} ({curr}{formatPriceNumber(grandTotal)})
                </span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* ========================================================
          MOBILE FLOATING ACTION BAR (< 900px)
         ======================================================== */}
      {!isMobileCartOpen && (
        <div
          className="pos-mobile-cart-bar"
          onClick={() => setIsMobileCartOpen(true)}
          style={{
            background: cart.length > 0 ? 'linear-gradient(135deg, #059669 0%, #10B981 100%)' : '#0F172A'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              background: 'rgba(255, 255, 255, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 900,
              fontSize: '0.85rem'
            }}>
              {cart.reduce((s, it) => s + it.quantity, 0)}
            </div>
            <div>
              <div style={{ fontSize: '0.74rem', opacity: 0.9, fontWeight: 700 }}>
                {cart.length === 0 ? 'Active Bill (Empty)' : `${cart.reduce((s, it) => s + it.quantity, 0)} Items Added`}
              </div>
              <div style={{ fontSize: '1rem', fontWeight: 950, letterSpacing: '-0.02em', lineHeight: 1.1 }}>
                {curr}{formatPriceNumber(grandTotal)}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800, fontSize: '0.86rem' }}>
            <span>{cart.length === 0 ? 'Open Cart' : 'View Bill & Pay'}</span>
            <ArrowRight size={17} />
          </div>
        </div>
      )}

      {/* MOBILE BACKDROP OVERLAY */}
      {isMobileCartOpen && (
        <div
          className="pos-mobile-cart-backdrop"
          onClick={() => setIsMobileCartOpen(false)}
        />
      )}

      {/* ========================================================
          3. CELEBRATORY ORDER SUCCESS & TOKEN MODAL
         ======================================================== */}
      {successOrder && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.65)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 99999,
          padding: '20px'
        }}>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            padding: '24px 20px',
            maxWidth: '420px',
            width: '100%',
            maxHeight: '90dvh',
            overflowY: 'auto',
            textAlign: 'center',
            boxShadow: '0 20px 40px rgba(0,0,0,0.25)',
            boxSizing: 'border-box'
          }}>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              background: '#DCFCE7',
              color: '#16A34A',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 14px auto',
              border: '2px solid #86EFAC'
            }}>
              <CheckCircle2 size={36} />
            </div>

            <h2 style={{ fontSize: '1.25rem', fontWeight: 900, color: '#0F172A', margin: '0 0 6px 0' }}>
              Order Created & Paid!
            </h2>
            <p style={{ fontSize: '0.80rem', color: '#64748B', margin: '0 0 16px 0' }}>
              Order saved. Print Bill or KOT below if needed, or proceed to next customer.
            </p>

            {/* Token Highlight Box */}
            {successOrder.token_display && (
              <div style={{
                background: '#FEF3C7',
                border: '2px dashed #F59E0B',
                borderRadius: '14px',
                padding: '14px',
                marginBottom: '18px'
              }}>
                <span style={{ fontSize: '0.74rem', color: '#92400E', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  CUSTOMER PICKUP TOKEN
                </span>
                <div style={{ fontSize: '2.4rem', fontWeight: 950, color: '#78350F', lineHeight: 1.1, marginTop: '4px' }}>
                  {successOrder.token_display}
                </div>
              </div>
            )}

            <div style={{ fontSize: '0.84rem', color: '#334155', marginBottom: '16px', fontWeight: 600 }}>
              {formatOrderLabel(successOrder.order) && (
                <><strong>{formatOrderLabel(successOrder.order)}</strong>{' • '}</>
              )}
              {successOrder.token_display ? (
                <>Token <strong>{successOrder.token_display}</strong></>
              ) : (
                <><strong>{formatSpaceDisplayLabel(successOrder.order.table_number || '1')}</strong></>
              )}
              {' • '}
              Total Paid: <strong style={{ color: '#059669' }}>{curr}{formatPriceNumber(successOrder.order.total_amount)}</strong> ({successOrder.order.payment_method?.toUpperCase()})
            </div>

            {successOrder._priceAdjustedFrom !== undefined && (
              <div style={{
                background: '#FEF3C7',
                border: '1px solid #FDE68A',
                color: '#92400E',
                borderRadius: '10px',
                padding: '8px 12px',
                marginBottom: '12px',
                fontSize: '0.76rem',
                fontWeight: 700
              }}>
                Offer schedule changed before checkout: cart preview {curr}{formatPriceNumber(successOrder._priceAdjustedFrom)} updated to authoritative total {curr}{formatPriceNumber(successOrder._authoritativeTotal)}.
              </div>
            )}

            {/* Change to Return Banner if Cash Tendered > Total */}
            {successOrder.change_to_return > 0 && (
              <div style={{
                background: '#ECFDF5',
                border: '1.5px solid #6EE7B7',
                borderRadius: '12px',
                padding: '10px 14px',
                marginBottom: '18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between'
              }}>
                <div style={{ textAlign: 'left' }}>
                  <span style={{ fontSize: '0.72rem', color: '#065F46', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' }}>
                    💵 Return Cash to Customer
                  </span>
                  <span style={{ fontSize: '0.68rem', color: '#047857' }}>
                    Exact change balance
                  </span>
                </div>
                <strong style={{ fontSize: '1.25rem', color: '#065F46', fontWeight: 950 }}>
                  {curr}{formatPriceNumber(successOrder.change_to_return)}
                </strong>
              </div>
            )}

            {/* Print and Next Customer Buttons */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
                <button
                  onClick={() => {
                    if (onPrintBill) onPrintBill(successOrder.order, successOrder.order.payment_method?.toUpperCase());
                  }}
                  style={{
                    padding: '10px 8px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    background: '#F8FAFC',
                    color: '#334155',
                    fontSize: '0.80rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <Printer size={15} />
                  <span>Print Bill</span>
                </button>

                <button
                  onClick={() => {
                    if (onPrintKot) onPrintKot(successOrder.order);
                  }}
                  style={{
                    padding: '10px 8px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    background: '#F8FAFC',
                    color: '#334155',
                    fontSize: '0.80rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <ChefHat size={15} />
                  <span>Print KOT</span>
                </button>
              </div>

              <button
                onClick={handleCloseSuccess}
                style={{
                  padding: '12px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#059669',
                  color: '#FFFFFF',
                  fontSize: '0.88rem',
                  fontWeight: 900,
                  cursor: 'pointer'
                }}
              >
                + Next Customer (Esc)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          4. POS ADD-ONS & TOPPINGS CUSTOMIZATION MODAL
         ======================================================== */}
      {addonModalData && (() => {
        const { dish: modalDish, variant: modalVariant, availableModifiers, selectedModifiers } = addonModalData;
        const hasHalfOption = Boolean(modalDish.price_half && Number(modalDish.price_half) > 0);
        const baseModalPrice = getDishBasePrice(modalDish, modalVariant);
        const addonTotalPrice = selectedModifiers.reduce((sum, m) => sum + (Number(m.price) || 0), 0);
        const finalModalPrice = baseModalPrice + addonTotalPrice;

        const togglePosModifier = (mod) => {
          setAddonModalData(prev => {
            if (!prev) return null;
            const exists = prev.selectedModifiers.some(m => m.name === mod.name);
            return {
              ...prev,
              selectedModifiers: exists
                ? prev.selectedModifiers.filter(m => m.name !== mod.name)
                : [...prev.selectedModifiers, mod]
            };
          });
        };

        return (
          <div
            onClick={() => setAddonModalData(null)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.55)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 99998,
              padding: '16px'
            }}
          >
            <div
              onClick={e => e.stopPropagation()}
              style={{
                background: '#FFFFFF',
                borderRadius: '18px',
                padding: '20px',
                maxWidth: '420px',
                width: '100%',
                maxHeight: '90dvh',
                overflowY: 'auto',
                boxShadow: '0 20px 40px rgba(0,0,0,0.22)',
                border: '1px solid #E2E8F0',
                boxSizing: 'border-box'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', marginBottom: '12px' }}>
                <div>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#059669', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Customize Add-ons
                  </span>
                  <h3 style={{ margin: '2px 0 0 0', fontSize: '1.02rem', fontWeight: 900, color: '#0F172A' }}>
                    {modalDish.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setAddonModalData(null)}
                  style={{ width: '30px', height: '30px', borderRadius: '50%', border: '1px solid #E2E8F0', background: '#F8FAFC', color: '#475569', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <X size={15} />
                </button>
              </div>

              {hasHalfOption && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px', marginBottom: '12px' }}>
                  <button
                    type="button"
                    onClick={() => setAddonModalData(prev => prev ? { ...prev, variant: 'half' } : null)}
                    style={{
                      padding: '8px 10px',
                      borderRadius: '10px',
                      border: modalVariant === 'half' ? '1.5px solid #059669' : '1px solid #CBD5E1',
                      background: modalVariant === 'half' ? '#ECFDF5' : '#FFFFFF',
                      color: modalVariant === 'half' ? '#065F46' : '#334155',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    {formatHalfLabel(modalDish.portion_half_label)} • {curr}{formatPriceNumber(getDishBasePrice(modalDish, 'half'))}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddonModalData(prev => prev ? { ...prev, variant: 'full' } : null)}
                    style={{
                      padding: '8px 10px',
                      borderRadius: '10px',
                      border: modalVariant === 'full' ? '1.5px solid #059669' : '1px solid #CBD5E1',
                      background: modalVariant === 'full' ? '#ECFDF5' : '#FFFFFF',
                      color: modalVariant === 'full' ? '#065F46' : '#334155',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    Full • {curr}{formatPriceNumber(getDishBasePrice(modalDish, 'full'))}
                  </button>
                </div>
              )}

              <div style={{ background: '#F8FAFC', borderRadius: '12px', padding: '10px', border: '1px solid #E2E8F0', maxHeight: '220px', overflowY: 'auto', marginBottom: '14px' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', marginBottom: '8px', textTransform: 'uppercase' }}>
                  Select Toppings / Add-ons (Optional)
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {availableModifiers.map((mod, mIdx) => {
                    const checked = selectedModifiers.some(m => m.name === mod.name);
                    return (
                      <label
                        key={mIdx}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          background: checked ? '#ECFDF5' : '#FFFFFF',
                          border: checked ? '1.5px solid #059669' : '1px solid #E2E8F0',
                          cursor: 'pointer'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePosModifier(mod)}
                            style={{ width: '15px', height: '15px', accentColor: '#059669', cursor: 'pointer' }}
                          />
                          <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0F172A' }}>{mod.name}</span>
                        </div>
                        <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#059669' }}>
                          +{curr}{formatPriceNumber(mod.price)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setAddonModalData(null)}
                  style={{
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    color: '#475569',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    addToCart(modalDish, modalVariant, selectedModifiers);
                    setAddonModalData(null);
                  }}
                  style={{
                    flex: 1,
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#059669',
                    color: '#FFFFFF',
                    fontSize: '0.86rem',
                    fontWeight: 900,
                    cursor: 'pointer'
                  }}
                >
                  + Add to Bill ({curr}{formatPriceNumber(finalModalPrice)})
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
