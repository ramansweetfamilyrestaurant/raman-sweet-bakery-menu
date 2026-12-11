import React, { useState, useRef, useEffect } from 'react';
import { Search, X } from 'lucide-react';
import { triggerHaptic } from '../utils/haptics';
import { getComboTerminology } from '../utils/businessTaxonomy';
import { getCurrencySymbol } from '../utils/currencyHelper';

export default function SearchBar({
  value = '',
  onChange,
  onClear,
  activeQuickFilter = '',
  onQuickFilter,
  totalResultsCount,
  filtersVisibility,
  businessType,
  serviceModel,
  restoType,
  foodType,
  isPureVeg: isPureVegProp,
  lang = 'en',
  currencySymbol = '₹'
}) {
  const [isFocused, setIsFocused] = useState(false);
  const [placeholderIdx, setPlaceholderIdx] = useState(0);
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const cleanFood = String(foodType || '').trim().toLowerCase();
  const cleanResto = String(restoType || '').trim().toLowerCase();
  const isPureVeg = (isPureVegProp === true || isPureVegProp === 1 || isPureVegProp === '1' || isPureVegProp === 'true')
    || ['pure_veg', 'veg', 'vegetarian', 'vegan', 'only_veg'].includes(cleanFood)
    || ['pure_veg', 'veg', 'vegetarian'].includes(cleanResto);

  const vis = {
    must_try: true,
    combo: true,
    special: true,
    under100: true,
    ...filtersVisibility,
    ...(isPureVeg ? { veg: false, nonveg: false, egg: false } : {})
  };

  const displaySym = getCurrencySymbol(currencySymbol);
  const comboTerms = getComboTerminology({ business_type: businessType, resto_type: restoType });
  const stripEmoji = (txt) => String(txt || '').replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\s]+/u, '').trim();
  const allFilters = [
    { id: '', label: lang === 'hi' ? 'सभी' : 'All', show: true },
    { id: 'combo', label: stripEmoji(lang === 'hi' ? comboTerms.quickFilterHi : comboTerms.quickFilterEn), show: vis.combo !== false },
    { id: 'veg', label: lang === 'hi' ? 'केवल शाकाहारी' : 'Pure Veg', show: !isPureVeg && vis.veg !== false },
    { id: 'nonveg', label: lang === 'hi' ? 'नॉन-वेज' : 'Non-Veg', show: !isPureVeg && vis.nonveg !== false },
    { id: 'egg', label: lang === 'hi' ? 'अंडा' : 'Egg', show: !isPureVeg && vis.egg !== false },
    { id: 'must_try', label: lang === 'hi' ? 'मस्ट ट्राई' : 'Must Try', show: vis.must_try !== false },
    { id: 'special', label: lang === 'hi' ? 'स्पेशल' : 'Special', show: vis.special !== false },
    { id: 'under100', label: lang === 'hi' ? `${displaySym}100 से कम` : `Under ${displaySym}100`, show: vis.under100 !== false }
  ];

  const filters = allFilters.filter(f => f.show);

  // Active filter label for summary chip
  const activeFilterObj = allFilters.find(f => f.id === activeQuickFilter);
  const activeFilterLabel = activeFilterObj ? activeFilterObj.label.replace(/^[^\w\u0900-\u097F]+/, '').trim() : '';
  const hasActiveSearchOrFilter = Boolean((value && String(value).trim()) || activeQuickFilter);

  // Filters show ONLY when user taps/focuses into search, or when a filter/query is actively applied
  const showFilters = isFocused || hasActiveSearchOrFilter;

  // Handle click/tap outside to collapse filters when idle and empty
  useEffect(() => {
    function handleClickOutside(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        if (!value?.trim() && !activeQuickFilter) {
          setIsFocused(false);
        }
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside, { passive: true });
    };
  }, [value, activeQuickFilter]);

  const handleFilterClick = (filterId) => {
    if (!onQuickFilter) return;
    triggerHaptic('light');
    if (filterId === '') {
      onQuickFilter('');
    } else {
      // Toggle off if already active, otherwise activate
      onQuickFilter(activeQuickFilter === filterId ? '' : filterId);
    }
  };

  const handleClearAll = () => {
    triggerHaptic('light');
    if (onClear) onClear();
    if (onQuickFilter) onQuickFilter('');
    setIsFocused(false);
  };

  const getSearchSuggestions = () => {
    const rawBiz = String(businessType || cleanResto || '').trim().toLowerCase();
    const rawSvc = String(serviceModel || '').trim().toLowerCase();
    const biz = (rawBiz === 'cinema' || rawBiz === 'theatre' || rawBiz === 'theater' || rawSvc === 'cinema' || rawSvc === 'seat_service')
      ? 'cinema_theatre'
      : rawBiz;
    const byType = {
      cafe: lang === 'hi'
        ? ['कॉफी खोजें...', 'स्नैक्स खोजें...', 'कोल्ड ड्रिंक्स खोजें...']
        : ['Search "Cold Coffee"...', 'Search "Sandwiches"...', 'Search "Desserts"...'],
      bakery_confectionery: lang === 'hi'
        ? ['केक खोजें...', 'पेस्ट्री खोजें...', 'बेकरी आइटम खोजें...']
        : ['Search "Cakes"...', 'Search "Pastries"...', 'Search "Breads"...'],
      sweet_shop: lang === 'hi'
        ? ['मिठाई खोजें...', 'नमकीन खोजें...', 'गिफ्ट पैक खोजें...']
        : ['Search "Mithai"...', 'Search "Namkeen"...', 'Search "Gift Packs"...'],
      juice_beverage: lang === 'hi'
        ? ['जूस खोजें...', 'शेक खोजें...', 'स्मूदी खोजें...']
        : ['Search "Fresh Juice"...', 'Search "Shakes"...', 'Search "Smoothies"...'],
      ice_cream_dessert: lang === 'hi'
        ? ['आइसक्रीम खोजें...', 'डेज़र्ट खोजें...', 'संडे खोजें...']
        : ['Search "Ice Cream"...', 'Search "Sundaes"...', 'Search "Desserts"...'],
      cinema_theatre: lang === 'hi'
        ? ['पॉपकॉर्न खोजें...', 'कॉम्बो खोजें...', 'कोल्ड ड्रिंक्स खोजें...']
        : ['Search "Popcorn"...', 'Search "Combos"...', 'Search "Cold Drinks"...'],
      lounge: lang === 'hi'
        ? ['मॉकटेल खोजें...', 'स्टार्टर्स खोजें...', 'ड्रिंक्स खोजें...']
        : ['Search "Mocktails"...', 'Search "Starters"...', 'Search "Drinks"...'],
      pub_bar: lang === 'hi'
        ? ['ड्रिंक्स खोजें...', 'स्टार्टर्स खोजें...', 'प्लैटर खोजें...']
        : ['Search "Drinks"...', 'Search "Starters"...', 'Search "Platters"...'],
      club: lang === 'hi'
        ? ['ड्रिंक्स खोजें...', 'स्टार्टर्स खोजें...', 'मिक्स खोजें...']
        : ['Search "Drinks"...', 'Search "Starters"...', 'Search "Mixers"...'],
      fast_food_qsr: lang === 'hi'
        ? ['बर्गर खोजें...', 'कॉम्बो खोजें...', 'रोल्स खोजें...']
        : ['Search "Burgers"...', 'Search "Combos"...', 'Search "Rolls"...'],
      food_truck: lang === 'hi'
        ? ['स्नैक्स खोजें...', 'रोल्स खोजें...', 'ड्रिंक्स खोजें...']
        : ['Search "Snacks"...', 'Search "Rolls"...', 'Search "Drinks"...']
    };
    if (byType[biz]) return byType[biz];
    return lang === 'hi'
      ? ['मेनू में आइटम खोजें...', 'बेस्टसेलर खोजें...', 'कॉम्बो खोजें...']
      : ['Search "Biryani"...', 'Search "Starters"...', 'Search "Combos"...'];
  };

  const suggestions = getSearchSuggestions();
  const placeholderText = suggestions[placeholderIdx % suggestions.length];
  const showAnimatedPlaceholder = !value && !isFocused;

  useEffect(() => {
    if (!showAnimatedPlaceholder || suggestions.length <= 1) return undefined;
    const timer = setInterval(() => {
      setPlaceholderIdx((prev) => (prev + 1) % suggestions.length);
    }, 2400);
    return () => clearInterval(timer);
  }, [showAnimatedPlaceholder, suggestions.length]);

  return (
    <div
      ref={containerRef}
      style={{
        maxWidth: '800px',
        margin: '0 auto',
        width: '100%',
        padding: '10px 12px 4px',
        boxSizing: 'border-box',
        transition: 'all 0.2s ease-in-out'
      }}
    >
      {/* Search Input Box */}
      <style>{`
        @keyframes tqSearchSlideIn {
          0% { opacity: 0; transform: translateY(7px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .tq-search-input,
        .tq-search-input::placeholder {
          font-size: 0.86rem !important;
        }
      `}</style>
      <div style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        width: '100%',
        marginBottom: showFilters ? '8px' : '0px',
        transition: 'margin-bottom 0.2s ease'
      }}>
        <Search
          size={16}
          strokeWidth={2.2}
          color={isFocused ? 'var(--theme-primary, var(--primary-emerald, #059669))' : '#64748B'}
          style={{
            position: 'absolute',
            left: '14px',
            pointerEvents: 'none',
            transform: isFocused ? 'scale(1.12)' : 'scale(1)',
            transition: 'color 0.2s ease, transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
          }}
        />

        {showAnimatedPlaceholder && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '38px',
              right: '38px',
              pointerEvents: 'none',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              height: '22px'
            }}
          >
            <span
              key={placeholderIdx}
              style={{
                fontSize: '0.86rem',
                fontWeight: 500,
                color: '#64748B',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                animation: 'tqSearchSlideIn 0.36s cubic-bezier(0.16, 1, 0.3, 1)'
              }}
            >
              {placeholderText}
            </span>
          </div>
        )}

        <input
          ref={inputRef}
          type="text"
          className="tq-search-input"
          inputMode="search"
          enterKeyHint="search"
          aria-label={placeholderText}
          value={value}
          onFocus={() => setIsFocused(true)}
          onClick={() => setIsFocused(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              handleClearAll();
              e.currentTarget.blur();
            }
          }}
          onChange={(e) => {
            setIsFocused(true);
            if (onChange) onChange(e.target.value);
          }}
          placeholder={showAnimatedPlaceholder ? '' : placeholderText}
          style={{
            width: '100%',
            height: '40px',
            padding: '0 38px 0 38px',
            fontSize: '0.84rem',
            boxSizing: 'border-box',
            fontWeight: 500,
            background: 'var(--theme-input-bg, #FFFFFF)',
            color: 'var(--text-dark, #0F172A)',
            border: isFocused
              ? '1.5px solid var(--theme-primary, var(--primary-emerald, #059669))'
              : '1px solid var(--theme-card-border, rgba(15, 23, 42, 0.12))',
            borderRadius: '12px',
            boxShadow: isFocused
              ? '0 4px 14px rgba(15, 23, 42, 0.10)'
              : '0 2px 8px rgba(15, 23, 42, 0.05)',
            outline: 'none',
            transition: 'border-color 0.18s ease, box-shadow 0.18s ease'
          }}
        />

        {value && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              if (onClear) onClear();
              if (inputRef.current) inputRef.current.focus();
            }}
            aria-label={lang === 'hi' ? 'खोज शब्द साफ़ करें' : 'Clear search text'}
            style={{
              position: 'absolute',
              right: '8px',
              width: '24px',
              height: '24px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
              borderRadius: '50%',
              background: 'var(--bg-secondary, #F1F5F9)',
              color: 'var(--text-muted, #64748B)',
              border: 'none',
              cursor: 'pointer'
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>

      {/* Quick Micro-Filter Pills: Unified with CategoryJumpRail aesthetic */}
      {showFilters && filters.length > 1 && (
        <div
          className="no-scrollbar"
          style={{
            display: 'flex',
            gap: '6px',
            overflowX: 'auto',
            WebkitOverflowScrolling: 'touch',
            paddingBottom: '2px',
            paddingRight: '14px',
            maskImage: 'linear-gradient(to right, #000 0%, #000 94%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to right, #000 0%, #000 94%, transparent 100%)',
            animation: 'fadeIn 0.18s ease-in-out'
          }}
        >
          {filters.map((f, i) => {
            const isSelected = activeQuickFilter === f.id || (f.id === '' && !activeQuickFilter);
            return (
              <button
                key={f.id || i}
                type="button"
                aria-pressed={isSelected}
                className="tq-pill-smooth"
                onMouseDown={(e) => {
                  // Prevent input blur so filters stay open smoothly
                  e.preventDefault();
                }}
                onClick={() => handleFilterClick(f.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  height: '26px',
                  padding: '0 9px',
                  fontSize: '0.70rem',
                  fontWeight: isSelected ? 800 : 700,
                  flexShrink: 0,
                  borderRadius: 'var(--radius-pill)',
                  background: isSelected ? 'var(--theme-nav-active, var(--primary-emerald))' : 'var(--theme-card-bg, var(--bg-card, #FFFFFF))',
                  color: isSelected ? 'var(--theme-nav-active-text, #FFFFFF)' : 'var(--text-dark)',
                  border: isSelected
                    ? '1px solid var(--theme-primary, var(--primary-emerald))'
                    : '1px solid var(--theme-card-border, rgba(148, 163, 184, 0.28))',
                  whiteSpace: 'nowrap',
                  boxShadow: isSelected ? '0 2px 6px rgba(10, 35, 21, 0.14)' : 'none',
                  animation: 'tqCardIn 0.2s cubic-bezier(0.16, 1, 0.3, 1) both',
                  animationDelay: `${Math.min(i * 25, 150)}ms`,
                  cursor: 'pointer'
                }}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Slim Single-Line Active Search/Filter Summary without bulky border box */}
      {showFilters && hasActiveSearchOrFilter && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          marginTop: '4px',
          padding: '2px 4px 0',
          fontSize: '0.72rem',
          fontWeight: 600,
          color: 'var(--text-muted)',
          animation: 'fadeIn 0.18s ease-in-out'
        }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap', minWidth: 0, flex: 1 }}>
            <span>
              {lang === 'hi'
                ? `${totalResultsCount !== undefined ? totalResultsCount : ''} परिणाम`
                : `${totalResultsCount !== undefined ? totalResultsCount : ''} matches`}
            </span>
            {activeFilterLabel && (
              <span style={{
                background: 'var(--theme-badge-bg, var(--bg-secondary))',
                color: 'var(--text-dark)',
                border: '1px solid var(--theme-card-border, rgba(148, 163, 184, 0.3))',
                padding: '0 7px',
                borderRadius: '9999px',
                fontSize: '0.68rem',
                fontWeight: 700
              }}>
                {activeFilterLabel}
              </span>
            )}
            {value && (
              <span style={{ fontStyle: 'italic', color: 'var(--text-dark)', overflowWrap: 'anywhere' }}>
                "{value}"
              </span>
            )}
          </span>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleClearAll}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#DC2626',
              fontWeight: 800,
              fontSize: '0.71rem',
              cursor: 'pointer',
              padding: '2px 4px',
              whiteSpace: 'nowrap'
            }}
          >
            {lang === 'hi' ? 'हटाएं ✕' : 'Clear ✕'}
          </button>
        </div>
      )}
    </div>
  );
}
