import React, { useState, useEffect, useRef } from 'react';
import {
  MapPin,
  Navigation,
  ShieldCheck,
  AlertCircle,
  RotateCcw,
  Lock,
  Radio,
  CheckCircle2,
  X,
  Compass,
  Smartphone,
  Info
} from 'lucide-react';
import { verifyCustomerLocationApi } from '../api/client';
import { isValidQrTokenFormat } from '../utils/qrSecurity';
import { getBusinessTerminology } from '../utils/businessTaxonomy';

export default function CustomerLocationModal({
  isOpen,
  onClose,
  restaurantInfo,
  tableNumber,
  spaceType = '',
  tableToken,
  tableLabel,
  onLocationVerified,
  allowDismiss = true
}) {
  const terminology = getBusinessTerminology(restaurantInfo || {});
  const resolvedSpaceType = String(spaceType || '').trim().toLowerCase()
    || (terminology.isHotel ? 'room' : terminology.isCinema ? 'cinema_seat' : terminology.isQsr ? 'counter' : 'table');
  const spaceTerm = resolvedSpaceType === 'room'
    ? 'Room'
    : (resolvedSpaceType === 'cinema_seat' || resolvedSpaceType === 'cinema')
      ? 'Seat'
      : resolvedSpaceType === 'counter'
        ? 'Counter'
        : resolvedSpaceType === 'cabin'
          ? 'Cabin'
          : resolvedSpaceType === 'vip'
            ? 'VIP Table'
            : resolvedSpaceType === 'table'
              ? 'Table'
              : String(terminology?.spaceSingular || 'Table');
  const spaceTermLower = spaceTerm.toLowerCase();
  // State Machine:
  // 'idle' | 'requesting_location' | 'verifying_with_server' | 'verified' |
  // 'outside_boundary' | 'permission_denied' | 'permission_permanently_blocked' |
  // 'location_services_off' | 'location_timeout' | 'low_accuracy' | 'invalid_qr' | 'error'
  const [status, setStatus] = useState('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [distanceInfo, setDistanceInfo] = useState(null);
  const [accuracyVal, setAccuracyVal] = useState(null);
  const isAcquiringRef = useRef(false);
  const watchdogTimerRef = useRef(null);
  const closeTimerRef = useRef(null);
  const isMountedRef = useRef(true);
  const attemptSeqRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    if (!isOpen) {
      attemptSeqRef.current += 1;
      if (watchdogTimerRef.current) {
        clearTimeout(watchdogTimerRef.current);
        watchdogTimerRef.current = null;
      }
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      isAcquiringRef.current = false;
      return () => {
        isMountedRef.current = false;
      };
    }

    const openSeq = ++attemptSeqRef.current;
    setStatus('idle');
    setErrorMsg('');

    const prevOverflow = typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
    const handleEsc = (e) => {
      if (e.key === 'Escape' && allowDismiss && !isAcquiringRef.current && onClose) {
        onClose();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', handleEsc);
    }

    // Check initial permissions state silently to optimize first button tap
    if (typeof navigator !== 'undefined' && navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'geolocation' })
        .then(perm => {
          if (!isMountedRef.current || openSeq !== attemptSeqRef.current) return;
          console.log('[LOCATION_FLOW] permission_state', { state: perm.state });
          if (perm.state === 'denied') {
            setStatus(prev => (prev === 'idle' ? 'permission_permanently_blocked' : prev));
          }
        })
        .catch(() => {});
    }

    return () => {
      isMountedRef.current = false;
      attemptSeqRef.current += 1;
      if (watchdogTimerRef.current) {
        clearTimeout(watchdogTimerRef.current);
        watchdogTimerRef.current = null;
      }
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      isAcquiringRef.current = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', handleEsc);
      }
      if (typeof document !== 'undefined') {
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [isOpen, allowDismiss, onClose]);

  if (!isOpen) return null;

  const handleRequestLocation = () => {
    if (isAcquiringRef.current) return; // Prevent duplicate rapid taps
    isAcquiringRef.current = true;

    if (watchdogTimerRef.current) {
      clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }

    const cleanToken = String(tableToken || '').trim();
    console.log('[LOCATION_FLOW] geolocation_request_started', {
      slug: restaurantInfo?.slug,
      tableNumber,
      spaceType,
      hasQrToken: Boolean(cleanToken)
    });

    // Fast-Fail on Missing / Malformed QR Token before requesting GPS permission
    if (!cleanToken || !isValidQrTokenFormat(cleanToken)) {
      isAcquiringRef.current = false;
      setStatus('invalid_qr');
      setErrorMsg(`Invalid or unverified ${spaceTerm} QR code. Please scan the QR code printed at your ${spaceTermLower} to verify and place orders.`);
      return;
    }

    if (!navigator.geolocation) {
      isAcquiringRef.current = false;
      setStatus('error');
      setErrorMsg('Your mobile browser does not support GPS location. Please use a modern browser (Chrome or Safari).');
      return;
    }

    setStatus('requesting_location');
    setErrorMsg('');

    let hasTerminated = false;

    // Guaranteed outer watchdog timeout (15 seconds total)
    watchdogTimerRef.current = setTimeout(() => {
      if (!hasTerminated) {
        hasTerminated = true;
        isAcquiringRef.current = false;
        console.log('[LOCATION_FLOW] geolocation_timeout', { timeoutMs: 15000 });
        setStatus('location_timeout');
        setErrorMsg('Getting your GPS signal took too long. Please ensure Location is turned on and tap retry.');
      }
    }, 15000);

    const tier1Options = {
      enableHighAccuracy: false,
      timeout: 6000,
      maximumAge: 120000
    };

    const tier2Options = {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0
    };

    const processPosition = async (pos) => {
      if (hasTerminated) return;
      hasTerminated = true;
      if (watchdogTimerRef.current) {
        clearTimeout(watchdogTimerRef.current);
        watchdogTimerRef.current = null;
      }

      try {
        setStatus('verifying_with_server');
        const custLat = pos.coords.latitude;
        const custLng = pos.coords.longitude;
        const custAcc = Math.round(pos.coords.accuracy || 999);
        setAccuracyVal(custAcc);

        console.log('[LOCATION_FLOW] coordinates_received', {
          lat: custLat,
          lng: custLng,
          accuracy: custAcc
        });

        const slug = restaurantInfo?.slug || '';
        console.log('[LOCATION_FLOW] verify_request_started', {
          slug,
          table_number: tableNumber || '1',
          space_type: resolvedSpaceType,
          accuracy: custAcc
        });

        const verifyRes = await verifyCustomerLocationApi({
          slug,
          table_number: tableNumber || '1',
          space_type: resolvedSpaceType,
          table_token: cleanToken,
          latitude: custLat,
          longitude: custLng,
          accuracy: custAcc
        });

        console.log('[LOCATION_FLOW] verification_success', {
          verified: verifyRes.verified,
          distance_meters: verifyRes.distance_meters,
          allowed_radius: verifyRes.allowed_radius,
          hasToken: Boolean(verifyRes.location_token)
        });

        if (verifyRes.verified) {
          setDistanceInfo({
            distance: verifyRes.distance_meters,
            radius: verifyRes.allowed_radius
          });
          setStatus('verified');

          const verifiedPayload = {
            verificationToken: verifyRes.verification_token,
            verification_token: verifyRes.verification_token,
            locationToken: verifyRes.location_token,
            location_token: verifyRes.location_token,
            customerLat: custLat,
            customer_latitude: custLat,
            customerLng: custLng,
            customer_longitude: custLng,
            accuracy: custAcc,
            customer_accuracy: custAcc,
            distanceMeters: verifyRes.distance_meters,
            distance_meters: verifyRes.distance_meters,
            spaceType: resolvedSpaceType,
            tableNumber: tableNumber || '1',
            qrToken: cleanToken,
            timestamp: Date.now()
          };

          isAcquiringRef.current = false;
          if (!isMountedRef.current) return;
          if (onLocationVerified) {
            onLocationVerified(verifiedPayload);
          }

          if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
          closeTimerRef.current = setTimeout(() => {
            if (isMountedRef.current && onClose) onClose();
          }, 400);
        } else {
          isAcquiringRef.current = false;
          setDistanceInfo({
            distance: verifyRes.distance_meters,
            radius: verifyRes.allowed_radius
          });
          setStatus('outside_boundary');
          setErrorMsg(verifyRes.message || 'You appear to be outside the premises ordering area.');
        }
      } catch (apiErr) {
        isAcquiringRef.current = false;
        const errMsg = String(apiErr.message || '');
        const errCode = apiErr.error || apiErr.code || '';
        console.log('[LOCATION_FLOW] geolocation_error', { apiError: errMsg, errCode });

        if (errCode === 'invalid_qr' || errMsg.toLowerCase().includes('qr')) {
          setStatus('invalid_qr');
          setErrorMsg('Invalid or unverified QR code. Please scan the QR code at your location again.');
        } else if (errCode === 'table_mismatch' || errCode === 'space_mismatch') {
          setStatus('invalid_qr');
          setErrorMsg('Location verification mismatch. Please scan the QR code at your location again.');
        } else if (errMsg.toLowerCase().includes('accuracy') || errCode === 'low_accuracy') {
          setStatus('low_accuracy');
          setErrorMsg(errMsg || 'GPS signal accuracy is too weak.');
        } else if (errMsg.toLowerCase().includes('outside') || apiErr.status === 403 || errCode === 'outside_boundary') {
          setStatus('outside_boundary');
          setErrorMsg(errMsg || 'You appear to be outside the premises ordering area.');
        } else {
          setStatus('error');
          setErrorMsg(errMsg || 'Location verification failed. Please try again.');
        }
      }
    };

    const handleGpsFailure = (err) => {
      if (hasTerminated) return;
      hasTerminated = true;
      if (watchdogTimerRef.current) {
        clearTimeout(watchdogTimerRef.current);
        watchdogTimerRef.current = null;
      }
      isAcquiringRef.current = false;
      console.log('[LOCATION_FLOW] geolocation_error', { error: err.message, code: err.code });

      if (err.code === 1) {
        // GeolocationPositionError.PERMISSION_DENIED
        setStatus('permission_denied');
        setErrorMsg(`Location access was denied. Please allow location permissions to order from ${tableLabel || `this ${spaceTermLower}`}.`);
      } else if (err.code === 2) {
        // GeolocationPositionError.POSITION_UNAVAILABLE
        setStatus('location_services_off');
        setErrorMsg("Couldn't get your current location. Please make sure Location Services are turned on, then try again.");
      } else if (err.code === 3) {
        // GeolocationPositionError.TIMEOUT
        setStatus('location_timeout');
        setErrorMsg('Getting your location is taking longer than expected. Please check your connection and Location Services, then try again.');
      } else {
        setStatus('error');
        setErrorMsg("Couldn't get your current location. Please make sure Location Services are turned on, then try again.");
      }
    };

    const tryTier2HighAccuracy = () => {
      if (hasTerminated) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          processPosition(pos);
        },
        (err) => {
          handleGpsFailure(err);
        },
        tier2Options
      );
    };

    // Tier 1 Fast Fix first
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        processPosition(pos);
      },
      (err) => {
        if (hasTerminated) return;
        if (err.code === 1) {
          handleGpsFailure(err);
          return;
        }
        tryTier2HighAccuracy();
      },
      tier1Options
    );
  };

  const isBusy = status === 'requesting_location' || status === 'verifying_with_server';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${spaceTerm} Location Verification`}
      onClick={(e) => {
        if (e.target === e.currentTarget && allowDismiss && !isBusy && status !== 'verified' && onClose) {
          onClose();
        }
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        background: 'rgba(15, 23, 42, 0.78)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        animation: 'fadeIn 0.2s ease-out'
      }}
    >
      <div style={{
        background: 'var(--theme-modal-bg, #FFFFFF)',
        width: '100%',
        maxWidth: '430px',
        maxHeight: '90dvh',
        overflowY: 'auto',
        borderRadius: '24px',
        padding: '26px 20px',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.28)',
        border: '1.5px solid var(--theme-card-border, var(--theme-modal-border, var(--border-light, #E2E8F0)))',
        color: 'var(--text-dark, #0F172A)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        position: 'relative',
        boxSizing: 'border-box'
      }}>
        {/* Optional Dismiss / Browse Menu Button */}
        {allowDismiss && !isBusy && status !== 'verified' && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{
              position: 'absolute',
              top: '14px',
              right: '14px',
              background: 'var(--bg-secondary, #F1F5F9)',
              border: '1px solid var(--theme-card-border, transparent)',
              borderRadius: '50%',
              width: '40px',
              height: '40px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: 'var(--text-muted, #64748B)'
            }}
          >
            <X size={16} />
          </button>
        )}

        {/* ---------------------------------------------------- */}
        {/* STATE 1: IDLE / INITIAL PROMPT */}
        {/* ---------------------------------------------------- */}
        {status === 'idle' && (
          <>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '20px',
              background: '#DCFCE7',
              color: '#059669',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px',
              boxShadow: '0 4px 12px rgba(16, 185, 129, 0.15)'
            }}>
              <MapPin size={32} />
            </div>

            <h3 style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--text-dark, #0F172A)', margin: '0 0 6px 0' }}>
              Verify your location
            </h3>

            {tableLabel && (
              <span style={{
                fontSize: '0.78rem',
                fontWeight: 800,
                color: '#047857',
                background: '#ECFDF5',
                padding: '4px 12px',
                borderRadius: '12px',
                marginBottom: '12px',
                display: 'inline-block',
                border: '1px solid #A7F3D0'
              }}>
                {tableLabel}
              </span>
            )}

            <p style={{ fontSize: '0.86rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5, margin: '0 0 20px 0' }}>
              {spaceType === 'room'
                ? 'To place an order from this room, we need to verify that you are currently at the hotel.'
                : spaceType === 'cinema_seat' || spaceType === 'cinema'
                ? 'To place an order from this seat, we need to verify that you are currently inside the theatre.'
                : `To place an order from ${tableLabel || `this ${spaceTermLower}`}, we need to verify that you are currently at the premises.`}
            </p>

            <button
              onClick={handleRequestLocation}
              disabled={isBusy}
              style={{
                width: '100%',
                padding: '14px 20px',
                borderRadius: '14px',
                border: 'none',
                background: 'linear-gradient(135deg, #059669 0%, #10B981 100%)',
                color: '#FFFFFF',
                fontWeight: 900,
                fontSize: '0.94rem',
                cursor: isBusy ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                boxShadow: '0 6px 20px rgba(5, 150, 105, 0.35)'
              }}
            >
              <Navigation size={18} />
              Enable Location & Continue
            </button>

            {allowDismiss && (
              <button
                onClick={onClose}
                style={{
                  marginTop: '12px',
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted, #64748B)',
                  fontSize: '0.80rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  padding: '6px'
                }}
              >
                Browse Menu First
              </button>
            )}
          </>
        )}

        {/* ---------------------------------------------------- */}
        {/* STATE 2: REQUESTING LOCATION / VERIFYING */}
        {/* ---------------------------------------------------- */}
        {isBusy && (
          <>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '20px',
              background: '#E0F2FE',
              color: '#0284C7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px'
            }}>
              <Compass size={32} style={{ animation: 'spin 3s linear infinite' }} />
            </div>

            <h3 style={{ fontSize: '1.20rem', fontWeight: 900, color: 'var(--text-dark, #0F172A)', margin: '0 0 8px 0' }}>
              {status === 'requesting_location' ? 'Acquiring GPS location...' : 'Verifying premises boundary...'}
            </h3>

            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5, margin: '0 0 18px 0' }}>
              {status === 'requesting_location'
                ? 'Please tap "Allow" if your browser displays a permission prompt.'
                : 'Validating premises ordering boundary with server...'}
            </p>

            <div style={{
              width: '100%',
              padding: '12px',
              borderRadius: '12px',
              background: 'var(--bg-secondary, #F8FAFC)',
              border: '1px solid var(--theme-card-border, #E2E8F0)',
              fontSize: '0.80rem',
              color: '#0284C7',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px'
            }}>
              <Radio size={14} style={{ animation: 'pulse 1.5s infinite' }} />
              <span>Checking Satellite & Network Signals...</span>
            </div>
          </>
        )}

        {/* ---------------------------------------------------- */}
        {/* STATE 3: VERIFIED SUCCESS */}
        {/* ---------------------------------------------------- */}
        {status === 'verified' && (
          <>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '20px',
              background: '#DCFCE7',
              color: '#15803D',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px'
            }}>
              <CheckCircle2 size={36} />
            </div>

            <h3 style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--primary-emerald, #15803D)', margin: '0 0 8px 0' }}>
              Location Verified!
            </h3>

            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted, #475569)', lineHeight: 1.5, margin: 0 }}>
              You are on premises. Digital ordering is now enabled.
            </p>
          </>
        )}

        {/* ---------------------------------------------------- */}
        {/* STATE 4: OUTSIDE BOUNDARY */}
        {/* ---------------------------------------------------- */}
        {status === 'outside_boundary' && (
          <>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '20px',
              background: '#FEF2F2',
              color: '#DC2626',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px'
            }}>
              <AlertCircle size={32} />
            </div>

            <h3 style={{ fontSize: '1.15rem', fontWeight: 900, color: '#EF4444', margin: '0 0 8px 0' }}>
              You appear to be outside the ordering area.
            </h3>

            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5, margin: '0 0 16px 0' }}>
              {errorMsg || 'Orders can only be placed while physically present at the premises.'}
            </p>

            <button
              onClick={handleRequestLocation}
              disabled={isBusy}
              style={{
                width: '100%',
                padding: '13px 20px',
                borderRadius: '14px',
                border: 'none',
                background: 'var(--theme-btn-gradient, #0F172A)',
                color: 'var(--theme-btn-text, #FFFFFF)',
                fontWeight: 900,
                fontSize: '0.90rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
            >
              <RotateCcw size={16} />
              Try Again
            </button>
          </>
        )}

        {/* ---------------------------------------------------- */}
        {/* STATE 5: DEVICE LOCATION / GPS SERVICES ARE OFF */}
        {/* ---------------------------------------------------- */}
        {status === 'location_services_off' && (
          <>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '20px',
              background: '#FEF2F2',
              color: '#DC2626',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px'
            }}>
              <Smartphone size={32} />
            </div>

            <h3 style={{ fontSize: '1.15rem', fontWeight: 900, color: 'var(--text-dark, #0F172A)', margin: '0 0 6px 0' }}>
              Check Location Services
            </h3>

            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted, #475569)', lineHeight: 1.5, margin: '0 0 14px 0' }}>
              {errorMsg || "Couldn't get your current location. Please make sure Location Services are turned on, then try again."}
            </p>

            <div style={{
              background: 'var(--bg-secondary, #F8FAFC)',
              border: '1px solid var(--theme-card-border, #E2E8F0)',
              borderRadius: '14px',
              padding: '12px 14px',
              fontSize: '0.78rem',
              color: 'var(--text-dark, #334155)',
              lineHeight: 1.5,
              textAlign: 'left',
              marginBottom: '16px',
              width: '100%',
              boxSizing: 'border-box'
            }}>
              <strong style={{ display: 'block', color: 'var(--text-dark, #0F172A)', marginBottom: '4px' }}>📱 How to turn on:</strong>
              • <strong>Android:</strong> Swipe down notification bar from the top of your screen and tap the <strong>Location / GPS</strong> tile.<br />
              • <strong>iPhone:</strong> Open <strong>Settings ➔ Privacy & Security ➔ Location Services</strong> and toggle <strong>ON</strong>.
            </div>

            <button
              onClick={handleRequestLocation}
              disabled={isBusy}
              style={{
                width: '100%',
                padding: '13px 20px',
                borderRadius: '14px',
                border: 'none',
                background: 'linear-gradient(135deg, #059669 0%, #10B981 100%)',
                color: '#FFFFFF',
                fontWeight: 900,
                fontSize: '0.90rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                boxShadow: '0 4px 14px rgba(5, 150, 105, 0.3)'
              }}
            >
              <RotateCcw size={16} />
              Try Again
            </button>
          </>
        )}

        {/* ---------------------------------------------------- */}
        {/* STATE 6: PERMISSION DENIED (TEMPORARY / PROMPT) */}
        {/* ---------------------------------------------------- */}
        {status === 'permission_denied' && (
          <>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '20px',
              background: '#FEF3C7',
              color: '#D97706',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px'
            }}>
              <Lock size={32} />
            </div>

            <h3 style={{ fontSize: '1.15rem', fontWeight: 900, color: 'var(--text-dark, #0F172A)', margin: '0 0 8px 0' }}>
              Location permission is required for live ordering
            </h3>

            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5, margin: '0 0 16px 0' }}>
              To place an order from {tableLabel || `this ${spaceTermLower}`}, please grant location access when prompted by your browser.
            </p>

            <button
              onClick={handleRequestLocation}
              disabled={isBusy}
              style={{
                width: '100%',
                padding: '13px 20px',
                borderRadius: '14px',
                border: 'none',
                background: 'linear-gradient(135deg, #059669 0%, #10B981 100%)',
                color: '#FFFFFF',
                fontWeight: 900,
                fontSize: '0.90rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
            >
              <Navigation size={16} />
              Enable Location & Continue
            </button>
          </>
        )}

        {/* ---------------------------------------------------- */}
        {/* STATE 7: PERMISSION PERMANENTLY BLOCKED */}
        {/* ---------------------------------------------------- */}
        {status === 'permission_permanently_blocked' && (
          <>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '20px',
              background: '#FEF3C7',
              color: '#D97706',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px'
            }}>
              <Lock size={32} />
            </div>

            <h3 style={{ fontSize: '1.15rem', fontWeight: 900, color: 'var(--text-dark, #0F172A)', margin: '0 0 8px 0' }}>
              Location permission is blocked
            </h3>

            <div style={{
              background: 'var(--bg-secondary, #F8FAFC)',
              border: '1px solid var(--theme-card-border, #E2E8F0)',
              borderRadius: '14px',
              padding: '12px 14px',
              fontSize: '0.78rem',
              color: 'var(--text-dark, #334155)',
              lineHeight: 1.5,
              textAlign: 'left',
              marginBottom: '16px',
              width: '100%',
              boxSizing: 'border-box'
            }}>
              <strong style={{ display: 'block', color: 'var(--text-dark, #0F172A)', marginBottom: '4px' }}>🔒 How to unblock in browser:</strong>
              1. Tap the 🔒 <strong>Lock</strong> or ⓘ icon in your browser address bar (top).<br />
              2. Tap <strong>Permissions ➔ Location</strong> and select <strong>Allow</strong>.<br />
              3. Tap <strong>Try Again</strong> below.
            </div>

            <button
              onClick={handleRequestLocation}
              disabled={isBusy}
              style={{
                width: '100%',
                padding: '13px 20px',
                borderRadius: '14px',
                border: 'none',
                background: 'linear-gradient(135deg, #059669 0%, #10B981 100%)',
                color: '#FFFFFF',
                fontWeight: 900,
                fontSize: '0.90rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
            >
              <RotateCcw size={16} />
              Try Again
            </button>
          </>
        )}

        {/* ---------------------------------------------------- */}
        {/* STATE 8: GPS TIMEOUT */}
        {/* ---------------------------------------------------- */}
        {status === 'location_timeout' && (
          <>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '20px',
              background: '#FEF2F2',
              color: '#DC2626',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px'
            }}>
              <AlertCircle size={32} />
            </div>

            <h3 style={{ fontSize: '1.15rem', fontWeight: 900, color: 'var(--text-dark, #0F172A)', margin: '0 0 8px 0' }}>
              Location verification timed out
            </h3>

            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5, margin: '0 0 16px 0' }}>
              Getting your location is taking longer than expected. Please check your connection and Location Services, then try again.
            </p>

            <button
              onClick={handleRequestLocation}
              disabled={isBusy}
              style={{
                width: '100%',
                padding: '13px 20px',
                borderRadius: '14px',
                border: 'none',
                background: 'var(--theme-btn-gradient, #0F172A)',
                color: 'var(--theme-btn-text, #FFFFFF)',
                fontWeight: 900,
                fontSize: '0.90rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
            >
              <RotateCcw size={16} />
              Try Again
            </button>
          </>
        )}

        {/* ---------------------------------------------------- */}
        {/* STATE 9: LOW ACCURACY */}
        {/* ---------------------------------------------------- */}
        {status === 'low_accuracy' && (
          <>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '20px',
              background: '#FEF3C7',
              color: '#D97706',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px'
            }}>
              <Compass size={32} />
            </div>

            <h3 style={{ fontSize: '1.15rem', fontWeight: 900, color: 'var(--text-dark, #0F172A)', margin: '0 0 8px 0' }}>
              Low GPS Accuracy
            </h3>

            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5, margin: '0 0 16px 0' }}>
              {errorMsg || `GPS signal accuracy is too weak${accuracyVal ? ` (±${accuracyVal}m)` : ''}. Please move closer to a window or ensure High Accuracy Location is enabled.`}
            </p>

            <button
              onClick={handleRequestLocation}
              disabled={isBusy}
              style={{
                width: '100%',
                padding: '13px 20px',
                borderRadius: '14px',
                border: 'none',
                background: 'linear-gradient(135deg, #059669 0%, #10B981 100%)',
                color: '#FFFFFF',
                fontWeight: 900,
                fontSize: '0.90rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
            >
              <RotateCcw size={16} />
              Try Again
            </button>
          </>
        )}

        {/* ---------------------------------------------------- */}
        {/* STATE 10: INVALID / UNVERIFIED QR CODE */}
        {/* ---------------------------------------------------- */}
        {status === 'invalid_qr' && (
          <>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '20px',
              background: '#FEF2F2',
              color: '#DC2626',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px'
            }}>
              <AlertCircle size={32} />
            </div>

            <h3 style={{ fontSize: '1.15rem', fontWeight: 900, color: 'var(--text-dark, #0F172A)', margin: '0 0 8px 0' }}>
              Invalid {spaceTerm} QR
            </h3>

            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5, margin: '0 0 18px 0' }}>
              {errorMsg || `This QR code is incomplete or has been changed. Please scan the QR code at your ${spaceTermLower} again.`}
            </p>

            <button
              onClick={onClose}
              style={{
                width: '100%',
                padding: '13px 20px',
                borderRadius: '14px',
                border: 'none',
                background: 'var(--theme-btn-gradient, #0F172A)',
                color: 'var(--theme-btn-text, #FFFFFF)',
                fontWeight: 900,
                fontSize: '0.90rem',
                cursor: 'pointer'
              }}
            >
              Browse Menu
            </button>
          </>
        )}

        {/* ---------------------------------------------------- */}
        {/* STATE 11: GENERIC FALLBACK ERROR */}
        {/* ---------------------------------------------------- */}
        {status === 'error' && (
          <>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '20px',
              background: '#FEF2F2',
              color: '#DC2626',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px'
            }}>
              <AlertCircle size={32} />
            </div>

            <h3 style={{ fontSize: '1.15rem', fontWeight: 900, color: 'var(--text-dark, #0F172A)', margin: '0 0 8px 0' }}>
              Location Verification Error
            </h3>

            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted, #64748B)', lineHeight: 1.5, margin: '0 0 16px 0' }}>
              {errorMsg || "We couldn't get your current location. Please make sure Location Services are turned on and try again."}
            </p>

            <button
              onClick={handleRequestLocation}
              disabled={isBusy}
              style={{
                width: '100%',
                padding: '13px 20px',
                borderRadius: '14px',
                border: 'none',
                background: 'var(--theme-btn-gradient, #0F172A)',
                color: 'var(--theme-btn-text, #FFFFFF)',
                fontWeight: 900,
                fontSize: '0.90rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
            >
              <RotateCcw size={16} />
              Try Again
            </button>
          </>
        )}
      </div>
    </div>
  );
}
