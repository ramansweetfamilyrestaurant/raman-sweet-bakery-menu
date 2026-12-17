import React, { useState, useEffect, useRef } from 'react';
import {
  MapPin,
  Navigation,
  ShieldCheck,
  AlertCircle,
  RotateCcw,
  UserCheck,
  Clock,
  CheckCircle2,
  X,
  Compass,
  Smartphone,
  Info,
  Radio,
  XCircle,
  Sparkles
} from 'lucide-react';
import { verifyCustomerLocationApi, requestStaffPresenceVerification, fetchPresenceStatus } from '../api/client';
import { isValidQrTokenFormat } from '../utils/qrSecurity';

export default function PresenceVerificationModal({
  isOpen,
  onClose,
  restaurantInfo,
  tableNumber = '1',
  spaceType = '',
  tableToken = '',
  tableLabel = '',
  presencePolicy = {},
  onVerified,
  initialAction = 'auto', // 'auto' | 'gps' | 'staff'
  lang = 'en'
}) {
  const mode = String(
    presencePolicy?.mode || restaurantInfo?.table_verification_mode || 'GPS_WITH_STAFF_FALLBACK'
  ).trim().toUpperCase();
  const allowedMethods = Array.isArray(presencePolicy?.allowed_methods) && presencePolicy.allowed_methods.length > 0
    ? presencePolicy.allowed_methods.map(m => String(m).trim().toUpperCase())
    : (mode === 'STAFF_ONLY'
      ? ['STAFF']
      : mode === 'QR_ONLY'
        ? ['QR']
        : mode === 'GPS_ONLY'
          ? ['GPS']
          : ['GPS', 'STAFF']);
  const isStaffAllowed = presencePolicy?.staff_fallback_allowed !== false && allowedMethods.includes('STAFF');
  const isGpsAllowed = allowedMethods.includes('GPS') || allowedMethods.includes('QR');
  const initialTimeoutSec = Number(presencePolicy?.staff_timeout_seconds || restaurantInfo?.staff_verification_timeout_seconds) || 120;

  const activeSpace = (spaceType || String(restaurantInfo?.table_prefix || 'table')).toLowerCase();
  const rBiz = String(restaurantInfo?.business_type || '').toLowerCase();
  const rSvc = String(restaurantInfo?.service_model || '').toLowerCase();
  const explicitSpaceParam = String(spaceType || '').trim().toLowerCase();
  const isExplicitDining = ['table', 'cabin', 'vip'].includes(explicitSpaceParam);
  const isCounter = activeSpace === 'counter' || String(tableNumber || '').trim().toLowerCase() === 'counter';
  const isHot = !isCounter && !isExplicitDining && (
    activeSpace === 'room' ||
    String(tableNumber || '').toLowerCase().includes('room') ||
    rBiz === 'hotel_resort' || rSvc === 'hotel' || rSvc === 'in_room_dining'
  );
  const isCin = !isCounter && !isHot && !isExplicitDining && (
    activeSpace === 'cinema_seat' ||
    activeSpace === 'cinema' ||
    String(tableNumber || '').toLowerCase().includes('screen') ||
    String(tableNumber || '').toLowerCase().includes('seat') ||
    rBiz === 'cinema_theatre' || rSvc === 'cinema' || rSvc === 'seat_service'
  );
  const payloadSpaceType = explicitSpaceParam || (
    isCounter ? 'counter' : isCin ? 'cinema_seat' : isHot ? 'room' : 'table'
  );
  const isHi = lang === 'hi';

  const modalTitle = isCounter
    ? (isHi ? 'काउंटर ऑर्डर सत्यापन' : 'Counter Presence Verification')
    : isCin
      ? (isHi ? 'सिनेमा सीट सत्यापन' : 'Cinema Seat Verification')
      : isHot
        ? (isHi ? 'रूम उपस्थिति सत्यापन' : 'Room Presence Verification')
        : (isHi ? 'टेबल उपस्थिति सत्यापन' : 'Table Presence Verification');

  const confirmSubtitle = isCounter
    ? (isHi ? 'काउंटर पर अपनी उपस्थिति की पुष्टि करें' : 'Confirm your presence at the counter')
    : isCin
      ? (isHi ? 'अपनी सीट पर उपस्थिति की पुष्टि करें' : 'Confirm your presence at your seat')
      : isHot
        ? (isHi ? 'अपने रूम में उपस्थिति की पुष्टि करें' : 'Confirm your presence in the room')
        : (isHi ? 'अपनी टेबल उपस्थिति की पुष्टि करें' : 'Confirm your table presence');

  const orderPlacingText = isCounter
    ? (isHi ? 'आपका काउंटर ऑर्डर भेजा जा रहा है...' : 'Placing your counter order now...')
    : isCin
      ? (isHi ? 'आपका सीट ऑर्डर भेजा जा रहा है...' : 'Placing your seat order now...')
      : isHot
        ? (isHi ? 'आपका रूम ऑर्डर भेजा जा रहा है...' : 'Placing your room order now...')
        : (isHi ? 'आपका टेबल ऑर्डर भेजा जा रहा है...' : 'Placing your table order now...');

  const staffAskLabel = isHot
    ? (isHi ? 'फ्रंट डेस्क से वेरीफाई कराएं' : 'Ask Front Desk to Verify')
    : isCin
      ? (isHi ? 'थिएटर स्टाफ से वेरीफाई कराएं' : 'Ask Theatre Usher to Verify')
      : (isHi ? 'स्टाफ से वेरीफाई कराएं' : 'Ask Staff to Verify');

  // State Machine:
  // 'GPS_PROMPT' | 'GPS_ACQUIRING' | 'GPS_FAILED' | 'STAFF_REQUESTING' | 'STAFF_WAITING' | 'STAFF_REJECTED' | 'STAFF_EXPIRED' | 'VERIFIED'
  const [viewState, setViewState] = useState('GPS_PROMPT');
  const [errorMessage, setErrorMessage] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [accuracyVal, setAccuracyVal] = useState(null);
  const [distanceVal, setDistanceVal] = useState(null);
  const [staffExpirySeconds, setStaffExpirySeconds] = useState(initialTimeoutSec);
  const [activeVerificationToken, setActiveVerificationToken] = useState('');
  const [geofenceWarningState, setGeofenceWarningState] = useState(null);
  const showPermissionExplanation = restaurantInfo?.show_permission_explanation !== false;

  const isMountedRef = useRef(true);
  const attemptSeqRef = useRef(0);
  const isAcquiringGpsRef = useRef(false);
  const isRequestingStaffRef = useRef(false);
  const gpsWatchdogRef = useRef(null);
  const pollTimerRef = useRef(null);
  const countdownTimerRef = useRef(null);
  const verifiedTimeoutRef = useRef(null);
  const staffExpiresAtMsRef = useRef(0);

  const hasExplicitGpsCoords = Boolean(
    restaurantInfo?.latitude != null &&
    restaurantInfo?.longitude != null &&
    !Number.isNaN(Number(restaurantInfo.latitude)) &&
    !Number.isNaN(Number(restaurantInfo.longitude)) &&
    Number(restaurantInfo.latitude) !== 0 &&
    Number(restaurantInfo.longitude) !== 0
  );
  const isGpsReadyFlag = restaurantInfo?.gps_configured !== undefined
    ? Boolean(restaurantInfo.gps_configured)
    : (restaurantInfo?.latitude === undefined && restaurantInfo?.longitude === undefined
      ? Boolean(restaurantInfo?.location_initialized === true || restaurantInfo?.location_initialized === 1 || restaurantInfo?.location_initialized === '1' || restaurantInfo?.location_initialized === 'true')
      : hasExplicitGpsCoords);
  const hasConfiguredGps = Boolean(mode !== 'QR_ONLY' && mode !== 'STAFF_ONLY' && isGpsReadyFlag);

  // Initialize or reset view on open
  useEffect(() => {
    isMountedRef.current = true;

    if (!isOpen) {
      attemptSeqRef.current += 1;
      cleanupAllTimers();
      return () => {
        isMountedRef.current = false;
      };
    }

    const prevOverflow = typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        handleCancelAndClose();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', handleEsc);
    }

    setErrorMessage('');
    setRejectionReason('');
    setGeofenceWarningState(null);
    setStaffExpirySeconds(initialTimeoutSec);

    if (initialAction === 'staff' || mode === 'STAFF_ONLY') {
      handleRequestStaff();
    } else if (!hasConfiguredGps || mode === 'QR_ONLY') {
      // If restaurant has no GPS configured or is QR_ONLY, verify immediately via authoritative QR token
      handleAcquireGps();
    } else if (!showPermissionExplanation) {
      // Skip explanation modal and request browser GPS directly when disabled by business
      handleAcquireGps();
    } else if (typeof navigator !== 'undefined' && navigator.permissions && navigator.permissions.query) {
      // If browser already granted permission, acquire smoothly without extra tap
      const openSeq = attemptSeqRef.current;
      navigator.permissions.query({ name: 'geolocation' }).then((result) => {
        if (!isMountedRef.current || openSeq !== attemptSeqRef.current) return;
        if (result.state === 'granted') {
          handleAcquireGps();
        } else {
          setViewState('GPS_PROMPT');
        }
      }).catch(() => {
        if (isMountedRef.current && openSeq === attemptSeqRef.current) setViewState('GPS_PROMPT');
      });
    } else {
      // Require explicit user tap so modern mobile browsers reliably trigger the native permission prompt
      setViewState('GPS_PROMPT');
    }

    return () => {
      isMountedRef.current = false;
      attemptSeqRef.current += 1;
      cleanupAllTimers();
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', handleEsc);
      }
      if (typeof document !== 'undefined') {
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [isOpen]);

  const cleanupAllTimers = () => {
    if (gpsWatchdogRef.current) {
      clearTimeout(gpsWatchdogRef.current);
      gpsWatchdogRef.current = null;
    }
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (verifiedTimeoutRef.current) {
      clearTimeout(verifiedTimeoutRef.current);
      verifiedTimeoutRef.current = null;
    }
    isAcquiringGpsRef.current = false;
    isRequestingStaffRef.current = false;
  };

  if (!isOpen) return null;

  // --------------------------------------------------------------------------
  // 1. GPS VERIFICATION HANDLER
  // --------------------------------------------------------------------------
  const handleAcquireGps = () => {
    if (isAcquiringGpsRef.current) return;
    cleanupAllTimers();
    const mySeq = ++attemptSeqRef.current;
    isAcquiringGpsRef.current = true;

    const cleanToken = String(tableToken || '').trim();
    if (!cleanToken || !isValidQrTokenFormat(cleanToken)) {
      isAcquiringGpsRef.current = false;
      setViewState('GPS_FAILED');
      setErrorMessage(
        isCounter
          ? (isHi ? 'अमान्य काउंटर QR। कृपया काउंटर पर लगा आधिकारिक QR कोड स्कैन करें।' : 'Invalid or unverified Counter QR. Please scan the official QR code at the counter.')
          : isCin
            ? (isHi ? 'अमान्य सीट QR। कृपया अपनी सिनेमा सीट पर लगा आधिकारिक QR कोड स्कैन करें।' : 'Invalid or unverified Seat QR. Please scan the official QR code at your cinema seat.')
            : isHot
              ? (isHi ? 'अमान्य रूम QR। कृपया अपने रूम में लगा आधिकारिक QR कोड स्कैन करें।' : 'Invalid or unverified Room QR. Please scan the official QR code in your room.')
              : (isHi ? 'अमान्य टेबल QR। कृपया अपनी टेबल पर लगा आधिकारिक QR कोड स्कैन करें।' : 'Invalid or unverified Table QR. Please scan the official QR code at your dining table.')
      );
      return;
    }

    // If restaurant has not configured GPS or is QR_ONLY, verify immediately via authoritative QR presence token
    if (!hasConfiguredGps || mode === 'QR_ONLY') {
      setViewState('GPS_ACQUIRING');
      setErrorMessage('');
      const slug = restaurantInfo?.slug || '';
      verifyCustomerLocationApi({
        slug,
        table_number: tableNumber || '1',
        space_type: payloadSpaceType,
        table_token: cleanToken
      }).then((verifyRes) => {
        if (!isMountedRef.current || mySeq !== attemptSeqRef.current) return;
        if (verifyRes && verifyRes.verified && verifyRes.presence_token) {
          setDistanceVal(verifyRes.distance_meters || 0);
          setViewState('VERIFIED');
          isAcquiringGpsRef.current = false;
          verifiedTimeoutRef.current = setTimeout(() => {
            if (isMountedRef.current && mySeq === attemptSeqRef.current && onVerified) {
              onVerified(verifyRes.presence_token, verifyRes.method || 'QR');
            }
          }, 400);
        } else {
          isAcquiringGpsRef.current = false;
          setViewState('GPS_FAILED');
          setErrorMessage(verifyRes?.message || (isHi ? 'उपस्थिति सत्यापन विफल रहा।' : 'Presence verification failed.'));
        }
      }).catch((err) => {
        if (!isMountedRef.current || mySeq !== attemptSeqRef.current) return;
        isAcquiringGpsRef.current = false;
        setViewState('GPS_FAILED');
        setErrorMessage(err.message || (isHi ? 'सर्वर से QR सत्यापित नहीं हो सका।' : 'Could not verify QR code with server.'));
      });
      return;
    }

    if (!navigator.geolocation) {
      isAcquiringGpsRef.current = false;
      setViewState('GPS_FAILED');
      setErrorMessage(isHi ? 'आपका ब्राउज़र GPS लोकेशन सपोर्ट नहीं करता। कृपया Chrome या Safari का उपयोग करें।' : 'Your mobile browser does not support GPS location. Please use Chrome or Safari.');
      return;
    }

    setViewState('GPS_ACQUIRING');
    setErrorMessage('');

    let hasCompleted = false;

    // Outer 15-second watchdog timer (gives users ample time to grant permission & GPS satellite lock)
    gpsWatchdogRef.current = setTimeout(() => {
      if (!hasCompleted && isMountedRef.current && mySeq === attemptSeqRef.current) {
        hasCompleted = true;
        attemptSeqRef.current += 1;
        isAcquiringGpsRef.current = false;
        setViewState('GPS_FAILED');
        setErrorMessage(isHi
          ? (isStaffAllowed ? 'GPS सिग्नल में अधिक समय लग रहा है। कृपया दोबारा प्रयास करें या स्टाफ सत्यापन चुनें।' : 'GPS सिग्नल में अधिक समय लग रहा है। कृपया लोकेशन परमिशन ऑन करके दोबारा प्रयास करें।')
          : (isStaffAllowed ? 'Getting your GPS signal timed out. Please tap retry or use Staff Verification below.' : 'Getting your GPS signal timed out. Please enable location permissions and tap Retry.'));
      }
    }, 15000);

    const verifyPositionWithServer = async (pos, acknowledgeWarning = false) => {
      try {
        const custLat = pos.coords.latitude;
        const custLng = pos.coords.longitude;
        const custAcc = Math.round(pos.coords.accuracy || 999);
        if (isMountedRef.current && mySeq === attemptSeqRef.current) {
          setAccuracyVal(custAcc);
        }

        const slug = restaurantInfo?.slug || '';
        const verifyRes = await verifyCustomerLocationApi({
          slug,
          table_number: tableNumber || '1',
          space_type: payloadSpaceType,
          table_token: cleanToken,
          latitude: custLat,
          longitude: custLng,
          accuracy: custAcc,
          acknowledge_geofence_warning: acknowledgeWarning
        });

        if (!isMountedRef.current || mySeq !== attemptSeqRef.current) return false;

        if (verifyRes && verifyRes.verified && verifyRes.presence_token) {
          setGeofenceWarningState(null);
          setDistanceVal(verifyRes.distance_meters);
          setViewState('VERIFIED');
          isAcquiringGpsRef.current = false;

          verifiedTimeoutRef.current = setTimeout(() => {
            if (isMountedRef.current && mySeq === attemptSeqRef.current && onVerified) {
              onVerified(verifyRes.presence_token, verifyRes.method || 'GPS');
            }
          }, 600);
          return true;
        } else {
          return { outside: true, message: verifyRes?.message || (isHi ? 'आपका लोकेशन परिसर सीमा से बाहर पाया गया।' : 'Location verification was outside the premises boundary.') };
        }
      } catch (err) {
        const errCode = String(err?.code || err?.error || '').toLowerCase();
        if (errCode === 'outside_boundary_warning') {
          if (isMountedRef.current && mySeq === attemptSeqRef.current) {
            setGeofenceWarningState({ pos, message: err.message });
          }
          return {
            outside: true,
            warningOnly: true,
            message: err.message
          };
        }
        const isRetryableBoundary = errCode === 'outside_boundary' || errCode === 'outside_geofence' || errCode === 'low_accuracy' || errCode === 'accuracy_too_low';
        return {
          outside: isRetryableBoundary,
          error: !isRetryableBoundary,
          message: err.message || (isHi ? 'सर्वर से लोकेशन सत्यापित नहीं हो सकी।' : 'Could not verify location with server.')
        };
      }
    };

    // TIER 1: Fast Immediate Network/Cached Fix (enableHighAccuracy: false, 6s timeout, 2m cached age)
    const tier1Options = {
      enableHighAccuracy: false,
      timeout: 6000,
      maximumAge: 120000
    };

    // TIER 2: High Accuracy Satellite Fix (enableHighAccuracy: true, 10s timeout)
    const tier2Options = {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0
    };

    const tryTier2HighAccuracy = () => {
      if (hasCompleted || !isMountedRef.current || mySeq !== attemptSeqRef.current) return;
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          if (hasCompleted || !isMountedRef.current || mySeq !== attemptSeqRef.current) return;
          hasCompleted = true;
          if (gpsWatchdogRef.current) clearTimeout(gpsWatchdogRef.current);

          const result = await verifyPositionWithServer(pos);
          if (result === true) return;
          if (!isMountedRef.current || mySeq !== attemptSeqRef.current) return;

          isAcquiringGpsRef.current = false;
          setViewState('GPS_FAILED');
          setErrorMessage(typeof result === 'object' && result?.message ? result.message : (isHi ? 'लोकेशन सत्यापन विफल रहा।' : 'Location verification failed.'));
        },
        (err) => {
          if (hasCompleted || !isMountedRef.current || mySeq !== attemptSeqRef.current) return;
          hasCompleted = true;
          if (gpsWatchdogRef.current) clearTimeout(gpsWatchdogRef.current);
          isAcquiringGpsRef.current = false;
          setViewState('GPS_FAILED');

          if (err.code === 1) {
            setErrorMessage(isHi
              ? 'लोकेशन अनुमति अस्वीकृत हुई। ब्राउज़र के लॉक आइकन पर टैप करके Location Allow करें, या स्टाफ सत्यापन उपयोग करें।'
              : 'Location permission was denied. Please tap the 🔒 lock icon in your browser URL bar to allow Location, or use Staff Verification.');
          } else if (err.code === 2) {
            setErrorMessage(isHi
              ? 'लोकेशन उपलब्ध नहीं है। कृपया डिवाइस GPS चालू करें या स्टाफ सत्यापन उपयोग करें।'
              : 'Location unavailable. Please ensure device GPS is turned on, or use Staff Verification.');
          } else {
            setErrorMessage(isHi
              ? 'अंदर GPS सिग्नल धीमा है। कृपया दोबारा प्रयास करें या स्टाफ सत्यापन उपयोग करें।'
              : 'GPS signal timed out indoors. Please tap retry or use Staff Verification below.');
          }
        },
        tier2Options
      );
    };

    // Step 1: Fire Tier 1 Fast Fix first (resolves in ~200ms on most devices)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (hasCompleted || !isMountedRef.current || mySeq !== attemptSeqRef.current) return;
        hasCompleted = true;
        if (gpsWatchdogRef.current) clearTimeout(gpsWatchdogRef.current);
        const result = await verifyPositionWithServer(pos);
        if (result === true) {
          return;
        }
        if (!isMountedRef.current || mySeq !== attemptSeqRef.current) return;
        if (result && result.outside) {
          // If outside radius / low network accuracy, try Tier 2 for satellite precision with fresh outer watchdog
          hasCompleted = false;
          if (gpsWatchdogRef.current) clearTimeout(gpsWatchdogRef.current);
          gpsWatchdogRef.current = setTimeout(() => {
            if (!hasCompleted && isMountedRef.current && mySeq === attemptSeqRef.current) {
              hasCompleted = true;
              isAcquiringGpsRef.current = false;
              setViewState('GPS_FAILED');
              setErrorMessage(isHi
                ? 'GPS सिग्नल समय-सीमा समाप्त। कृपया खिड़की के पास जाएं या स्टाफ सत्यापन का उपयोग करें।'
                : 'High-accuracy GPS timed out. Please move near an open area or use staff verification.');
            }
          }, 14000);
          tryTier2HighAccuracy();
          return;
        }
        isAcquiringGpsRef.current = false;
        setViewState('GPS_FAILED');
        setErrorMessage(result?.message || (isHi ? 'लोकेशन सत्यापन विफल रहा।' : 'Location verification failed.'));
      },
      (err) => {
        if (hasCompleted || !isMountedRef.current || mySeq !== attemptSeqRef.current) return;
        if (err.code === 1) {
          // Explicit permission denied by user - fail immediately and guide to browser lock icon
          hasCompleted = true;
          if (gpsWatchdogRef.current) clearTimeout(gpsWatchdogRef.current);
          isAcquiringGpsRef.current = false;
          setViewState('GPS_FAILED');
          setErrorMessage(isHi
            ? 'लोकेशन अनुमति अस्वीकृत हुई। ब्राउज़र के लॉक आइकन पर टैप करके Location Allow करें, या स्टाफ सत्यापन उपयोग करें।'
            : 'Location permission was denied. Please tap the 🔒 lock icon in your browser URL bar to allow Location, or use Staff Verification.');
          return;
        }
        // If timeout or unavailable in Tier 1, escalate immediately to Tier 2
        tryTier2HighAccuracy();
      },
      tier1Options
    );
  };

  // --------------------------------------------------------------------------
  // 2. STAFF FALLBACK REQUEST HANDLER
  // --------------------------------------------------------------------------
  const handleRequestStaff = async () => {
    if (isRequestingStaffRef.current) return;
    cleanupAllTimers();
    const mySeq = ++attemptSeqRef.current;
    isRequestingStaffRef.current = true;

    const cleanToken = String(tableToken || '').trim();
    if (!cleanToken || !isValidQrTokenFormat(cleanToken)) {
      isRequestingStaffRef.current = false;
      setViewState('GPS_FAILED');
      setErrorMessage(
        isCounter
          ? (isHi ? 'स्टाफ सत्यापन के लिए मान्य काउंटर QR कोड आवश्यक है।' : 'A valid Counter QR code is required to request staff verification.')
          : isCin
            ? (isHi ? 'स्टाफ सत्यापन के लिए मान्य सीट QR कोड आवश्यक है।' : 'A valid Seat QR code is required to request staff verification.')
            : isHot
              ? (isHi ? 'स्टाफ सत्यापन के लिए मान्य रूम QR कोड आवश्यक है।' : 'A valid Room QR code is required to request staff verification.')
              : (isHi ? 'स्टाफ सत्यापन के लिए मान्य टेबल QR कोड आवश्यक है।' : 'A valid Table QR code is required to request staff verification.')
      );
      return;
    }

    setViewState('STAFF_REQUESTING');
    setErrorMessage('');

    try {
      const slug = restaurantInfo?.slug || '';
      const res = await requestStaffPresenceVerification({
        slug,
        table_number: tableNumber || '1',
        space_type: payloadSpaceType,
        table_token: cleanToken
      });

      if (!isMountedRef.current || mySeq !== attemptSeqRef.current) return;
      isRequestingStaffRef.current = false;

      if (res && res.success && res.verification_token) {
        setActiveVerificationToken(res.verification_token);
        setViewState('STAFF_WAITING');

        // Calculate countdown seconds from expires_at (wall-clock anchored so background tab pauses stay accurate)
        let timeoutSec = initialTimeoutSec;
        if (res.expires_at) {
          const parsedExpiryMs = new Date(res.expires_at).getTime();
          if (Number.isFinite(parsedExpiryMs)) {
            staffExpiresAtMsRef.current = parsedExpiryMs;
            timeoutSec = Math.max(5, Math.round((parsedExpiryMs - Date.now()) / 1000));
          } else {
            staffExpiresAtMsRef.current = Date.now() + timeoutSec * 1000;
          }
        } else {
          staffExpiresAtMsRef.current = Date.now() + timeoutSec * 1000;
        }
        setStaffExpirySeconds(timeoutSec);

        // Start wall-clock countdown timer
        countdownTimerRef.current = setInterval(() => {
          if (!isMountedRef.current || mySeq !== attemptSeqRef.current) return;
          const remaining = Math.max(0, Math.ceil((staffExpiresAtMsRef.current - Date.now()) / 1000));
          setStaffExpirySeconds(remaining);
          if (remaining <= 0) {
            clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = null;
            if (pollTimerRef.current) {
              clearTimeout(pollTimerRef.current);
              pollTimerRef.current = null;
            }
            attemptSeqRef.current += 1;
            setViewState('STAFF_EXPIRED');
          }
        }, 1000);

        // Start controlled single polling loop
        startStaffStatusPolling(res.verification_token, res.poll_after_ms || 2000, mySeq);
      } else {
        setViewState('GPS_FAILED');
        setErrorMessage(res?.message || (isHi ? 'स्टाफ को सत्यापन अनुरोध नहीं भेजा जा सका।' : 'Could not send verification request to staff.'));
      }
    } catch (err) {
      if (!isMountedRef.current || mySeq !== attemptSeqRef.current) return;
      isRequestingStaffRef.current = false;
      setViewState('GPS_FAILED');
      setErrorMessage(err.message || (isHi ? 'स्टाफ सेवा से जुड़ने में समस्या हुई।' : 'Failed to connect to staff service.'));
    }
  };

  // --------------------------------------------------------------------------
  // 3. STAFF STATUS POLLING LOOP (SINGLE TIMER)
  // --------------------------------------------------------------------------
  const startStaffStatusPolling = (tokenToPoll, pollIntervalMs = 2000, mySeq = attemptSeqRef.current) => {
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);

    const poll = async () => {
      if (!isMountedRef.current || mySeq !== attemptSeqRef.current || !tokenToPoll) return;

      try {
        const statusRes = await fetchPresenceStatus(tokenToPoll);
        if (!isMountedRef.current || mySeq !== attemptSeqRef.current) return;

        if (statusRes.status === 'verified' && statusRes.presence_token) {
          cleanupAllTimers();
          setViewState('VERIFIED');

          verifiedTimeoutRef.current = setTimeout(() => {
            if (isMountedRef.current && mySeq === attemptSeqRef.current && onVerified) {
              onVerified(statusRes.presence_token, 'STAFF');
            }
          }, 600);
          return;
        } else if (statusRes.status === 'rejected') {
          cleanupAllTimers();
          setViewState('STAFF_REJECTED');
          setRejectionReason(statusRes.rejection_reason || (isHi ? 'स्टाफ द्वारा सत्यापन अस्वीकार किया गया।' : 'Verification was rejected by on-site staff.'));
          return;
        } else if (statusRes.status === 'expired') {
          cleanupAllTimers();
          setViewState('STAFF_EXPIRED');
          return;
        }

        // Still pending -> schedule next poll tick
        pollTimerRef.current = setTimeout(poll, pollIntervalMs);
      } catch (err) {
        // Tolerant network retry on transient polling errors
        if (isMountedRef.current && mySeq === attemptSeqRef.current) {
          pollTimerRef.current = setTimeout(poll, pollIntervalMs + 1000);
        }
      }
    };

    pollTimerRef.current = setTimeout(poll, pollIntervalMs);
  };

  const handleCancelAndClose = () => {
    attemptSeqRef.current += 1;
    cleanupAllTimers();
    if (onClose) onClose();
  };

  // Helper formatting for countdown display
  const formatCountdown = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const currentLabel = tableLabel || (
    isCounter
      ? 'Counter'
      : `${activeSpace === 'cabin' ? 'Cabin' : (activeSpace === 'room' || isHot ? 'Room' : (activeSpace === 'vip' ? 'VIP' : (activeSpace === 'cinema_seat' || activeSpace === 'cinema' || isCin ? 'Seat' : 'Table')))} ${tableNumber || '1'}`
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="presence-modal-title"
      onClick={(e) => { if (e.target === e.currentTarget) handleCancelAndClose(); }}
      style={{
        position: 'fixed',
        top: 0, left: 0, right: 0, bottom: 0,
        background: 'rgba(10, 25, 41, 0.78)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        zIndex: 10005,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <div style={{
        background: 'var(--theme-modal-bg, #FFFFFF)',
        borderRadius: '26px',
        maxWidth: '430px',
        width: '100%',
        maxHeight: '90dvh',
        overflowY: 'auto',
        boxSizing: 'border-box',
        padding: '22px 20px',
        boxShadow: '0 25px 60px rgba(0,0,0,0.35)',
        border: '1.5px solid var(--theme-card-border, var(--theme-modal-border, rgba(0,0,0,0.1)))',
        color: 'var(--text-dark, #0F172A)',
        animation: 'fadeIn 0.22s ease-out',
        position: 'relative'
      }}>
        {/* Header Ribbon */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '10px',
          marginBottom: '18px',
          borderBottom: '1.5px solid var(--theme-card-border, var(--theme-divider, #F1F5F9))',
          paddingBottom: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
            <div style={{
              background: '#ECFDF5',
              color: '#059669',
              padding: '8px',
              borderRadius: '12px',
              display: 'flex',
              flexShrink: 0
            }}>
              <ShieldCheck size={22} />
            </div>
            <div style={{ minWidth: 0 }}>
              <strong id="presence-modal-title" style={{ fontSize: '1.02rem', color: 'var(--text-dark, #0F172A)', display: 'block', overflowWrap: 'break-word' }}>
                {modalTitle}
              </strong>
              <span style={{ fontSize: '0.76rem', color: '#059669', fontWeight: 800, overflowWrap: 'break-word' }}>
                {currentLabel} • {restaurantInfo?.name || 'TouchQR Store'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancelAndClose}
            aria-label={isHi ? 'बंद करें' : 'Close'}
            style={{
              background: 'var(--bg-secondary, #F1F5F9)',
              border: '1px solid var(--theme-card-border, transparent)',
              width: '40px',
              height: '40px',
              borderRadius: '50%',
              cursor: 'pointer',
              fontWeight: 900,
              color: 'var(--text-muted, #64748B)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            ✕
          </button>
        </div>

        {/* ------------------------------------------------------------------ */}
        {/* VIEW 1: GPS PROMPT / IDLE                                          */}
        {/* ------------------------------------------------------------------ */}
        {viewState === 'GPS_PROMPT' && (
          <div style={{ textAlign: 'center', padding: '8px 0' }}>
            <div style={{
              width: '64px',
              height: '64px',
              background: '#F0FDF4',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
              color: '#16A34A'
            }}>
              <MapPin size={32} />
            </div>
            <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-dark, #0F172A)', marginBottom: '8px' }}>
              {confirmSubtitle}
            </h3>
            {showPermissionExplanation && (
              <p style={{ fontSize: '0.86rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5, marginBottom: '20px' }}>
                {isHi
                  ? <>सही स्थान पर डिलीवरी सुनिश्चित करने के लिए, कृपया पुष्टि करें कि आप <strong>{currentLabel}</strong> पर मौजूद हैं।</>
                  : <>To ensure orders are delivered to the correct location, please confirm you are present at <strong>{currentLabel}</strong>.</>}
              </p>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {geofenceWarningState?.pos && (
                <button
                  type="button"
                  onClick={async () => {
                    const warnPos = geofenceWarningState.pos;
                    setViewState('GPS_ACQUIRING');
                    try {
                      const verifyRes = await verifyCustomerLocationApi({
                        slug: restaurantInfo?.slug || '',
                        table_number: tableNumber || '1',
                        space_type: spaceType || String(restaurantInfo?.table_prefix || 'table'),
                        table_token: String(tableToken || '').trim(),
                        latitude: warnPos.coords.latitude,
                        longitude: warnPos.coords.longitude,
                        accuracy: Math.round(warnPos.coords.accuracy || 999),
                        acknowledge_geofence_warning: true
                      });
                      if (verifyRes && verifyRes.verified && verifyRes.presence_token) {
                        setGeofenceWarningState(null);
                        setDistanceVal(verifyRes.distance_meters);
                        setViewState('VERIFIED');
                        verifiedTimeoutRef.current = setTimeout(() => {
                          if (isMountedRef.current && onVerified) {
                            onVerified(verifyRes.presence_token, verifyRes.method || 'GPS');
                          }
                        }, 500);
                        return;
                      }
                    } catch (e) {
                      setErrorMessage(e?.message || 'Unable to proceed with order.');
                    }
                    setViewState('GPS_FAILED');
                  }}
                  style={{
                    width: '100%',
                    padding: '13px',
                    background: 'linear-gradient(135deg, #D97706 0%, #B45309 100%)',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '14px',
                    fontWeight: 800,
                    fontSize: '0.92rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    boxShadow: '0 6px 16px rgba(217, 119, 6, 0.30)'
                  }}
                >
                  <CheckCircle2 size={17} />
                  <span>{isHi ? 'चेतावनी के साथ आगे बढ़ें' : 'Continue Anyway'}</span>
                </button>
              )}

              {isGpsAllowed && (
                <button
                  type="button"
                  onClick={handleAcquireGps}
                  style={{
                    width: '100%',
                    padding: '14px',
                    background: 'linear-gradient(135deg, #10B981 0%, #059669 100%)',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '14px',
                    fontWeight: 800,
                    fontSize: '0.94rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    boxShadow: '0 6px 16px rgba(5, 150, 105, 0.35)'
                  }}
                >
                  <Navigation size={18} />
                  <span>{isHi ? 'लोकेशन सत्यापित करें और ऑर्डर करें' : 'Verify Location & Order'}</span>
                </button>
              )}

              {isStaffAllowed && (
                <button
                  type="button"
                  onClick={handleRequestStaff}
                  style={{
                    width: '100%',
                    padding: '12px',
                    background: 'var(--bg-secondary, #F8FAFC)',
                    color: 'var(--text-dark, #334155)',
                    border: '1.5px solid var(--theme-card-border, #E2E8F0)',
                    borderRadius: '14px',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px'
                  }}
                >
                  <UserCheck size={18} color="var(--text-muted, #64748B)" />
                  <span>{staffAskLabel}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* VIEW 2: GPS ACQUIRING (LOADING)                                    */}
        {/* ------------------------------------------------------------------ */}
        {viewState === 'GPS_ACQUIRING' && (
          <div style={{ textAlign: 'center', padding: '16px 0' }}>
            <div style={{
              width: '72px',
              height: '72px',
              background: '#EFF6FF',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 18px',
              color: '#2563EB',
              animation: 'pulse 1.8s infinite'
            }}>
              <Compass size={36} style={{ animation: 'spin 4s linear infinite' }} />
            </div>
            <h3 style={{ fontSize: '1.12rem', fontWeight: 800, color: 'var(--text-dark, #0F172A)', marginBottom: '8px' }}>
              {isHi
                ? (mode === 'QR_ONLY' || !hasConfiguredGps ? 'QR सत्यापित हो रहा है...' : 'GPS लोकेशन प्राप्त की जा रही है...')
                : (mode === 'QR_ONLY' || !hasConfiguredGps ? 'Verifying QR Code...' : 'Acquiring GPS location...')}
            </h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5, marginBottom: '18px' }}>
              {isHi
                ? <><strong>{currentLabel}</strong> पर आपकी उपस्थिति की पुष्टि की जा रही है।</>
                : <>Confirming your presence at <strong>{currentLabel}</strong>.</>}
            </p>
            <div style={{
              background: 'var(--bg-secondary, #F8FAFC)',
              borderRadius: '12px',
              padding: '10px 14px',
              border: '1px solid var(--theme-card-border, #E2E8F0)',
              fontSize: '0.78rem',
              color: 'var(--text-muted, #475569)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px'
            }}>
              <Radio size={15} color="#2563EB" />
              <span>
                {mode === 'QR_ONLY' || !hasConfiguredGps
                  ? (isHi ? 'सुरक्षित QR उपस्थिति सत्यापित हो रही है...' : 'Verifying secure QR presence...')
                  : (isHi ? 'सुरक्षित जियोफेंस जांच चल रही है...' : 'Verifying high-precision geofence...')}
              </span>
            </div>

            {isStaffAllowed && (
              <button
                type="button"
                onClick={handleRequestStaff}
                style={{
                  marginTop: '16px',
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '12px',
                  background: 'var(--bg-secondary, #F8FAFC)',
                  border: '1.5px solid var(--theme-card-border, #E2E8F0)',
                  color: 'var(--text-muted, #475569)',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px'
                }}
              >
                <UserCheck size={16} />
                <span>{isHi ? `${staffAskLabel}` : (isHot ? 'Ask Front Desk to Verify Instead' : isCin ? 'Ask Usher to Verify Instead' : 'Ask Staff to Verify Instead')}</span>
              </button>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* VIEW 3: GPS FAILED / OUTSIDE BOUNDARY                              */}
        {/* ------------------------------------------------------------------ */}
        {viewState === 'GPS_FAILED' && (
          <div style={{ textAlign: 'center', padding: '8px 0' }}>
            <div style={{
              width: '64px',
              height: '64px',
              background: 'var(--alert-error-bg, #FEF2F2)',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
              color: 'var(--danger-text, #DC2626)'
            }}>
              <AlertCircle size={32} />
            </div>
            <h3 style={{ fontSize: '1.12rem', fontWeight: 800, color: 'var(--text-dark, #0F172A)', marginBottom: '8px' }}>
              {(!isGpsAllowed || mode === 'STAFF_ONLY' || mode === 'QR_ONLY')
                ? (isHi ? 'उपस्थिति सत्यापन विफल रहा' : 'Presence Verification Failed')
                : (isHi ? 'उपस्थिति सत्यापन आवश्यक है' : 'Location Verification Required')}
            </h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5, marginBottom: '16px' }}>
              {errorMessage || ((!isGpsAllowed || mode === 'QR_ONLY')
                ? (isHi ? 'QR उपस्थिति सत्यापित नहीं हो सकी। कृपया दोबारा प्रयास करें।' : 'Unable to verify QR presence. Please try again.')
                : (isHi ? 'GPS के माध्यम से उपस्थिति सत्यापित नहीं हो सकी।' : 'Unable to verify presence via device GPS.'))}
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {geofenceWarningState?.pos && (
                <button
                  type="button"
                  onClick={async () => {
                    const warnPos = geofenceWarningState.pos;
                    setViewState('GPS_ACQUIRING');
                    try {
                      const verifyRes = await verifyCustomerLocationApi({
                        slug: restaurantInfo?.slug || '',
                        table_number: tableNumber || '1',
                        space_type: spaceType || String(restaurantInfo?.table_prefix || 'table'),
                        table_token: String(tableToken || '').trim(),
                        latitude: warnPos.coords.latitude,
                        longitude: warnPos.coords.longitude,
                        accuracy: Math.round(warnPos.coords.accuracy || 999),
                        acknowledge_geofence_warning: true
                      });
                      if (verifyRes && verifyRes.verified && verifyRes.presence_token) {
                        setGeofenceWarningState(null);
                        setDistanceVal(verifyRes.distance_meters);
                        setViewState('VERIFIED');
                        verifiedTimeoutRef.current = setTimeout(() => {
                          if (isMountedRef.current && onVerified) {
                            onVerified(verifyRes.presence_token, verifyRes.method || 'GPS');
                          }
                        }, 500);
                        return;
                      }
                    } catch (e) {
                      setErrorMessage(e?.message || 'Unable to proceed with order.');
                    }
                    setViewState('GPS_FAILED');
                  }}
                  style={{
                    width: '100%',
                    padding: '13px',
                    background: 'linear-gradient(135deg, #D97706 0%, #B45309 100%)',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '14px',
                    fontWeight: 800,
                    fontSize: '0.92rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    boxShadow: '0 6px 16px rgba(217, 119, 6, 0.30)'
                  }}
                >
                  <CheckCircle2 size={17} />
                  <span>{isHi ? 'चेतावनी के साथ आगे बढ़ें' : 'Continue Anyway'}</span>
                </button>
              )}

              {isGpsAllowed && (
                <button
                  type="button"
                  onClick={handleAcquireGps}
                  style={{
                    width: '100%',
                    padding: '13px',
                    background: '#10B981',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '14px',
                    fontWeight: 800,
                    fontSize: '0.92rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px'
                  }}
                >
                  <RotateCcw size={17} />
                  <span>{mode === 'QR_ONLY' ? (isHi ? 'QR पुनः सत्यापित करें' : 'Retry QR Verification') : (isHi ? 'दोबारा प्रयास करें' : 'Retry Location GPS')}</span>
                </button>
              )}

              {isStaffAllowed && (
                <button
                  type="button"
                  onClick={handleRequestStaff}
                  style={{
                    width: '100%',
                    padding: '13px',
                    background: 'linear-gradient(135deg, #3B82F6 0%, #2563EB 100%)',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '14px',
                    fontWeight: 800,
                    fontSize: '0.92rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    boxShadow: '0 6px 16px rgba(37, 99, 235, 0.35)'
                  }}
                >
                  <UserCheck size={18} />
                  <span>{staffAskLabel}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleCancelAndClose}
                style={{
                  width: '100%',
                  padding: '10px',
                  background: 'transparent',
                  color: 'var(--text-muted, #64748B)',
                  border: 'none',
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  fontWeight: 600
                }}
              >
                {isHi ? 'मेनू पर वापस जाएं' : 'Back to Menu'}
              </button>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* VIEW 4: STAFF REQUESTING (LOADING)                                 */}
        {/* ------------------------------------------------------------------ */}
        {viewState === 'STAFF_REQUESTING' && (
          <div style={{ textAlign: 'center', padding: '16px 0' }}>
            <div style={{
              width: '72px',
              height: '72px',
              background: 'var(--alert-success-bg, #F0FDF4)',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 18px',
              color: 'var(--alert-success-text, #059669)',
              animation: 'pulse 1.8s infinite'
            }}>
              <UserCheck size={36} />
            </div>
            <h3 style={{ fontSize: '1.14rem', fontWeight: 800, color: 'var(--text-dark, #0F172A)', marginBottom: '8px' }}>
              {isHi
                ? (isCin ? 'थिएटर अशर / स्टाफ से संपर्क किया जा रहा है...' : 'स्टाफ से संपर्क किया जा रहा है...')
                : (isCin ? 'Contacting theatre usher...' : isHot ? 'Contacting front desk...' : 'Contacting on-site staff...')}
            </h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5 }}>
              {isHi
                ? <><strong>{currentLabel}</strong> के लिए सत्यापन अनुरोध भेजा जा रहा है।</>
                : <>Sending verification request for <strong>{currentLabel}</strong>.</>}
            </p>
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* VIEW 5: STAFF WAITING (POLLING WITH COUNTDOWN)                     */}
        {/* ------------------------------------------------------------------ */}
        {viewState === 'STAFF_WAITING' && (
          <div style={{ textAlign: 'center', padding: '8px 0' }}>
            <div style={{
              width: '70px',
              height: '70px',
              background: 'var(--alert-success-bg, linear-gradient(135deg, #ECFDF5 0%, #D1FAE5 100%))',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
              color: 'var(--alert-success-text, #059669)',
              boxShadow: '0 8px 24px rgba(5, 150, 105, 0.2)'
            }}>
              <Clock size={34} style={{ animation: 'spin 12s linear infinite' }} />
            </div>
            <h3 style={{ fontSize: '1.14rem', fontWeight: 800, color: 'var(--text-dark, #0F172A)', marginBottom: '6px' }}>
              {isHi
                ? (isCin ? 'थिएटर अशर को सत्यापन अनुरोध भेजा गया' : 'स्टाफ को सत्यापन अनुरोध भेजा गया')
                : (isCin ? 'Verification Sent to Theatre Usher' : isHot ? 'Verification Sent to Front Desk' : 'Verification Sent to Staff')}
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted, #475569)', lineHeight: 1.5, marginBottom: '14px' }}>
              {isHi
                ? <>कृपया {isCin ? 'किसी भी थिएटर अशर' : 'किसी भी स्टाफ सदस्य'} से <strong>{currentLabel}</strong> पर आपकी उपस्थिति की पुष्टि करने का अनुरोध करें।</>
                : <>Please ask {isCin ? 'a theatre usher or cinema staff member' : isHot ? 'front desk / room service staff' : 'any staff member'} to confirm your presence at <strong>{currentLabel}</strong>.</>}
            </p>

            {/* Countdown timer badge */}
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: staffExpirySeconds < 30 ? '#DC2626' : 'var(--bg-secondary, #F1F5F9)',
              padding: '6px 14px',
              borderRadius: '20px',
              fontSize: '0.82rem',
              fontWeight: 800,
              color: staffExpirySeconds < 30 ? '#FFFFFF' : 'var(--text-dark, #0F172A)',
              border: '1px solid var(--theme-card-border, transparent)',
              marginBottom: '18px'
            }}>
              <Clock size={14} color={staffExpirySeconds < 30 ? '#FFFFFF' : 'var(--text-muted, #64748B)'} />
              <span>{isHi ? `मंजूरी की प्रतीक्षा (${formatCountdown(staffExpirySeconds)})` : `Waiting for approval (${formatCountdown(staffExpirySeconds)})`}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {isGpsAllowed && (
                <button
                  type="button"
                  onClick={handleAcquireGps}
                  style={{
                    width: '100%',
                    padding: '11px',
                    background: 'var(--bg-secondary, #F8FAFC)',
                    color: 'var(--text-dark, #334155)',
                    border: '1.5px solid var(--theme-card-border, #CBD5E1)',
                    borderRadius: '12px',
                    fontWeight: 700,
                    fontSize: '0.86rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <Navigation size={15} color="var(--text-muted, #64748B)" />
                  <span>{isHi ? 'GPS सत्यापन पर स्विच करें' : 'Switch to GPS Verification'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleCancelAndClose}
                style={{
                  width: '100%',
                  padding: '9px',
                  background: 'transparent',
                  color: 'var(--text-muted, #64748B)',
                  border: 'none',
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  fontWeight: 600
                }}
              >
                {isHi ? 'अनुरोध रद्द करें' : 'Cancel Request'}
              </button>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* VIEW 6: STAFF REJECTED                                             */}
        {/* ------------------------------------------------------------------ */}
        {viewState === 'STAFF_REJECTED' && (
          <div style={{ textAlign: 'center', padding: '8px 0' }}>
            <div style={{
              width: '64px',
              height: '64px',
              background: 'var(--alert-error-bg, #FEF2F2)',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
              color: 'var(--danger-text, #DC2626)'
            }}>
              <XCircle size={32} />
            </div>
            <h3 style={{ fontSize: '1.12rem', fontWeight: 800, color: 'var(--text-dark, #0F172A)', marginBottom: '8px' }}>
              {isHi ? 'सत्यापन स्वीकृत नहीं हुआ' : 'Verification Not Approved'}
            </h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5, marginBottom: '18px' }}>
              {rejectionReason || (isCounter
                ? (isHi ? 'स्टाफ इस काउंटर अनुरोध की पुष्टि नहीं कर सका।' : 'The staff could not confirm presence for this counter request.')
                : isCin
                  ? (isHi ? 'स्टाफ इस सीट अनुरोध की पुष्टि नहीं कर सका।' : 'The staff could not confirm presence for this seat request.')
                  : isHot
                    ? (isHi ? 'स्टाफ इस रूम अनुरोध की पुष्टि नहीं कर सका।' : 'The staff could not confirm presence for this room request.')
                    : (isHi ? 'स्टाफ इस टेबल अनुरोध की पुष्टि नहीं कर सका।' : 'The staff could not confirm presence for this table request.'))}
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {isStaffAllowed && (
                <button
                  type="button"
                  onClick={handleRequestStaff}
                  style={{
                    width: '100%',
                    padding: '13px',
                    background: '#2563EB',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '14px',
                    fontWeight: 800,
                    fontSize: '0.92rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px'
                  }}
                >
                  <UserCheck size={18} />
                  <span>{isHi ? 'स्टाफ को दोबारा अनुरोध भेजें' : 'Request Staff Again'}</span>
                </button>
              )}

              {isGpsAllowed && (
                <button
                  type="button"
                  onClick={handleAcquireGps}
                  style={{
                    width: '100%',
                    padding: '12px',
                    background: 'var(--bg-secondary, #F8FAFC)',
                    color: 'var(--text-dark, #334155)',
                    border: '1.5px solid var(--theme-card-border, #E2E8F0)',
                    borderRadius: '14px',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px'
                  }}
                >
                  <Navigation size={16} />
                  <span>{isHi ? 'GPS से सत्यापित करें' : 'Verify with GPS'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* VIEW 7: STAFF EXPIRED                                              */}
        {/* ------------------------------------------------------------------ */}
        {viewState === 'STAFF_EXPIRED' && (
          <div style={{ textAlign: 'center', padding: '8px 0' }}>
            <div style={{
              width: '64px',
              height: '64px',
              background: '#FFFBEB',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
              color: '#D97706'
            }}>
              <Clock size={32} />
            </div>
            <h3 style={{ fontSize: '1.12rem', fontWeight: 800, color: 'var(--text-dark, #0F172A)', marginBottom: '8px' }}>
              {isHi ? 'अनुरोध की समय सीमा समाप्त' : 'Request Expired'}
            </h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5, marginBottom: '18px' }}>
              {isHi
                ? 'सत्यापन अनुरोध का समय समाप्त हो गया। कृपया स्टाफ से फिर पूछें या GPS से सत्यापित करें।'
                : 'The verification request timed out. Please ask staff again or verify via GPS.'}
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {isStaffAllowed && (
                <button
                  type="button"
                  onClick={handleRequestStaff}
                  style={{
                    width: '100%',
                    padding: '13px',
                    background: '#10B981',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '14px',
                    fontWeight: 800,
                    fontSize: '0.92rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px'
                  }}
                >
                  <UserCheck size={18} />
                  <span>{isHi ? 'नया स्टाफ अनुरोध भेजें' : 'Send New Staff Request'}</span>
                </button>
              )}
              {isGpsAllowed && (
                <button
                  type="button"
                  onClick={handleAcquireGps}
                  style={{
                    width: '100%',
                    padding: '12px',
                    background: 'var(--bg-secondary, #F8FAFC)',
                    color: 'var(--text-dark, #334155)',
                    border: '1.5px solid var(--theme-card-border, #E2E8F0)',
                    borderRadius: '14px',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px'
                  }}
                >
                  <Navigation size={16} />
                  <span>{isHi ? 'GPS से सत्यापित करें' : 'Verify with GPS'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* VIEW 8: VERIFIED (SUCCESS)                                         */}
        {/* ------------------------------------------------------------------ */}
        {viewState === 'VERIFIED' && (
          <div style={{ textAlign: 'center', padding: '16px 0' }}>
            <div style={{
              width: '72px',
              height: '72px',
              background: 'var(--alert-success-bg, #ECFDF5)',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
              color: '#059669',
              animation: 'bounce 0.5s ease-out'
            }}>
              <CheckCircle2 size={40} />
            </div>
            <h3 style={{ fontSize: '1.18rem', fontWeight: 900, color: 'var(--text-dark, #0F172A)', marginBottom: '6px' }}>
              {isHi ? 'उपस्थिति की पुष्टि हुई!' : 'Presence Confirmed!'}
            </h3>
            <p style={{ fontSize: '0.86rem', color: '#059669', fontWeight: 700, marginBottom: '14px' }}>
              ✓ {isHi ? `${currentLabel} पर सत्यापित` : `Authorized at ${currentLabel}`}
            </p>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: 'var(--bg-secondary, #F8FAFC)',
              border: '1px solid var(--theme-card-border, transparent)',
              padding: '6px 14px',
              borderRadius: '20px',
              fontSize: '0.78rem',
              color: 'var(--text-muted, #64748B)'
            }}>
              <Sparkles size={14} color="#EAB308" />
              <span>{orderPlacingText}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
