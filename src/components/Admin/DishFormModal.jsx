import React, { useState, useEffect, useRef } from 'react';
import { X, Upload, Sparkles, AlertCircle, Trash2, Tag, Globe, Sliders, Flame, Layers, Utensils, Check } from 'lucide-react';
import { uploadImage, deleteImageApi } from '../../api/client';
import { resolveImageUrl, getDishImageUrl } from '../../utils/imageHelper';
import { getCurrencySymbol } from '../../utils/currencyHelper';
import { getBusinessTerminology, isAuthoritativePureVeg, resolveBusinessProfile } from '../../utils/businessTaxonomy';
import { translateFoodNameToHindi } from '../../utils/hindiFoodTranslator';
import { isFlagEnabled } from '../../utils/customerHelpers';

export default function DishFormModal({ dish, defaultCategoryId = '', categories, token, modifiersEnabled = true, currencySymbol = '₹', restaurantInfo = {}, onSave, onClose }) {
  const displayCurrency = getCurrencySymbol(currencySymbol);
  const terminology = getBusinessTerminology(restaurantInfo || {});
  const itemLabel = terminology.dishSingular || 'Item';
  const businessProfile = resolveBusinessProfile(restaurantInfo || {});
  const isPureVegResto = isAuthoritativePureVeg(restaurantInfo);

  const safeCategoriesList = Array.isArray(categories) ? categories : [];
  const validDefaultCatId = (defaultCategoryId && safeCategoriesList.some(c => String(c.id) === String(defaultCategoryId)))
    ? defaultCategoryId
    : '';
  const initialCatId = dish?.category_id || validDefaultCatId || safeCategoriesList[0]?.id || '';

  const [activeTab, setActiveTab] = useState('basic'); // 'basic' | 'pricing' | 'details'
  const [categoryId, setCategoryId] = useState(initialCatId);

  useEffect(() => {
    const hasCurrent = safeCategoriesList.some(c => String(c.id) === String(categoryId));
    if ((!categoryId || !hasCurrent) && safeCategoriesList.length > 0) {
      setCategoryId(dish?.category_id || validDefaultCatId || safeCategoriesList[0].id);
    }
  }, [safeCategoriesList, dish, validDefaultCatId, categoryId]);

  const [name, setName] = useState(dish?.name || '');
  const [nameHi, setNameHi] = useState(dish?.name_hi || '');
  const [description, setDescription] = useState(dish?.description || '');
  const [descriptionHi, setDescriptionHi] = useState(dish?.description_hi || '');
  const [price, setPrice] = useState(dish?.price !== undefined && dish?.price !== null ? dish.price : '');
  const [priceHalf, setPriceHalf] = useState(dish?.price_half !== undefined && dish?.price_half !== null ? dish.price_half : '');
  const [hasHalf, setHasHalf] = useState(Boolean(dish?.price_half !== undefined && dish?.price_half !== null && dish?.price_half !== ''));
  const [portionHalfLabel, setPortionHalfLabel] = useState(dish?.portion_half_label || 'Half');
  const [portionFullLabel, setPortionFullLabel] = useState(dish?.portion_full_label || 'Full');
  
  const parseInitialModifiers = () => {
    if (!dish?.modifiers) return [];
    if (Array.isArray(dish.modifiers)) return dish.modifiers;
    try {
      const parsed = JSON.parse(dish.modifiers);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };
  const [modifiers, setModifiers] = useState(parseInitialModifiers);

  const [portion, setPortion] = useState(dish?.portion || '');
  const [badge, setBadge] = useState(dish?.badge || '');
  const [ingredients, setIngredients] = useState(dish?.ingredients || '');
  const [tasteProfile, setTasteProfile] = useState(dish?.taste_profile || '');
  const defaultInitialType = dish?.type || (isPureVegResto ? 'veg' : (businessProfile.food_type === 'non_veg' ? 'nonveg' : 'veg'));
  const [type, setType] = useState(defaultInitialType); // 'veg', 'nonveg', 'egg'
  const [image, setImage] = useState(dish?.image ? resolveImageUrl(dish.image) : '');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [available, setAvailable] = useState(
    dish
      ? (isFlagEnabled(dish.available, true) && dish.is_available !== false)
      : true
  );
  
  const [tempUploadedImages, setTempUploadedImages] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  const handleCancelClose = () => {
    if (saving || uploading) return;
    if (tempUploadedImages.length > 0) {
      tempUploadedImages.forEach(img => {
        if (img && img !== dish?.image) {
          deleteImageApi(img, token).catch(() => {});
        }
      });
    }
    onClose();
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !saving && !uploading) {
        handleCancelClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saving, uploading, tempUploadedImages, dish?.image, token, onClose]);

  const handleAddModifier = () => {
    setModifiers([...modifiers, { name: '', price: '' }]);
  };
  const handleUpdateModifier = (idx, field, value) => {
    setModifiers(modifiers.map((m, i) => i === idx ? { ...m, [field]: value } : m));
  };
  const handleRemoveModifier = (idx) => {
    setModifiers(modifiers.filter((_, i) => i !== idx));
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (e.target) e.target.value = '';

    if (file.size > 5 * 1024 * 1024) {
      setError('File size must be under 5MB.');
      return;
    }

    setUploading(true);
    setError('');
    try {
      const oldTempImage = image;
      const res = await uploadImage(file, token, 'dishes');
      const resolvedRes = resolveImageUrl(res);
      setImage(resolvedRes);
      setTempUploadedImages(prev => [...prev, resolvedRes]);
      if (oldTempImage && oldTempImage !== dish?.image) {
        deleteImageApi(oldTempImage, token).catch(() => {});
      }
    } catch (err) {
      setError(err.message || 'Image upload failed');
    } finally {
      setUploading(false);
    }
  };

  const validateFields = (scope = 'all') => {
    const trimmedName = name.trim();
    if (scope === 'basic' || scope === 'all') {
      if (!trimmedName || price === '' || price === null || categoryId === '' || categoryId === null) {
        setActiveTab('basic');
        setError(`Category, ${itemLabel} Name, and Full Price are required.`);
        return false;
      }

      if (isNaN(Number(price)) || Number(price) < 0) {
        setActiveTab('basic');
        setError('Full price must be a valid non-negative number.');
        return false;
      }

      if (image && !image.startsWith('http://') && !image.startsWith('https://') && !image.startsWith('/api/') && !image.startsWith('/uploads/') && !image.startsWith('/images/')) {
        setActiveTab('basic');
        setError('Please enter a valid image URL (must start with http://, https://, or local paths).');
        return false;
      }
    }

    if (scope === 'pricing' || scope === 'all') {
      if (price === '' || price === null || isNaN(Number(price)) || Number(price) < 0) {
        setActiveTab('pricing');
        setError('Full price must be a valid non-negative number.');
        return false;
      }

      if (hasHalf) {
        if (priceHalf === '' || priceHalf === null) {
          setActiveTab('pricing');
          setError('Half price is required when half portion is enabled.');
          return false;
        }
        if (isNaN(Number(priceHalf)) || Number(priceHalf) < 0) {
          setActiveTab('pricing');
          setError('Half price must be a valid non-negative number.');
          return false;
        }
        if (Number(priceHalf) > Number(price)) {
          setActiveTab('pricing');
          setError('Half price cannot be greater than full price.');
          return false;
        }
      }

      const hasInvalidModifier = modifiers.some(m => m.name && m.name.trim() !== '' && (isNaN(Number(m.price)) || Number(m.price) < 0));
      if (hasInvalidModifier) {
        setActiveTab('pricing');
        setError('Add-on prices must be valid non-negative numbers.');
        return false;
      }
    }

    return true;
  };

  const handleNextStep = () => {
    setError('');
    if (activeTab === 'basic') {
      if (!validateFields('basic')) return;
      setActiveTab('pricing');
    } else if (activeTab === 'pricing') {
      if (!validateFields('pricing')) return;
      setActiveTab('details');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (activeTab !== 'details') {
      handleNextStep();
      return;
    }

    if (!validateFields('all')) return;
    const trimmedName = name.trim();

    setSaving(true);
    setError('');
    try {
      const cleanModifiers = (modifiersEnabled !== false)
        ? modifiers.filter(m => m.name && m.name.trim() !== '').map(m => ({
            name: m.name.trim(),
            price: Number(m.price) || 0
          }))
        : (dish ? parseInitialModifiers() : []);

      await onSave({
        category_id: Number(categoryId),
        name: trimmedName,
        name_hi: nameHi.trim() || translateFoodNameToHindi(name.trim()),
        description: description.trim(),
        description_hi: descriptionHi.trim(),
        image,
        price: Number(price),
        price_half: (hasHalf && priceHalf !== '' && priceHalf !== null) ? Number(priceHalf) : null,
        portion,
        portion_half_label: hasHalf ? (portionHalfLabel || 'Half') : '',
        portion_full_label: hasHalf ? (portionFullLabel || 'Full') : '',
        modifiers: cleanModifiers,
        badge,
        ingredients,
        taste_profile: tasteProfile,
        type: isPureVegResto ? 'veg' : type,
        available
      });
      if (tempUploadedImages.length > 0) {
        tempUploadedImages.forEach(tmp => {
          if (tmp && tmp !== image && tmp !== dish?.image) {
            deleteImageApi(tmp, token).catch(() => {});
          }
        });
      }
      setTempUploadedImages([]);
    } catch (err) {
      setError(err.message || 'Failed to save dish');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      zIndex: 3500,
      background: 'rgba(10, 25, 16, 0.70)',
      backdropFilter: 'blur(6px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '12px',
      boxSizing: 'border-box'
    }} onClick={handleCancelClose}>
      <div 
        role="dialog"
        aria-modal="true"
        aria-label={dish ? `Edit ${itemLabel}` : `Add New ${itemLabel}`}
        onClick={(e) => e.stopPropagation()}
        className="dish-modal-container"
        style={{
          background: '#FFFFFF',
          borderRadius: '18px',
          width: '100%',
          maxWidth: '550px',
          maxHeight: '92vh',
          boxShadow: '0 24px 48px -12px rgba(10, 35, 21, 0.35), 0 0 0 1px rgba(10, 35, 21, 0.16)',
          border: 'none',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          animation: 'modalSlideIn 0.25s cubic-bezier(0.16, 1, 0.3, 1)'
        }}
      >
        <style dangerouslySetInnerHTML={{__html: `
          @keyframes modalSlideIn {
            from { transform: translateY(16px); opacity: 0; }
            to { transform: translateY(0); opacity: 1; }
          }
          .dish-tab-btn {
            flex: 1;
            padding: 7px 8px;
            font-size: 0.72rem;
            font-weight: 700;
            border: 1.5px solid #CBD5E1;
            background: rgba(255, 255, 255, 0.72);
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 5px;
            transition: all 0.18s ease;
            border-radius: 9px;
            color: #475569;
            white-space: nowrap;
            height: 36px;
            min-width: 0;
          }
          .dish-tab-btn:not(.active):hover {
            background: #FFFFFF;
            border-color: #94A3B8;
            color: #0F172A;
          }
          .dish-tab-btn.active {
            background: #FFFFFF;
            color: #0A2315;
            border: 1.5px solid #0A2315;
            box-shadow: 0 2px 6px rgba(10, 35, 21, 0.10);
            font-weight: 800;
          }
          .dish-modal-field {
            width: 100%;
            padding: 8px 11px;
            border-radius: 9px;
            border: 1.5px solid #CBD5E1;
            font-size: 0.82rem;
            outline: none;
            box-sizing: border-box;
            background: #FFFFFF;
            color: #0F172A;
            line-height: 1.35;
            transition: border-color 0.15s ease, box-shadow 0.15s ease;
          }
          .dish-modal-field:focus {
            border-color: #0A2315 !important;
            box-shadow: 0 0 0 3px rgba(10, 35, 21, 0.08) !important;
          }
          .dish-modal-container .dish-modal-focus-btn:focus-visible {
            outline: 2px solid #0A2315;
            outline-offset: 2px;
            box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.24);
          }
          .dish-modal-container .dish-availability-toggle {
            min-height: 18px !important;
            min-width: 34px !important;
          }
          .dish-modal-container .dish-sr-only-input {
            position: absolute;
            width: 1px;
            height: 1px;
            min-height: 0 !important;
            padding: 0 !important;
            margin: -1px;
            overflow: hidden;
            clip: rect(0, 0, 0, 0);
            white-space: nowrap;
            border: 0;
          }
          @media (max-width: 600px) {
            .dish-modal-container {
              max-width: 100% !important;
              border-radius: 16px !important;
              max-height: 94vh !important;
            }
            .dish-modal-body-form {
              padding: 12px 14px !important;
            }
            .dish-modal-body-form input:not([type="checkbox"]):not([type="file"]),
            .dish-modal-body-form select,
            .dish-modal-body-form textarea {
              font-size: 16px !important;
              min-height: 38px !important;
              padding: 8px 11px !important;
            }
            .dish-tab-btn {
              padding: 6px 4px !important;
              font-size: 0.68rem !important;
              height: 34px !important;
              overflow: hidden;
            }
            .dish-tab-btn > span {
              overflow: hidden;
              text-overflow: ellipsis;
            }
          }
          @media (max-width: 480px) {
            .dish-cat-diet-grid {
              grid-template-columns: minmax(0, 1fr) !important;
            }
            .dish-modifier-row {
              flex-wrap: wrap !important;
            }
          }
        `}} />

        {/* Compact Header */}
        <div style={{
          padding: '13px 16px',
          background: 'linear-gradient(135deg, #0A2315 0%, #143A24 100%)',
          color: '#FFFFFF',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          borderBottom: '1px solid rgba(212, 175, 55, 0.25)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <Sparkles size={15} color="#D4AF37" />
            <h3 style={{ fontSize: '0.94rem', fontWeight: 700, margin: 0, letterSpacing: '0.1px', lineHeight: 1.2 }}>
              {dish ? `Edit ${itemLabel} Details` : `Add New ${itemLabel}`}
            </h3>
          </div>
          <button
            onClick={handleCancelClose}
            type="button"
            style={{
              background: 'rgba(255, 255, 255, 0.14)',
              border: '1px solid rgba(255, 255, 255, 0.18)',
              color: '#FFFFFF',
              cursor: 'pointer',
              width: '28px',
              height: '28px',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background-color 0.2s'
            }}
          >
            <X size={14} />
          </button>
        </div>

        {/* Compact Segmented Tabs */}
        <div style={{
          background: '#F1F5F9',
          padding: '8px 10px',
          display: 'flex',
          gap: '6px',
          borderBottom: '1px solid #CBD5E1'
        }}>
          <button
            type="button"
            className={`dish-tab-btn ${activeTab === 'basic' ? 'active' : ''}`}
            onClick={() => { setError(''); setActiveTab('basic'); }}
          >
            <Utensils size={12} color={activeTab === 'basic' ? '#0A2315' : '#64748B'} />
            <span>1. Basic Info</span>
          </button>

          <button
            type="button"
            className={`dish-tab-btn ${activeTab === 'pricing' ? 'active' : ''}`}
            onClick={() => { setError(''); setActiveTab('pricing'); }}
          >
            <Sliders size={12} color={activeTab === 'pricing' ? '#0A2315' : '#64748B'} />
            <span>2. Pricing & Half</span>
            {(hasHalf || modifiers.length > 0) && (
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#D4AF37', flexShrink: 0 }} />
            )}
          </button>

          <button
            type="button"
            className={`dish-tab-btn ${activeTab === 'details' ? 'active' : ''}`}
            onClick={() => { setError(''); setActiveTab('details'); }}
          >
            <Sparkles size={12} color={activeTab === 'details' ? '#0A2315' : '#64748B'} />
            <span>3. More Details</span>
            {(nameHi || descriptionHi || badge || tasteProfile || ingredients || portion) && (
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#10B981', flexShrink: 0 }} />
            )}
          </button>
        </div>

        {/* Form Body with Smooth Scrolling */}
        <form onSubmit={handleSubmit} noValidate className="dish-modal-body-form" style={{ padding: '14px 16px', overflowY: 'auto', flex: 1, margin: 0 }}>
          {error && (
            <div style={{
              background: '#FEE2E2',
              border: '1px solid #FCA5A5',
              color: '#991B1B',
              padding: '7px 10px',
              borderRadius: '7px',
              fontSize: '0.74rem',
              fontWeight: 600,
              marginBottom: '10px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}>
              <AlertCircle size={13} />
              <span>{error}</span>
            </div>
          )}

          {/* TAB 1: BASIC INFO */}
          {activeTab === 'basic' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Category & Diet Row */}
              <div className="dish-cat-diet-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.1fr) minmax(0, 1fr)', gap: '10px', alignItems: 'start' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Category *
                  </label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    required
                    className="dish-modal-field"
                    style={{
                      height: '38px',
                      cursor: 'pointer'
                    }}
                  >
                    <option value="" disabled>
                      {Array.isArray(categories) && categories.length === 0 ? 'No categories yet — create a category first' : 'Select Category'}
                    </option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Dietary Preference *
                  </label>
                  {isPureVegResto ? (
                    <div style={{
                      height: '38px',
                      padding: '0 10px',
                      borderRadius: '9px',
                      background: '#F0FDF4',
                      border: '1.5px solid #86EFAC',
                      color: '#15803D',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '0.74rem',
                      fontWeight: 750,
                      boxSizing: 'border-box'
                    }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#16A34A' }} />
                        <span>Pure Veg</span>
                      </span>
                      <span style={{ fontSize: '0.64rem', color: '#166534', fontWeight: 650 }}>Profile Lock</span>
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '5px' }}>
                      {[
                        { id: 'veg', label: 'Veg', bg: '#F0FDF4', color: '#16A34A', dot: '#16A34A' },
                        { id: 'nonveg', label: 'Non-Veg', bg: '#FDF2F2', color: '#DC2626', dot: '#DC2626' },
                        { id: 'egg', label: 'Egg', bg: '#FFFBEB', color: '#D97706', dot: '#D97706' }
                      ].map(d => {
                        const isSel = type === d.id;
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => setType(d.id)}
                            style={{
                              padding: '0 4px',
                              height: '38px',
                              borderRadius: '9px',
                              fontSize: '0.70rem',
                              fontWeight: 700,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '4px',
                              background: isSel ? d.bg : '#F8FAFC',
                              color: isSel ? d.color : '#64748B',
                              border: isSel ? `1.5px solid ${d.color}` : '1.5px solid #CBD5E1',
                              cursor: 'pointer'
                            }}
                          >
                            <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: d.dot }} />
                            <span>{d.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Dish Name */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>
                    {itemLabel} Name (English) *
                  </label>
                  <button
                    type="button"
                    onClick={() => setActiveTab('details')}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#0A2315',
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '3px',
                      padding: 0
                    }}
                  >
                    <Globe size={11} color="#64748B" />
                    <span>{nameHi ? `Hindi: ${nameHi}` : '+ Add Hindi Name'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Paneer Butter Masala"
                  className="dish-modal-field"
                />
              </div>

              {/* Price & Quick Half Portion Card */}
              <div style={{
                background: '#F8FAFC',
                padding: '10px 12px',
                borderRadius: '10px',
                border: '1.5px solid #CBD5E1',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 750, color: '#334155' }}>
                    Pricing{displayCurrency ? ` (${displayCurrency})` : ''} *
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="checkbox"
                      id="quickHasHalf"
                      checked={hasHalf}
                      onChange={(e) => setHasHalf(e.target.checked)}
                      style={{ cursor: 'pointer', accentColor: '#0A2315', width: '15px', height: '15px' }}
                    />
                    <label htmlFor="quickHasHalf" style={{ fontSize: '0.72rem', fontWeight: 700, color: '#334155', cursor: 'pointer' }}>
                      Half Portion
                    </label>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: hasHalf ? '1fr 1fr' : '1fr', gap: '8px' }}>
                  <div>
                    {hasHalf && (
                      <label style={{ display: 'block', fontSize: '0.66rem', fontWeight: 700, color: '#475569', marginBottom: '3px' }}>
                        Full Price{displayCurrency ? ` (${displayCurrency})` : ''} *
                      </label>
                    )}
                    <input
                      type="number"
                      required
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      placeholder="e.g. 250"
                      className="dish-modal-field"
                      style={{ fontWeight: 750, color: '#0A2315' }}
                    />
                  </div>

                  {hasHalf && (
                    <div>
                      <label style={{ display: 'block', fontSize: '0.66rem', fontWeight: 700, color: '#B45309', marginBottom: '3px' }}>
                        Half Price{displayCurrency ? ` (${displayCurrency})` : ''} *
                      </label>
                      <input
                        type="number"
                        value={priceHalf}
                        onChange={(e) => setPriceHalf(e.target.value)}
                        placeholder="e.g. 140"
                        className="dish-modal-field"
                        style={{ borderColor: '#DFBA67', fontWeight: 750, color: '#B45309' }}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Compact Image Upload & Stock Card */}
              <div style={{
                background: '#F8FAFC',
                padding: '10px 12px',
                borderRadius: '10px',
                border: '1.5px dashed #CBD5E1',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <img
                      src={getDishImageUrl(image)}
                      alt="Preview"
                      style={{
                        width: '48px',
                        height: '48px',
                        borderRadius: '8px',
                        objectFit: 'cover',
                        border: '1.5px solid #CBD5E1',
                        background: '#FFFFFF',
                        flexShrink: 0
                      }}
                      onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/images/default-dish.webp'; }}
                    />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', position: 'relative' }}>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleFileUpload}
                        tabIndex={-1}
                        aria-hidden="true"
                        className="dish-sr-only-input"
                      />
                      <button
                        type="button"
                        className="dish-modal-focus-btn"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        style={{
                          cursor: uploading ? 'wait' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          background: '#0A2315',
                          color: '#FFFFFF',
                          border: '1.5px solid #0A2315',
                          padding: '6px 12px',
                          borderRadius: '7px',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          minWidth: '104px',
                          justifyContent: 'center'
                        }}
                      >
                        <Upload size={11} color="#D4AF37" />
                        <span>{uploading ? 'Uploading...' : (image ? 'Change Photo' : 'Upload Photo')}</span>
                      </button>
                      <button
                        type="button"
                        className="dish-modal-focus-btn"
                        onClick={() => setShowUrlInput(!showUrlInput)}
                        style={{ background: 'none', border: 'none', color: '#475569', fontSize: '0.68rem', fontWeight: 600, cursor: 'pointer', padding: 0, textAlign: 'left', borderRadius: '4px' }}
                      >
                        {showUrlInput ? 'Hide URL input' : 'Or paste image URL'}
                      </button>
                    </div>
                  </div>

                  {/* Compact Availability Toggle */}
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
                    <span style={{ fontSize: '0.70rem', fontWeight: 750, color: available ? '#16A34A' : '#64748B' }}>
                      {available ? '● In Stock' : '○ Out of Stock'}
                    </span>
                    <button
                      type="button"
                      className="dish-modal-focus-btn dish-availability-toggle"
                      aria-label={`Toggle ${itemLabel} availability`}
                      aria-pressed={Boolean(available)}
                      onClick={() => setAvailable(!available)}
                      style={{
                        width: '34px',
                        height: '18px',
                        borderRadius: '9px',
                        background: available ? '#10B981' : '#CBD5E1',
                        position: 'relative',
                        cursor: 'pointer',
                        transition: 'background-color 0.2s',
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: 0,
                        border: 'none'
                      }}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          width: '14px',
                          height: '14px',
                          borderRadius: '50%',
                          background: '#FFFFFF',
                          position: 'absolute',
                          left: available ? '18px' : '2px',
                          transition: 'left 0.2s',
                          boxShadow: '0 1px 2px rgba(0,0,0,0.2)'
                        }}
                      />
                    </button>
                  </div>
                </div>

                {showUrlInput && (
                  <input
                    type="text"
                    value={image}
                    onChange={(e) => setImage(e.target.value)}
                    placeholder="Paste direct image URL (https://...)"
                    className="dish-modal-field"
                    style={{ fontSize: '0.76rem', padding: '7px 10px' }}
                  />
                )}
              </div>
            </div>
          )}

          {/* TAB 2: PORTION PRICING & MODIFIERS */}
          {activeTab === 'pricing' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Half Portion Pricing Card */}
              <div style={{
                background: '#FDFBF7',
                padding: '12px',
                borderRadius: '10px',
                border: '1.5px solid #DFBA67'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <span style={{ fontSize: '0.76rem', fontWeight: 750, color: '#0A2315', display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <Sliders size={12} color="#B45309" />
                    Half / Full Portion Pricing
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <input
                      type="checkbox"
                      id="enableHalfBox"
                      checked={hasHalf}
                      onChange={(e) => setHasHalf(e.target.checked)}
                      style={{ cursor: 'pointer', accentColor: '#0A2315', width: '15px', height: '15px' }}
                    />
                    <label htmlFor="enableHalfBox" style={{ fontSize: '0.72rem', fontWeight: 700, color: '#334155', cursor: 'pointer' }}>
                      Enable Half
                    </label>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: hasHalf ? '1fr 1fr' : '1fr', gap: '8px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.68rem', fontWeight: 700, color: '#475569', marginBottom: '3px' }}>
                      Full Price{displayCurrency ? ` (${displayCurrency})` : ''} *
                    </label>
                    <input
                      type="number"
                      required
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      placeholder="e.g. 250"
                      className="dish-modal-field"
                      style={{ fontWeight: 750, color: '#0A2315' }}
                    />
                  </div>

                  {hasHalf && (
                    <div>
                      <label style={{ display: 'block', fontSize: '0.68rem', fontWeight: 700, color: '#B45309', marginBottom: '3px' }}>
                        Half Price{displayCurrency ? ` (${displayCurrency})` : ''} *
                      </label>
                      <input
                        type="number"
                        required={hasHalf}
                        value={priceHalf}
                        onChange={(e) => setPriceHalf(e.target.value)}
                        placeholder="e.g. 140"
                        className="dish-modal-field"
                        style={{ borderColor: '#DFBA67', fontWeight: 750, color: '#B45309' }}
                      />
                    </div>
                  )}
                </div>

                {hasHalf && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '8px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.66rem', color: '#475569', fontWeight: 650, marginBottom: '3px' }}>
                        Full Label (Optional)
                      </label>
                      <input
                        type="text"
                        value={portionFullLabel}
                        onChange={(e) => setPortionFullLabel(e.target.value)}
                        placeholder="Full"
                        className="dish-modal-field"
                        style={{ padding: '6px 9px', fontSize: '0.76rem' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.66rem', color: '#475569', fontWeight: 650, marginBottom: '3px' }}>
                        Half Label (Optional)
                      </label>
                      <input
                        type="text"
                        value={portionHalfLabel}
                        onChange={(e) => setPortionHalfLabel(e.target.value)}
                        placeholder="Half"
                        className="dish-modal-field"
                        style={{ padding: '6px 9px', fontSize: '0.76rem' }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Add-ons / Modifiers */}
              {modifiersEnabled !== false ? (
                <div style={{
                  background: '#F8FAFC',
                  padding: '12px',
                  borderRadius: '10px',
                  border: '1.5px solid #CBD5E1'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 750, color: '#0A2315' }}>
                      Add-ons / Custom Toppings ({modifiers.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleAddModifier}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '7px',
                        background: '#0A2315',
                        color: '#FFFFFF',
                        fontSize: '0.70rem',
                        fontWeight: 700,
                        border: 'none',
                        cursor: 'pointer'
                      }}
                    >
                      + Add Option
                    </button>
                  </div>

                  {modifiers.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {modifiers.map((mod, idx) => (
                        <div className="dish-modifier-row" key={idx} style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#FFFFFF', padding: '6px 8px', borderRadius: '8px', border: '1.5px solid #E2E8F0' }}>
                          <input
                            type="text"
                            placeholder="e.g. Extra Cheese"
                            value={mod.name}
                            onChange={(e) => handleUpdateModifier(idx, 'name', e.target.value)}
                            className="dish-modal-field"
                            style={{ flex: '2 1 130px', minWidth: 0, padding: '6px 8px', fontSize: '0.78rem' }}
                          />
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: 1, minWidth: '88px' }}>
                            <span style={{ fontSize: '0.74rem', fontWeight: 750, color: '#475569' }}>+{displayCurrency}</span>
                            <input
                              type="number"
                              placeholder="30"
                              value={mod.price}
                              onChange={(e) => handleUpdateModifier(idx, 'price', e.target.value)}
                              className="dish-modal-field"
                              style={{ padding: '6px 8px', fontSize: '0.78rem', fontWeight: 750 }}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveModifier(idx)}
                            style={{ background: '#FEE2E2', color: '#DC2626', border: '1px solid #FECACA', borderRadius: '6px', width: '28px', height: '28px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                            title="Remove add-on"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <span style={{ fontSize: '0.70rem', color: '#64748B', display: 'block' }}>
                      Add optional toppings or extras (e.g. Extra Cheese +₹30) that customers can choose when adding to cart.
                    </span>
                  )}
                </div>
              ) : (
                <div style={{
                  background: '#F8FAFC',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1.5px dashed #CBD5E1',
                  fontSize: '0.72rem',
                  color: '#64748B'
                }}>
                  Add-on modifiers are currently turned off in your plan or menu preferences.
                </div>
              )}
            </div>
          )}

          {/* TAB 3: MORE DETAILS (Hindi, Description, Taste, Badges) */}
          {activeTab === 'details' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {/* Hindi Name */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.72rem', fontWeight: 700, color: '#334155', margin: 0 }}>
                    <Globe size={11} color="#64748B" />
                    Hindi {itemLabel} Name (हिंदी नाम)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const hi = translateFoodNameToHindi(name);
                      if (hi) setNameHi(hi);
                    }}
                    disabled={!name.trim()}
                    style={{ padding: '2px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#F8FAFC', color: '#0369A1', fontSize: '0.68rem', fontWeight: 800, cursor: name.trim() ? 'pointer' : 'not-allowed', opacity: name.trim() ? 1 : 0.5 }}
                    title="Auto-fill Hindi from English name (Free & instant)"
                  >
                    🌐 Auto Hindi
                  </button>
                </div>
                <input
                  type="text"
                  value={nameHi}
                  onChange={(e) => setNameHi(e.target.value)}
                  placeholder="उदा. पनीर बटर मसाला"
                  className="dish-modal-field"
                />
              </div>

              {/* Badges */}
              <div>
                <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.72rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  <Tag size={11} color="#64748B" />
                  Highlight Tag / Badge
                </label>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {[
                    { label: '🔥 Must Try', val: 'Must Try' },
                    { label: '⭐ Bestseller', val: 'Bestseller' },
                    { label: '✨ Special', val: 'Special' }
                  ].map(b => {
                    const isB = badge === b.val;
                    return (
                      <button
                        key={b.val}
                        type="button"
                        onClick={() => setBadge(isB ? '' : b.val)}
                        style={{
                          fontSize: '0.70rem',
                          fontWeight: 700,
                          padding: '5px 11px',
                          height: '32px',
                          borderRadius: '9999px',
                          background: isB ? '#FDF2F2' : '#F8FAFC',
                          color: isB ? '#DC2626' : '#475569',
                          border: `1.5px solid ${isB ? '#FCA5A5' : '#CBD5E1'}`,
                          cursor: 'pointer'
                        }}
                      >
                        {b.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Taste Profile */}
              <div>
                <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.72rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  <Flame size={11} color="#EA580C" />
                  Taste Profile / Spiciness
                </label>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '6px' }}>
                  {[
                    { label: '🌶️ Mild', val: 'Mild' },
                    { label: '🌶️🌶️ Medium', val: 'Medium Spicy' },
                    { label: '🔥 Extra Spicy', val: 'Extra Spicy' },
                    { label: '🍬 Sweet', val: 'Sweet' }
                  ].map(tp => {
                    const isTp = tasteProfile === tp.val;
                    return (
                      <button
                        key={tp.val}
                        type="button"
                        onClick={() => setTasteProfile(isTp ? '' : tp.val)}
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '4px 10px',
                          height: '30px',
                          borderRadius: '9999px',
                          background: isTp ? '#FFF7ED' : '#F8FAFC',
                          color: isTp ? '#EA580C' : '#475569',
                          border: `1.5px solid ${isTp ? '#FDBA74' : '#CBD5E1'}`,
                          cursor: 'pointer'
                        }}
                      >
                        {tp.label}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={tasteProfile}
                  onChange={(e) => setTasteProfile(e.target.value)}
                  placeholder="Or enter custom taste (e.g. Rich Gravy, Crispy)"
                  className="dish-modal-field"
                  style={{ padding: '7px 10px', fontSize: '0.76rem' }}
                />
              </div>

              {/* Description & Hindi Description */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.70rem', fontWeight: 700, color: '#334155', marginBottom: '3px' }}>
                    Description (English)
                  </label>
                  <textarea
                    rows="2"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Short summary..."
                    className="dish-modal-field"
                    style={{ minHeight: '60px', maxHeight: '76px', padding: '7px 9px', fontSize: '0.76rem', resize: 'none' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.70rem', fontWeight: 700, color: '#334155', marginBottom: '3px' }}>
                    Hindi Description (विवरण)
                  </label>
                  <textarea
                    rows="2"
                    value={descriptionHi}
                    onChange={(e) => setDescriptionHi(e.target.value)}
                    placeholder="हिंदी में संक्षिप्त विवरण..."
                    className="dish-modal-field"
                    style={{ minHeight: '60px', maxHeight: '76px', padding: '7px 9px', fontSize: '0.76rem', resize: 'none' }}
                  />
                </div>
              </div>

              {/* Portion Size & Ingredients */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: '8px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.70rem', fontWeight: 700, color: '#334155', marginBottom: '3px' }}>
                    Portion Size
                  </label>
                  <input
                    type="text"
                    value={portion}
                    onChange={(e) => setPortion(e.target.value)}
                    placeholder="Serves 1-2 • 300g"
                    className="dish-modal-field"
                    style={{ padding: '7px 9px', fontSize: '0.76rem' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.70rem', fontWeight: 700, color: '#334155', marginBottom: '3px' }}>
                    Ingredients (Optional)
                  </label>
                  <input
                    type="text"
                    value={ingredients}
                    onChange={(e) => setIngredients(e.target.value)}
                    placeholder="Paneer, Cashews, Cream"
                    className="dish-modal-field"
                    style={{ padding: '7px 9px', fontSize: '0.76rem' }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Compact Wizard Footer: 2 Clean Buttons Per Step */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', borderTop: '1px solid #CBD5E1', paddingTop: '12px', marginTop: '14px' }}>
            {activeTab === 'basic' ? (
              <button
                type="button"
                className="dish-modal-focus-btn"
                disabled={saving || uploading}
                onClick={handleCancelClose}
                style={{
                  padding: '0 14px',
                  height: '38px',
                  borderRadius: '9px',
                  border: '1.5px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#475569',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  cursor: (saving || uploading) ? 'not-allowed' : 'pointer'
                }}
              >
                Cancel
              </button>
            ) : (
              <button
                type="button"
                className="dish-modal-focus-btn"
                onClick={() => {
                  setError('');
                  setActiveTab(activeTab === 'details' ? 'pricing' : 'basic');
                }}
                style={{
                  padding: '0 14px',
                  height: '38px',
                  borderRadius: '9px',
                  border: '1.5px solid #CBD5E1',
                  background: '#F8FAFC',
                  color: '#0F172A',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                ← Back
              </button>
            )}

            {activeTab !== 'details' ? (
              <button
                key="wizard-next-btn"
                type="button"
                className="dish-modal-focus-btn"
                onClick={handleNextStep}
                style={{
                  padding: '0 18px',
                  height: '38px',
                  borderRadius: '9px',
                  background: 'linear-gradient(135deg, #0A2315 0%, #143A24 100%)',
                  color: '#FFFFFF',
                  border: '1.5px solid #0A2315',
                  fontSize: '0.76rem',
                  fontWeight: 750,
                  boxShadow: '0 2px 8px rgba(10, 35, 21, 0.22)',
                  cursor: 'pointer'
                }}
              >
                {activeTab === 'basic' ? 'Next: Pricing →' : 'Next: Details →'}
              </button>
            ) : (
              <button
                key="wizard-save-btn"
                type="submit"
                className="dish-modal-focus-btn"
                disabled={saving || uploading}
                style={{
                  padding: '0 18px',
                  height: '38px',
                  borderRadius: '9px',
                  background: 'linear-gradient(135deg, #0A2315 0%, #143A24 100%)',
                  color: '#FFFFFF',
                  border: '1.5px solid #0A2315',
                  fontSize: '0.76rem',
                  fontWeight: 750,
                  boxShadow: '0 2px 8px rgba(10, 35, 21, 0.22)',
                  cursor: (saving || uploading) ? 'not-allowed' : 'pointer'
                }}
              >
                {saving ? 'Saving...' : (dish ? `✓ Update ${itemLabel}` : `✓ Save ${itemLabel}`)}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
