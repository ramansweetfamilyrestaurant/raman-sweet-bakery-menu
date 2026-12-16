import React, { useState, useEffect } from 'react';
import { MapPin, Navigation, Store, CheckCircle2, ArrowRight, ArrowLeft, Upload, Loader2, AlertCircle, Sparkles, Search, ExternalLink, Compass, Map, Lock, ShieldCheck } from 'lucide-react';
import { uploadImage, updateTenantSettings, completeOnboarding } from '../../api/client';
import LocationPickerModal from '../Common/LocationPickerModal';
import { THEME_LIST, resolveTheme, isThemeAllowedForPlan } from '../../constants/themes';
import { resolveTenantCapabilities } from '../../utils/planCapabilities';
import {
  BUSINESS_TYPES,
  FOOD_TYPES,
  SERVICE_MODELS,
  DINE_IN_SUBTYPES,
  BUSINESS_TYPE_METADATA,
  FOOD_TYPE_METADATA,
  SERVICE_MODEL_METADATA,
  resolveBusinessProfile,
  resolveBannerBadge,
  resolveBusinessCategoryFromType,
  resolveServiceModelForBusinessType
} from '../../utils/businessTaxonomy';

export default function OnboardingSetup({ token, restaurantInfo, setRestaurantInfo, onComplete }) {
  const [currentStep, setCurrentStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [showMapPicker, setShowMapPicker] = useState(false);

  const hydratedRestoIdRef = React.useRef(null);
  const gpsWatchIdRef = React.useRef(null);
  const gpsTimeoutRef = React.useRef(null);
  const completeTimeoutRef = React.useRef(null);
  const geocodeAbortRef = React.useRef(null);
  const isMountedRef = React.useRef(true);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (gpsWatchIdRef.current !== null && navigator?.geolocation) {
        try { navigator.geolocation.clearWatch(gpsWatchIdRef.current); } catch {}
        gpsWatchIdRef.current = null;
      }
      if (gpsTimeoutRef.current) clearTimeout(gpsTimeoutRef.current);
      if (completeTimeoutRef.current) clearTimeout(completeTimeoutRef.current);
      if (geocodeAbortRef.current) {
        try { geocodeAbortRef.current.abort(); } catch {}
      }
    };
  }, []);

  // Form State initialized from prop or loaded data
  const [formData, setFormData] = useState(() => {
    const profile = resolveBusinessProfile(restaurantInfo || {});
    if (restaurantInfo?.id) hydratedRestoIdRef.current = restaurantInfo.id;
    return {
      name: restaurantInfo?.name || '',
      owner_name: restaurantInfo?.owner_name || '',
      tagline: restaurantInfo?.tagline || '100% Quality Food & Service',
      phone: restaurantInfo?.phone || '',
      whatsapp_number: restaurantInfo?.whatsapp_number || restaurantInfo?.phone || '',
      address: restaurantInfo?.address || '',
      city: restaurantInfo?.city || '',
      state: restaurantInfo?.state || '',
      pincode: restaurantInfo?.pincode || '',
      latitude: restaurantInfo?.latitude !== undefined && restaurantInfo?.latitude !== null ? restaurantInfo.latitude : '',
      longitude: restaurantInfo?.longitude !== undefined && restaurantInfo?.longitude !== null ? restaurantInfo.longitude : '',
      location_initialized: Boolean(restaurantInfo?.location_initialized),
      logo: restaurantInfo?.logo || '',
      openingHours: restaurantInfo?.openingHours || restaurantInfo?.opening_hours || '8:00 AM - 10:30 PM',
      resto_type: restaurantInfo?.resto_type || 'pure_veg',
      total_tables: restaurantInfo?.total_tables !== undefined && restaurantInfo?.total_tables !== null ? Number(restaurantInfo.total_tables) : 0,
      total_cabins: restaurantInfo?.total_cabins !== undefined && restaurantInfo?.total_cabins !== null ? Number(restaurantInfo.total_cabins) : 0,
      total_vip: restaurantInfo?.total_vip !== undefined && restaurantInfo?.total_vip !== null ? Number(restaurantInfo.total_vip) : 0,
      total_rooms: restaurantInfo?.total_rooms !== undefined && restaurantInfo?.total_rooms !== null ? Number(restaurantInfo.total_rooms) : 0,
      total_screens: restaurantInfo?.total_screens !== undefined && restaurantInfo?.total_screens !== null ? Number(restaurantInfo.total_screens) : 0,
      total_seats: restaurantInfo?.total_seats !== undefined && restaurantInfo?.total_seats !== null ? Number(restaurantInfo.total_seats) : 0,
      business_type: restaurantInfo?.business_type || profile.business_type || 'restaurant',
      food_type: restaurantInfo?.food_type || profile.food_type || 'pure_veg',
      service_model: restaurantInfo?.service_model || profile.service_model || 'dine_in',
      theme_color: restaurantInfo?.theme_color || 'gold'
    };
  });

  const [fieldErrors, setFieldErrors] = useState({});
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [locationStatus, setLocationStatus] = useState('');
  const [uploadingLogo, setUploadingLogo] = useState(false);

  // Authoritative Business Model resolution (Locked to registered subscription)
  const resolvedProfile = resolveBusinessProfile(formData);
  const currentServiceModel = formData.service_model || resolvedProfile.service_model || resolveBusinessCategoryFromType(formData.business_type);
  const isHotel = currentServiceModel === 'hotel' || formData.business_type === 'hotel_resort';
  const isCinema = currentServiceModel === 'cinema' || formData.business_type === 'cinema_theatre';
  const isDineIn = !isHotel && !isCinema;

  const modelInfo = isHotel
    ? {
        name: 'Hotel & Resort Dining',
        icon: '🏨',
        tag: 'HOTEL',
        subtitle: 'In-Room Guest Dining & Room Delivery',
        accent: '#3B82F6',
        bg: 'rgba(59, 130, 246, 0.12)'
      }
    : isCinema
    ? {
        name: 'Cinema & Theatre Dining',
        icon: '🎬',
        tag: 'CINEMA',
        subtitle: 'Auditorium Seat Ordering & Concessions',
        accent: '#EC4899',
        bg: 'rgba(236, 72, 153, 0.12)'
      }
    : {
        name: 'Dine-In Restaurant',
        icon: '🍽️',
        tag: 'DINE-IN',
        subtitle: 'Table QR Ordering & Physical Table Management',
        accent: '#22C55E',
        bg: 'rgba(34, 197, 94, 0.12)'
      };

  // Sync state when restaurantInfo loads asynchronously (without letting initial defaults override tenant industry!)
  useEffect(() => {
    if (restaurantInfo) {
      const profile = resolveBusinessProfile(restaurantInfo);
      const isFreshHydration = Boolean(restaurantInfo.id && hydratedRestoIdRef.current !== restaurantInfo.id);
      if (restaurantInfo.id) hydratedRestoIdRef.current = restaurantInfo.id;
      setFormData(prev => ({
        ...prev,
        name: isFreshHydration ? (restaurantInfo.name || prev.name || '') : (prev.name || restaurantInfo.name || ''),
        owner_name: isFreshHydration ? (restaurantInfo.owner_name || prev.owner_name || '') : (prev.owner_name || restaurantInfo.owner_name || ''),
        tagline: isFreshHydration ? (restaurantInfo.tagline || prev.tagline || '100% Quality Food & Service') : (prev.tagline || restaurantInfo.tagline || '100% Quality Food & Service'),
        phone: isFreshHydration ? (restaurantInfo.phone || prev.phone || '') : (prev.phone || restaurantInfo.phone || ''),
        whatsapp_number: isFreshHydration ? (restaurantInfo.whatsapp_number || restaurantInfo.phone || prev.whatsapp_number || '') : (prev.whatsapp_number || restaurantInfo.whatsapp_number || restaurantInfo.phone || ''),
        address: isFreshHydration ? (restaurantInfo.address || prev.address || '') : (prev.address || restaurantInfo.address || ''),
        city: isFreshHydration ? (restaurantInfo.city || prev.city || '') : (prev.city || restaurantInfo.city || ''),
        state: isFreshHydration ? (restaurantInfo.state || prev.state || '') : (prev.state || restaurantInfo.state || ''),
        pincode: isFreshHydration ? (restaurantInfo.pincode || prev.pincode || '') : (prev.pincode || restaurantInfo.pincode || ''),
        latitude: isFreshHydration ? (restaurantInfo.latitude !== undefined && restaurantInfo.latitude !== null ? restaurantInfo.latitude : prev.latitude) : (prev.latitude !== '' && prev.latitude !== undefined && prev.latitude !== null ? prev.latitude : (restaurantInfo.latitude ?? '')),
        longitude: isFreshHydration ? (restaurantInfo.longitude !== undefined && restaurantInfo.longitude !== null ? restaurantInfo.longitude : prev.longitude) : (prev.longitude !== '' && prev.longitude !== undefined && prev.longitude !== null ? prev.longitude : (restaurantInfo.longitude ?? '')),
        location_initialized: isFreshHydration ? (restaurantInfo.location_initialized !== undefined ? Boolean(restaurantInfo.location_initialized) : prev.location_initialized) : (prev.location_initialized || Boolean(restaurantInfo.location_initialized)),
        logo: isFreshHydration ? (restaurantInfo.logo || prev.logo || '') : (prev.logo || restaurantInfo.logo || ''),
        openingHours: isFreshHydration ? (restaurantInfo.openingHours || restaurantInfo.opening_hours || prev.openingHours || '8:00 AM - 10:30 PM') : (prev.openingHours || restaurantInfo.openingHours || restaurantInfo.opening_hours || '8:00 AM - 10:30 PM'),
        resto_type: isFreshHydration ? (restaurantInfo.resto_type || prev.resto_type || 'pure_veg') : (prev.resto_type || restaurantInfo.resto_type || 'pure_veg'),
        total_tables: restaurantInfo.total_tables !== undefined && restaurantInfo.total_tables !== null ? Number(restaurantInfo.total_tables) : (prev.total_tables || 0),
        total_cabins: restaurantInfo.total_cabins !== undefined && restaurantInfo.total_cabins !== null ? Number(restaurantInfo.total_cabins) : (prev.total_cabins || 0),
        total_vip: restaurantInfo.total_vip !== undefined && restaurantInfo.total_vip !== null ? Number(restaurantInfo.total_vip) : (prev.total_vip || 0),
        total_rooms: restaurantInfo.total_rooms !== undefined && restaurantInfo.total_rooms !== null ? Number(restaurantInfo.total_rooms) : (prev.total_rooms || 0),
        total_screens: restaurantInfo.total_screens !== undefined && restaurantInfo.total_screens !== null ? Number(restaurantInfo.total_screens) : (prev.total_screens || 0),
        total_seats: restaurantInfo.total_seats !== undefined && restaurantInfo.total_seats !== null ? Number(restaurantInfo.total_seats) : (prev.total_seats || 0),
        business_type: isFreshHydration ? (restaurantInfo.business_type || profile.business_type || 'restaurant') : (prev.business_type || restaurantInfo.business_type || profile.business_type || 'restaurant'),
        food_type: isFreshHydration ? (restaurantInfo.food_type || profile.food_type || 'pure_veg') : (prev.food_type || restaurantInfo.food_type || profile.food_type || 'pure_veg'),
        service_model: isFreshHydration ? (restaurantInfo.service_model || profile.service_model || 'dine_in') : (prev.service_model || restaurantInfo.service_model || profile.service_model || 'dine_in'),
        theme_color: isFreshHydration ? (restaurantInfo.theme_color || 'gold') : (prev.theme_color || restaurantInfo.theme_color || 'gold')
      }));
    }
  }, [restaurantInfo]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors(prev => ({ ...prev, [name]: '' }));
    }
  };

  useEffect(() => {
    if (errorMsg && typeof window !== 'undefined') {
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch {}
    }
  }, [errorMsg]);

  // Step 1 Validation
  const validateStep1 = () => {
    const errors = {};
    if (!formData.name.trim()) errors.name = 'Business Name is required';
    if (!formData.phone.trim()) {
      errors.phone = 'Phone number is required';
    } else if (formData.phone.replace(/[^0-9]/g, '').length < 10) {
      errors.phone = 'Please enter a valid 10-digit phone number';
    }
    if (!formData.address.trim()) errors.address = 'Address is required';

    if (formData.pincode && formData.pincode.replace(/[^0-9]/g, '').length !== 6) {
      errors.pincode = 'Pincode must be 6 digits';
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 && typeof window !== 'undefined') {
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch {}
    }
    return Object.keys(errors).length === 0;
  };

  // Save Step 1
  const handleSaveStep1 = async () => {
    if (!validateStep1()) return;
    setSaving(true);
    setErrorMsg('');
    try {
      const baseAddr = formData.address.trim();
      const baseLower = baseAddr.toLowerCase();
      const extraParts = [formData.city.trim(), formData.state.trim(), formData.pincode.trim()]
        .filter(part => part && !baseLower.includes(part.toLowerCase()));
      const fullAddr = [baseAddr, ...extraParts].filter(Boolean).join(', ');
      await updateTenantSettings(token, {
        name: formData.name.trim(),
        tagline: formData.tagline.trim(),
        phone: formData.phone.trim(),
        whatsapp_number: formData.whatsapp_number.trim() || formData.phone.trim(),
        address: fullAddr || baseAddr,
        city: formData.city.trim(),
        state: formData.state.trim(),
        pincode: formData.pincode.trim()
      });

      setCurrentStep(2);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to save basic details. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  // Multi-Sample Precision GPS Engine
  const handleDetectLocation = () => {
    if (!navigator.geolocation) {
      setLocationStatus('⚠️ Geolocation is not supported by your browser. Please enter coordinates manually.');
      return;
    }

    if (gpsWatchIdRef.current !== null) {
      try { navigator.geolocation.clearWatch(gpsWatchIdRef.current); } catch {}
      gpsWatchIdRef.current = null;
    }
    if (gpsTimeoutRef.current) clearTimeout(gpsTimeoutRef.current);

    setDetectingLocation(true);
    setLocationStatus('📍 Accessing high-precision GPS satellite sensor...');

    let bestReading = null;
    let finished = false;

    const finalize = (reading) => {
      if (finished) return;
      finished = true;
      if (gpsWatchIdRef.current !== null) {
        try { navigator.geolocation.clearWatch(gpsWatchIdRef.current); } catch {}
        gpsWatchIdRef.current = null;
      }
      if (gpsTimeoutRef.current) {
        clearTimeout(gpsTimeoutRef.current);
        gpsTimeoutRef.current = null;
      }
      if (!isMountedRef.current) return;
      setDetectingLocation(false);

      if (reading && reading.coords) {
        const lat = parseFloat(reading.coords.latitude.toFixed(6));
        const lon = parseFloat(reading.coords.longitude.toFixed(6));
        const accuracy = Math.round(reading.coords.accuracy || 0);

        setFormData(prev => ({
          ...prev,
          latitude: lat,
          longitude: lon,
          location_initialized: true
        }));
        setLocationStatus(`✅ GPS Fixed! Lat: ${lat}, Lng: ${lon} (Accuracy: ±${accuracy}m)`);
      } else {
        setLocationStatus('⚠️ Could not get accurate GPS lock. You can search from your business address below.');
      }
    };

    // 1. Initial High-Accuracy Fix
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!isMountedRef.current) return;
        bestReading = pos;
        if (pos.coords.accuracy && pos.coords.accuracy <= 20) {
          finalize(pos);
          return;
        }

        const startTime = Date.now();
        gpsWatchIdRef.current = navigator.geolocation.watchPosition(
          (watchPos) => {
            if (!bestReading || (watchPos.coords.accuracy && watchPos.coords.accuracy < bestReading.coords.accuracy)) {
              bestReading = watchPos;
            }
            if ((watchPos.coords.accuracy && watchPos.coords.accuracy <= 15) || (Date.now() - startTime >= 3500)) {
              finalize(bestReading);
            }
          },
          () => {
            finalize(bestReading);
          },
          { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
        );

        gpsTimeoutRef.current = setTimeout(() => {
          finalize(bestReading);
        }, 4000);
      },
      (err) => {
        if (!isMountedRef.current) return;
        if (err.code === err.PERMISSION_DENIED) {
          setLocationStatus('⚠️ GPS Permission Denied. Please enable location in browser settings or use Address Search.');
          setDetectingLocation(false);
        } else {
          finalize(null);
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  };

  // Address Geocoder fallback using OpenStreetMap Nominatim API
  const [geocodingAddress, setGeocodingAddress] = useState(false);
  const handleGeocodeAddress = async () => {
    const baseAddr = String(formData.address || '').trim();
    const baseLower = baseAddr.toLowerCase();
    const extraParts = [formData.city, formData.state, formData.pincode]
      .map(v => String(v || '').trim())
      .filter(v => v && !baseLower.includes(v.toLowerCase()));
    const queryParts = [baseAddr, ...extraParts, 'India'].filter(Boolean);
    const fullQuery = queryParts.join(', ').trim();
    if (!fullQuery || fullQuery === 'India') {
      setLocationStatus('⚠️ Please enter your Street Address and City in Step 1 to lookup coordinates.');
      return;
    }

    if (geocodeAbortRef.current) {
      try { geocodeAbortRef.current.abort(); } catch {}
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    geocodeAbortRef.current = controller;

    setGeocodingAddress(true);
    setLocationStatus('🔍 Searching coordinates from address on OpenStreetMap...');
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(fullQuery)}&limit=1`, {
        headers: { 'Accept-Language': 'en' },
        ...(controller ? { signal: controller.signal } : {})
      });
      if (!res.ok) throw new Error(`Geocoder error (${res.status})`);
      const data = await res.json();
      if (!isMountedRef.current) return;
      if (data && data.length > 0) {
        const item = data[0];
        const lat = parseFloat(parseFloat(item.lat).toFixed(6));
        const lon = parseFloat(parseFloat(item.lon).toFixed(6));
        setFormData(prev => ({
          ...prev,
          latitude: lat,
          longitude: lon,
          location_initialized: true
        }));
        setLocationStatus(`✅ Address coordinates matched: ${item.display_name.substring(0, 65)}...`);
      } else {
        setLocationStatus('⚠️ Could not find exact coordinates for this address. Try entering nearby landmark or manual lat/lng.');
      }
    } catch (e) {
      if (e?.name === 'AbortError' || !isMountedRef.current) return;
      setLocationStatus('⚠️ Address lookup failed. Please enter coordinates manually or skip for now.');
    } finally {
      if (isMountedRef.current) setGeocodingAddress(false);
    }
  };

  const hasValidStep2Coords = () => {
    const rawLat = String(formData.latitude ?? '').trim();
    const rawLng = String(formData.longitude ?? '').trim();
    if (!rawLat || !rawLng) return false;
    const latNum = Number(rawLat);
    const lngNum = Number(rawLng);
    return Number.isFinite(latNum) && Number.isFinite(lngNum) && latNum !== 0 && lngNum !== 0 && Math.abs(latNum) <= 90 && Math.abs(lngNum) <= 180;
  };

  // Save Step 2
  const handleSaveStep2 = async () => {
    if (!hasValidStep2Coords()) {
      setErrorMsg('Please detect GPS, pinpoint on map, enter valid non-zero coordinates, or click Skip GPS for Now.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      await updateTenantSettings(token, {
        latitude: Number(formData.latitude),
        longitude: Number(formData.longitude),
        location_initialized: true
      });
      setFormData(prev => ({ ...prev, location_initialized: true }));
      setCurrentStep(3);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to save location details. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  // Logo Upload
  const handleLogoUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploadingLogo(true);
    setErrorMsg('');
    try {
      const uploadRes = await uploadImage(file, 'logos', token);
      const logoUrl = typeof uploadRes === 'string'
        ? uploadRes.trim()
        : (uploadRes?.publicUrl || uploadRes?.r2ProxyUrl || uploadRes?.url || '');
      if (logoUrl) {
        setFormData(prev => ({ ...prev, logo: logoUrl }));
      } else {
        setErrorMsg('Image upload succeeded but did not return a valid URL.');
      }
    } catch (err) {
      setErrorMsg(err.message || 'Image upload failed. Please try again.');
    } finally {
      setUploadingLogo(false);
    }
  };

  // Final Step 3 Completion
  const handleCompleteSetup = async () => {
    setSaving(true);
    setErrorMsg('');
    try {
      const safeResto = (formData.food_type === 'pure_veg' ? 'pure_veg' : formData.food_type === 'non_veg' ? 'non_veg' : (formData.business_type === 'bakery_confectionery' ? 'bakery' : 'veg_nonveg'));
      const hasValidGps = hasValidStep2Coords() && Boolean(formData.location_initialized);
      const payload = {
        logo: formData.logo,
        openingHours: formData.openingHours,
        business_type: formData.business_type,
        food_type: formData.food_type,
        service_model: formData.service_model,
        resto_type: safeResto,
        theme_color: formData.theme_color,
        location_initialized: hasValidGps,
        ...(isCinema ? {
          total_screens: Math.max(0, parseInt(formData.total_screens, 10) || 0),
          total_seats: Math.max(0, parseInt(formData.total_seats, 10) || 0)
        } : isHotel ? {
          total_rooms: Math.max(0, parseInt(formData.total_rooms, 10) || 0)
        } : {
          total_tables: Math.max(0, parseInt(formData.total_tables, 10) || 0)
        })
      };

      await updateTenantSettings(token, payload);

      await completeOnboarding(token);

      setSuccessMsg('✨ Setup Complete! Loading your business dashboard...');
      completeTimeoutRef.current = setTimeout(() => {
        if (isMountedRef.current && onComplete) onComplete();
      }, 800);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to complete setup. Please try again.');
    } finally {
      if (isMountedRef.current) setSaving(false);
    }
  };

  return (
    <div style={{
      minHeight: '100dvh',
      boxSizing: 'border-box',
      background: 'linear-gradient(135deg, #05140B 0%, #0A2315 50%, #164E2A 100%)',
      color: '#F8FAFC',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px 16px',
      fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif"
    }}>
      <div style={{
        width: '100%',
        maxWidth: '620px',
        background: 'rgba(17, 44, 27, 0.95)',
        border: '1px solid rgba(223, 186, 103, 0.3)',
        borderRadius: '24px',
        boxShadow: '0 20px 50px rgba(0, 0, 0, 0.6)',
        backdropFilter: 'blur(20px)',
        overflow: 'hidden'
      }}>
        
        {/* Header */}
        <div style={{
          padding: '28px 24px 20px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          textAlign: 'center'
        }}>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '52px',
            height: '52px',
            background: 'rgba(223, 186, 103, 0.15)',
            border: '1.5px solid #DFBA67',
            borderRadius: '16px',
            color: '#DFBA67',
            marginBottom: '12px'
          }}>
            <Store size={28} />
          </div>
          <h1 style={{ fontSize: '1.45rem', fontWeight: 900, color: '#FFFFFF', margin: '0 0 6px' }}>
            Complete Your Business Setup
          </h1>
          <p style={{ fontSize: '0.84rem', color: '#94A3B8', margin: 0 }}>
            Add your basic business information before continuing to your dashboard.
          </p>

          {/* Stepper Indicator */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            marginTop: '20px',
            flexWrap: 'wrap',
            padding: '4px 0'
          }}>
            <div style={{
              display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 14px', borderRadius: '9999px',
              fontSize: '0.78rem', fontWeight: 800, flexShrink: 0, whiteSpace: 'nowrap',
              background: currentStep === 1 ? '#DFBA67' : 'rgba(255,255,255,0.08)',
              color: currentStep === 1 ? '#0A2315' : '#94A3B8'
            }}>
              <span>1</span> Basic Info
            </div>
            <div style={{ width: '20px', height: '2px', flexShrink: 0, background: currentStep >= 2 ? '#DFBA67' : 'rgba(255,255,255,0.1)' }} />
            <div style={{
              display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 14px', borderRadius: '9999px',
              fontSize: '0.78rem', fontWeight: 800, flexShrink: 0, whiteSpace: 'nowrap',
              background: currentStep === 2 ? '#DFBA67' : 'rgba(255,255,255,0.08)',
              color: currentStep === 2 ? '#0A2315' : '#94A3B8'
            }}>
              <span>2</span> Location & GPS
            </div>
            <div style={{ width: '20px', height: '2px', flexShrink: 0, background: currentStep >= 3 ? '#DFBA67' : 'rgba(255,255,255,0.1)' }} />
            <div style={{
              display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 14px', borderRadius: '9999px',
              fontSize: '0.78rem', fontWeight: 800, flexShrink: 0, whiteSpace: 'nowrap',
              background: currentStep === 3 ? '#DFBA67' : 'rgba(255,255,255,0.08)',
              color: currentStep === 3 ? '#0A2315' : '#94A3B8'
            }}>
              <span>3</span> Branding & Concept
            </div>
          </div>
        </div>

        {/* Global Messages */}
        {errorMsg && (
          <div style={{
            margin: '16px 24px 0', padding: '12px 16px', borderRadius: '12px',
            background: 'rgba(239, 68, 68, 0.15)', border: '1px solid #EF4444',
            color: '#FCA5A5', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '10px'
          }}>
            <AlertCircle size={18} />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div style={{
            margin: '16px 24px 0', padding: '12px 16px', borderRadius: '12px',
            background: 'rgba(34, 197, 94, 0.15)', border: '1px solid #22C55E',
            color: '#86EFAC', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '10px'
          }}>
            <CheckCircle2 size={18} />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Form Body */}
        <div style={{ padding: '24px' }}>
          {/* STEP 1: Basic Details */}
          {currentStep === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '6px' }}>
                  Business Name *
                </label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="e.g. Grand Bistro & Cafe"
                  style={{
                    width: '100%', padding: '12px 16px', borderRadius: '12px',
                    background: '#071A0E', border: fieldErrors.name ? '1.5px solid #EF4444' : '1px solid rgba(223, 186, 103, 0.3)',
                    color: '#FFFFFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box'
                  }}
                />
                {fieldErrors.name && <p style={{ color: '#FCA5A5', fontSize: '0.74rem', margin: '4px 0 0' }}>{fieldErrors.name}</p>}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '6px' }}>
                  Tagline
                </label>
                <input
                  type="text"
                  name="tagline"
                  value={formData.tagline}
                  onChange={handleChange}
                  placeholder="e.g. 100% Quality Food & Service"
                  style={{
                    width: '100%', padding: '12px 16px', borderRadius: '12px',
                    background: '#071A0E', border: '1px solid rgba(255, 255, 255, 0.15)',
                    color: '#FFFFFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box'
                  }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '14px' }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '6px' }}>
                    Phone Number *
                  </label>
                  <input
                    type="text"
                    name="phone"
                    value={formData.phone}
                    onChange={handleChange}
                    placeholder="e.g. 9876543210"
                    style={{
                      width: '100%', padding: '12px 16px', borderRadius: '12px',
                      background: '#071A0E', border: fieldErrors.phone ? '1.5px solid #EF4444' : '1px solid rgba(223, 186, 103, 0.3)',
                      color: '#FFFFFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box'
                    }}
                  />
                  {fieldErrors.phone && <p style={{ color: '#FCA5A5', fontSize: '0.74rem', margin: '4px 0 0' }}>{fieldErrors.phone}</p>}
                </div>

                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '6px' }}>
                    WhatsApp Ordering Number
                  </label>
                  <input
                    type="text"
                    name="whatsapp_number"
                    value={formData.whatsapp_number}
                    onChange={handleChange}
                    placeholder="Same as phone if empty"
                    style={{
                      width: '100%', padding: '12px 16px', borderRadius: '12px',
                      background: '#071A0E', border: '1px solid rgba(255, 255, 255, 0.15)',
                      color: '#FFFFFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box'
                    }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '6px' }}>
                  Address *
                </label>
                <textarea
                  name="address"
                  rows={2}
                  value={formData.address}
                  onChange={handleChange}
                  placeholder="Street address, landmark, building name..."
                  style={{
                    width: '100%', padding: '12px 16px', borderRadius: '12px',
                    background: '#071A0E', border: fieldErrors.address ? '1.5px solid #EF4444' : '1px solid rgba(223, 186, 103, 0.3)',
                    color: '#FFFFFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box', resize: 'vertical'
                  }}
                />
                {fieldErrors.address && <p style={{ color: '#FCA5A5', fontSize: '0.74rem', margin: '4px 0 0' }}>{fieldErrors.address}</p>}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))', gap: '10px' }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#94A3B8', marginBottom: '4px' }}>City</label>
                  <input
                    type="text"
                    name="city"
                    value={formData.city}
                    onChange={handleChange}
                    placeholder="City"
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', background: '#071A0E', border: '1px solid rgba(255,255,255,0.15)', color: '#FFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#94A3B8', marginBottom: '4px' }}>State</label>
                  <input
                    type="text"
                    name="state"
                    value={formData.state}
                    onChange={handleChange}
                    placeholder="State"
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', background: '#071A0E', border: '1px solid rgba(255,255,255,0.15)', color: '#FFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#94A3B8', marginBottom: '4px' }}>Pincode</label>
                  <input
                    type="text"
                    name="pincode"
                    value={formData.pincode}
                    onChange={handleChange}
                    placeholder="Pincode"
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', background: '#071A0E', border: fieldErrors.pincode ? '1.5px solid #EF4444' : '1px solid rgba(255,255,255,0.15)', color: '#FFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box' }}
                  />
                  {fieldErrors.pincode && <p style={{ color: '#FCA5A5', fontSize: '0.74rem', margin: '4px 0 0' }}>{fieldErrors.pincode}</p>}
                </div>
              </div>

              {/* Brand Luxury Theme Palette */}
              <div>
                <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#DFBA67', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  🎨 Choose Menu Luxury Theme
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '8px' }}>
                  {(() => {
                    const allowedThemesStr = resolveTenantCapabilities(restaurantInfo)?.allowed_themes || restaurantInfo?.allowed_themes || 'ALL';
                    const activeThemeKey = resolveTheme(formData.theme_color).key;
                    return THEME_LIST.map(t => {
                      const isAllowed = isThemeAllowedForPlan(t.key, allowedThemesStr);
                      const isSelected = activeThemeKey === t.key;
                      return (
                        <button
                          key={t.key}
                          type="button"
                          className="theme-choice-btn"
                          aria-pressed={isAllowed ? isSelected : undefined}
                          aria-label={!isAllowed ? `${t.name} - Plan upgrade required` : t.name}
                          onClick={() => {
                            if (!isAllowed) {
                              setErrorMsg(`'${t.name}' theme requires a higher plan. You can upgrade anytime after setup.`);
                              return;
                            }
                            setErrorMsg('');
                            setFormData(prev => ({ ...prev, theme_color: t.key }));
                          }}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '8px 10px',
                            borderRadius: '10px',
                            border: isSelected ? `2px solid ${t.accent}` : '1px solid rgba(255,255,255,0.12)',
                            background: isSelected ? 'rgba(223, 186, 103, 0.15)' : (isAllowed ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.015)'),
                            opacity: isAllowed ? 1 : 0.6,
                            cursor: isAllowed ? 'pointer' : 'not-allowed',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <span style={{
                            width: '18px',
                            height: '18px',
                            borderRadius: '50%',
                            background: t.color,
                            border: `2.5px solid ${t.accent}`,
                            flexShrink: 0
                          }} />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <strong style={{ fontSize: '0.74rem', color: isSelected ? '#DFBA67' : '#FFFFFF', display: 'flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name.split(' ')[0]}</span>
                              {!isAllowed && <Lock size={11} color="#FBBF24" style={{ flexShrink: 0 }} />}
                            </strong>
                            <span style={{ fontSize: '0.64rem', color: '#94A3B8', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {!isAllowed ? 'Plan Upgrade' : t.desc.split('/')[0]}
                            </span>
                          </div>
                        </button>
                      );
                    });
                  })()}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '12px' }}>
                <button
                  type="button"
                  onClick={handleSaveStep1}
                  disabled={saving}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '8px',
                    padding: '12px 28px', borderRadius: '14px', border: 'none',
                    background: 'linear-gradient(135deg, #DFBA67 0%, #C89F43 100%)',
                    color: '#0A2315', fontWeight: 900, fontSize: '0.9rem', cursor: 'pointer',
                    boxShadow: '0 4px 15px rgba(223, 186, 103, 0.35)'
                  }}
                >
                  {saving ? <Loader2 size={18} className="animate-spin" /> : <>Save & Continue <ArrowRight size={18} /></>}
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Location */}
          {currentStep === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div style={{
                padding: '16px', borderRadius: '14px', background: 'rgba(223, 186, 103, 0.1)',
                border: '1px solid rgba(223, 186, 103, 0.3)', color: '#DFBA67', fontSize: '0.82rem', lineHeight: 1.5
              }}>
                <strong style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.88rem', color: '#DFBA67', marginBottom: '4px' }}>
                  <Navigation size={18} /> High-Precision GPS Location Setup
                </strong>
                Accurate coordinates ensure customers can only place orders when physically present at your business premises. You can detect via live device GPS or search your address.
              </div>

              {/* Action Buttons: Auto GPS + Address Search */}
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  type="button"
                  onClick={handleDetectLocation}
                  disabled={detectingLocation || geocodingAddress}
                  style={{
                    flex: '1 1 180px',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                    padding: '14px 18px', borderRadius: '14px', border: 'none',
                    background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                    color: '#FFFFFF', fontWeight: 900, fontSize: '0.88rem', cursor: 'pointer',
                    boxShadow: '0 4px 15px rgba(2, 132, 199, 0.4)'
                  }}
                >
                  {detectingLocation ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />
                      Detecting GPS...
                    </>
                  ) : (
                    <>
                      <Compass size={18} />
                      🎯 Auto Detect GPS
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowMapPicker(true)}
                  style={{
                    flex: '1 1 180px',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                    padding: '14px 18px', borderRadius: '14px', border: '1px solid #DFBA67',
                    background: 'linear-gradient(135deg, #DFBA67 0%, #C89F43 100%)',
                    color: '#0A2315', fontWeight: 900, fontSize: '0.88rem', cursor: 'pointer',
                    boxShadow: '0 4px 15px rgba(223, 186, 103, 0.35)'
                  }}
                >
                  <Map size={18} />
                  🗺️ Interactive Map & Pinpoint
                </button>

                <button
                  type="button"
                  onClick={handleGeocodeAddress}
                  disabled={detectingLocation || geocodingAddress}
                  style={{
                    flex: '1 1 180px',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                    padding: '14px 18px', borderRadius: '14px', border: '1px solid rgba(223, 186, 103, 0.4)',
                    background: 'rgba(223, 186, 103, 0.12)',
                    color: '#DFBA67', fontWeight: 800, fontSize: '0.88rem', cursor: 'pointer'
                  }}
                >
                  {geocodingAddress ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />
                      Searching Address...
                    </>
                  ) : (
                    <>
                      <Search size={18} />
                      📍 Search Address
                    </>
                  )}
                </button>
              </div>

              {locationStatus && (
                <div style={{
                  padding: '10px 14px', borderRadius: '10px',
                  background: locationStatus.includes('✅') ? 'rgba(34, 197, 94, 0.12)' : 'rgba(234, 179, 8, 0.12)',
                  border: locationStatus.includes('✅') ? '1px solid rgba(34, 197, 94, 0.3)' : '1px solid rgba(234, 179, 8, 0.3)',
                  fontSize: '0.82rem', fontWeight: 700,
                  color: locationStatus.includes('✅') ? '#86EFAC' : '#FDE047',
                  textAlign: 'center'
                }}>
                  {locationStatus}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '14px' }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '6px' }}>Latitude</label>
                  <input
                    type="number"
                    step="any"
                    name="latitude"
                    value={formData.latitude}
                    onChange={handleChange}
                    placeholder="e.g. 28.6139"
                    style={{ width: '100%', padding: '12px 16px', borderRadius: '12px', background: '#071A0E', border: '1px solid rgba(255,255,255,0.15)', color: '#FFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '6px' }}>Longitude</label>
                  <input
                    type="number"
                    step="any"
                    name="longitude"
                    value={formData.longitude}
                    onChange={handleChange}
                    placeholder="e.g. 77.2090"
                    style={{ width: '100%', padding: '12px 16px', borderRadius: '12px', background: '#071A0E', border: '1px solid rgba(255,255,255,0.15)', color: '#FFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              {/* Verify on Google Maps preview */}
              {hasValidStep2Coords() && (
                <div style={{ display: 'flex', justifyContent: 'center', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => setShowMapPicker(true)}
                    style={{
                      background: 'none', border: 'none', color: '#DFBA67', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px', textDecoration: 'underline'
                    }}
                  >
                    🗺️ Open Map Editor
                  </button>
                  <a
                    href={`https://www.google.com/maps?q=${formData.latitude},${formData.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '6px',
                      color: '#38BDF8', fontSize: '0.8rem', fontWeight: 800, textDecoration: 'none'
                    }}
                  >
                    Google Maps Pin <ExternalLink size={13} />
                  </a>
                </div>
              )}

              {/* Location Picker Modal */}
              <LocationPickerModal
                isOpen={showMapPicker}
                onClose={() => setShowMapPicker(false)}
                initialLat={hasValidStep2Coords() ? Number(formData.latitude) : undefined}
                initialLng={hasValidStep2Coords() ? Number(formData.longitude) : undefined}
                initialAddress={`${formData.address || ''} ${formData.city || ''} ${formData.state || ''} ${formData.pincode || ''}`.trim()}
                onSave={(loc) => {
                  setFormData(prev => ({
                    ...prev,
                    latitude: loc.latitude,
                    longitude: loc.longitude,
                    location_initialized: true
                  }));
                  setLocationStatus(`✅ Location pinned on map! Lat: ${loc.latitude}, Lng: ${loc.longitude}`);
                }}
              />

              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginTop: '12px' }}>
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '8px',
                    padding: '12px 22px', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.2)',
                    background: 'rgba(255,255,255,0.06)', color: '#E2E8F0', fontWeight: 700, fontSize: '0.86rem', cursor: 'pointer'
                  }}
                >
                  <ArrowLeft size={16} /> Back
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setFormData(prev => ({ ...prev, location_initialized: hasValidStep2Coords() && prev.location_initialized }));
                      setCurrentStep(3);
                    }}
                    disabled={saving}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '6px',
                      padding: '12px 18px', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.2)',
                      background: 'transparent', color: '#94A3B8', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer'
                    }}
                  >
                    Skip GPS for Now
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveStep2}
                    disabled={saving}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '8px',
                      padding: '12px 28px', borderRadius: '14px', border: 'none',
                      background: 'linear-gradient(135deg, #DFBA67 0%, #C89F43 100%)',
                      color: '#0A2315', fontWeight: 900, fontSize: '0.9rem', cursor: 'pointer',
                      boxShadow: '0 4px 15px rgba(223, 186, 103, 0.35)'
                    }}
                  >
                    {saving ? <Loader2 size={18} className="animate-spin" /> : <>Save & Continue <ArrowRight size={18} /></>}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Branding */}
          {currentStep === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '8px' }}>Brand / Outlet Logo</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                  <div style={{
                    width: '74px', height: '74px', borderRadius: '16px', background: '#071A0E',
                    border: '1.5px solid rgba(223, 186, 103, 0.4)', overflow: 'hidden',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                  }}>
                    {formData.logo ? (
                      <img src={formData.logo} alt="Logo Preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <Store size={32} color="#94A3B8" />
                    )}
                  </div>
                  <label style={{
                    display: 'inline-flex', alignItems: 'center', gap: '8px',
                    padding: '12px 20px', borderRadius: '12px', background: 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(255,255,255,0.2)', color: '#FFFFFF', fontWeight: 700,
                    fontSize: '0.84rem', cursor: uploadingLogo ? 'wait' : 'pointer',
                    opacity: uploadingLogo ? 0.7 : 1
                  }}>
                    {uploadingLogo ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
                    {uploadingLogo ? 'Uploading...' : 'Upload Logo'}
                    <input type="file" accept="image/*" disabled={uploadingLogo} onChange={handleLogoUpload} style={{ display: 'none' }} />
                  </label>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '6px' }}>Opening Hours</label>
                <input
                  type="text"
                  name="openingHours"
                  value={formData.openingHours}
                  onChange={handleChange}
                  placeholder="e.g. 8:00 AM - 10:30 PM"
                  style={{ width: '100%', padding: '12px 16px', borderRadius: '12px', background: '#071A0E', border: '1px solid rgba(255,255,255,0.15)', color: '#FFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box' }}
                />
              </div>

              {/* Authoritative Business Profile & Model (Locked to Registered Subscription) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', background: '#071A0E', padding: '16px', borderRadius: '16px', border: '1px solid rgba(223, 186, 103, 0.3)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <strong style={{ fontSize: '0.86rem', color: '#DFBA67', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '6px' }}>
                    🏢 Business Profile & Model
                  </strong>
                  <span style={{
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    color: '#86EFAC',
                    background: 'rgba(34, 197, 94, 0.15)',
                    border: '1px solid rgba(34, 197, 94, 0.3)',
                    padding: '2px 8px',
                    borderRadius: '6px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}>
                    <Lock size={11} /> Locked by Plan
                  </span>
                </div>

                {/* Locked Business Model Card */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  background: modelInfo.bg,
                  border: `1px solid ${modelInfo.accent}40`,
                  boxSizing: 'border-box'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
                    <div style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '10px',
                      background: 'rgba(0,0,0,0.3)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '1.4rem',
                      flexShrink: 0
                    }}>
                      {modelInfo.icon}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.90rem', fontWeight: 800, color: '#FFFFFF' }}>
                          {modelInfo.name}
                        </span>
                        <span style={{
                          fontSize: '0.62rem',
                          fontWeight: 900,
                          color: modelInfo.accent,
                          background: 'rgba(0,0,0,0.4)',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          border: `1px solid ${modelInfo.accent}60`
                        }}>
                          {modelInfo.tag}
                        </span>
                      </div>
                      <span style={{ fontSize: '0.72rem', color: '#CBD5E1', display: 'block', marginTop: '2px' }}>
                        {modelInfo.subtitle}
                      </span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#94A3B8', fontSize: '0.70rem', fontStyle: 'italic', flexShrink: 0 }}>
                    <ShieldCheck size={14} color="#86EFAC" /> Active
                  </div>
                </div>

                {/* Sub-Concept Selector (Dine-In Only) + Food Dietary Type */}
                <div style={{ display: 'grid', gridTemplateColumns: isDineIn ? 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))' : 'minmax(0, 1fr)', gap: '12px' }}>
                  {isDineIn && (
                    <div style={{ minWidth: 0 }}>
                      <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '4px' }}>
                        Outlet Concept (Optional)
                      </label>
                      <select
                        name="business_type"
                        value={formData.business_type || 'restaurant'}
                        onChange={(e) => {
                          const newBiz = e.target.value;
                          const safeResto = (formData.food_type === 'pure_veg' ? 'pure_veg' : formData.food_type === 'veg_nonveg' ? 'veg_nonveg' : (newBiz === 'bakery_confectionery' ? 'bakery' : 'pure_veg'));
                          setFormData(prev => ({
                            ...prev,
                            business_type: newBiz,
                            service_model: 'dine_in',
                            resto_type: safeResto
                          }));
                        }}
                        style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', background: '#0A2315', border: '1px solid rgba(223, 186, 103, 0.4)', color: '#FFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box' }}
                      >
                        {DINE_IN_SUBTYPES.map(type => (
                          <option key={type} value={type}>
                            {BUSINESS_TYPE_METADATA[type]?.icon || '🍽️'} {BUSINESS_TYPE_METADATA[type]?.label || type}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Control: Food Dietary Type */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '4px' }}>
                      Food Dietary Type
                    </label>
                    <select
                      name="food_type"
                      value={formData.food_type || 'pure_veg'}
                      onChange={(e) => {
                        const newFood = e.target.value;
                        const safeResto = (newFood === 'pure_veg' ? 'pure_veg' : newFood === 'non_veg' ? 'non_veg' : (formData.business_type === 'bakery_confectionery' ? 'bakery' : 'veg_nonveg'));
                        setFormData(prev => ({
                          ...prev,
                          food_type: newFood,
                          resto_type: safeResto
                        }));
                      }}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', background: '#0A2315', border: '1px solid rgba(223, 186, 103, 0.4)', color: '#FFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box' }}
                    >
                      {FOOD_TYPES.map(type => (
                        <option key={type} value={type}>
                          {FOOD_TYPE_METADATA[type]?.icon || '🥗'} {FOOD_TYPE_METADATA[type]?.label || type}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Initial Space Capacities */}
                <div style={{ display: 'grid', gridTemplateColumns: isCinema ? '1fr 1fr' : '1fr', gap: '12px', marginTop: '12px' }}>
                  {isCinema ? (
                    <>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '4px' }}>
                          Auditorium Screens
                        </label>
                        <input
                          type="number"
                          name="total_screens"
                          min="0"
                          max="100"
                          value={formData.total_screens ?? 0}
                          onChange={(e) => setFormData(prev => ({ ...prev, total_screens: e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0) }))}
                          style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', background: '#0A2315', border: '1px solid rgba(223, 186, 103, 0.4)', color: '#FFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box' }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '4px' }}>
                          Total Theatre Seats
                        </label>
                        <input
                          type="number"
                          name="total_seats"
                          min="0"
                          max="10000"
                          value={formData.total_seats ?? 0}
                          onChange={(e) => setFormData(prev => ({ ...prev, total_seats: e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0) }))}
                          style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', background: '#0A2315', border: '1px solid rgba(223, 186, 103, 0.4)', color: '#FFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box' }}
                        />
                      </div>
                    </>
                  ) : isHotel ? (
                    <div>
                      <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '4px' }}>
                        Total Guest Rooms / Suites
                      </label>
                      <input
                        type="number"
                        name="total_rooms"
                        min="0"
                        max="1000"
                        value={formData.total_rooms ?? 0}
                        onChange={(e) => setFormData(prev => ({ ...prev, total_rooms: e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0) }))}
                        style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', background: '#0A2315', border: '1px solid rgba(223, 186, 103, 0.4)', color: '#FFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box' }}
                      />
                    </div>
                  ) : (
                    <div>
                      <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 800, color: '#E2E8F0', marginBottom: '4px' }}>
                        Total Dining Tables
                      </label>
                      <input
                        type="number"
                        name="total_tables"
                        min="0"
                        max="500"
                        value={formData.total_tables ?? 0}
                        onChange={(e) => setFormData(prev => ({ ...prev, total_tables: e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0) }))}
                        style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', background: '#0A2315', border: '1px solid rgba(223, 186, 103, 0.4)', color: '#FFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box' }}
                      />
                    </div>
                  )}
                </div>

                {/* Live Preview (Zero Contradiction Guarantee) */}
                <div style={{
                  padding: '10px 14px',
                  background: 'rgba(223, 186, 103, 0.08)',
                  borderRadius: '12px',
                  border: '1px dashed rgba(223, 186, 103, 0.35)',
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px'
                }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#DFBA67', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    {BUSINESS_TYPE_METADATA[formData.business_type]?.icon || modelInfo.icon} {BUSINESS_TYPE_METADATA[formData.business_type]?.label?.replace(/\s*\(.*\)/, '') || modelInfo.name}
                  </span>
                  <span style={{ color: 'rgba(255,255,255,0.3)' }}>•</span>
                  <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#86EFAC', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    {FOOD_TYPE_METADATA[formData.food_type]?.icon || '🟢'} {FOOD_TYPE_METADATA[formData.food_type]?.label || formData.food_type}
                  </span>
                  <span style={{ color: 'rgba(255,255,255,0.3)' }}>•</span>
                  <span style={{
                    fontSize: '0.70rem',
                    fontWeight: 900,
                    color: '#93C5FD',
                    background: 'rgba(59, 130, 246, 0.15)',
                    border: '1px solid rgba(59, 130, 246, 0.3)',
                    padding: '2px 8px',
                    borderRadius: '6px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}>
                    🏷️ {resolveBannerBadge(formData) || BUSINESS_TYPE_METADATA[formData.business_type]?.banner_badge || modelInfo.name}
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginTop: '12px' }}>
                <button
                  type="button"
                  onClick={() => setCurrentStep(2)}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '8px',
                    padding: '12px 20px', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.2)',
                    background: 'rgba(255,255,255,0.06)', color: '#E2E8F0', fontWeight: 700, fontSize: '0.86rem', cursor: 'pointer'
                  }}
                >
                  <ArrowLeft size={16} /> Back
                </button>
                <button
                  type="button"
                  onClick={handleCompleteSetup}
                  disabled={saving}
                  style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', flex: '1 1 200px',
                    padding: '14px 20px', borderRadius: '14px', border: 'none',
                    background: 'linear-gradient(135deg, #15803D 0%, #22C55E 100%)',
                    color: '#FFFFFF', fontWeight: 900, fontSize: '0.94rem', cursor: 'pointer',
                    boxShadow: '0 4px 20px rgba(34, 197, 94, 0.4)'
                  }}
                >
                  {saving ? <Loader2 size={18} className="animate-spin" /> : <><Sparkles size={18} /> Complete Setup & Open Dashboard</>}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
