import React, { useState, useEffect, useMemo } from 'react';
import { X, Plus, Minus, Trash2, Search, Upload, ShoppingBag, ArrowUpDown, Sparkles, AlertCircle, Utensils, Check } from 'lucide-react';
import { uploadImage, deleteImageApi } from '../../api/client';
import { getBusinessTerminology, getComboTerminology } from '../../utils/businessTaxonomy';
import { getCurrencySymbol } from '../../utils/currencyHelper';
import { isFlagEnabled } from '../../utils/customerHelpers';
import { findMatchingDishForComboItem } from '../../utils/comboHelper';
import { resolveImageUrl } from '../../utils/imageHelper';
import { translateFoodNameToHindi } from '../../utils/hindiFoodTranslator';

export default function ComboFormModal({ combo, dishes, token, onSave, onClose, restaurantInfo = {} }) {
  const isEdit = !!combo;
  const terminology = useMemo(() => getBusinessTerminology(restaurantInfo || {}), [restaurantInfo]);
  const comboTerms = useMemo(() => getComboTerminology(restaurantInfo || {}), [restaurantInfo]);
  const curr = useMemo(() => getCurrencySymbol(restaurantInfo?.currency_symbol), [restaurantInfo?.currency_symbol]);
  const [activeTab, setActiveTab] = useState('info'); // 'info' | 'dishes'

  const [name, setName] = useState('');
  const [nameHi, setNameHi] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [image, setImage] = useState('');
  const [badge, setBadge] = useState('');
  const [sortOrder, setSortOrder] = useState(0);
  const [selectedItems, setSelectedItems] = useState([]);
  const [dishSearch, setDishSearch] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [tempUploadedImages, setTempUploadedImages] = useState([]);

  const handleCancelClose = () => {
    if (saving || uploading) return;
    if (tempUploadedImages.length > 0) {
      tempUploadedImages.forEach(img => {
        if (img && img !== combo?.image) {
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
  }, [saving, uploading, tempUploadedImages, combo?.image, token, onClose]);

  useEffect(() => {
    if (isEdit && combo) {
      setName(combo.name || '');
      setNameHi(combo.name_hi || '');
      setDescription(combo.description || '');
      setPrice(combo.price !== undefined && combo.price !== null ? combo.price : '');
      setImage(combo.image || '');
      setBadge(combo.badge || '');
      setSortOrder(combo.sort_order || 0);
      try {
        const items = typeof combo.items === 'string' ? JSON.parse(combo.items) : (combo.items || []);
        setSelectedItems(Array.isArray(items) ? items : []);
      } catch { setSelectedItems([]); }
    } else {
      setName('');
      setNameHi('');
      setDescription('');
      setPrice('');
      setImage('');
      setBadge('');
      setSortOrder(0);
      setSelectedItems([]);
    }
  }, [combo, isEdit]);

  const dishMap = useMemo(() => new Map((dishes || []).map(d => [String(d.id), d])), [dishes]);

  const availableDishes = (dishes || []).filter(d => {
    const matchesSearch = !dishSearch || d.name.toLowerCase().includes(dishSearch.toLowerCase());
    return matchesSearch && isFlagEnabled(d.available, true);
  });

  const handleAddDish = (dish, portion = 'full') => {
    const existing = selectedItems.find(si => si.dish_id === dish.id && si.portion === portion);
    if (existing) {
      setSelectedItems(prev => prev.map(si =>
        (si.dish_id === dish.id && si.portion === portion) ? { ...si, qty: si.qty + 1 } : si
      ));
    } else {
      const itemPrice = portion === 'half' && dish.price_half ? dish.price_half : dish.price;
      setSelectedItems(prev => [...prev, {
        dish_id: dish.id,
        dish_name: dish.name,
        qty: 1,
        portion,
        original_price: itemPrice
      }]);
    }
  };

  const handleRemoveDish = (dishId, portion) => {
    setSelectedItems(prev => prev.filter(si => !(si.dish_id === dishId && si.portion === portion)));
  };

  const handleQtyChange = (dishId, portion, delta) => {
    setSelectedItems(prev => prev.map(si => {
      if (si.dish_id === dishId && si.portion === portion) {
        const newQty = Math.max(1, si.qty + delta);
        return { ...si, qty: newQty };
      }
      return si;
    }));
  };

  const originalTotal = selectedItems.reduce((sum, si) => {
    const liveDish = findMatchingDishForComboItem(si, dishMap);
    const isHalf = String(si?.portion || '').toLowerCase() === 'half';
    const livePrice = liveDish ? ((isHalf && liveDish.price_half) ? Number(liveDish.price_half) : Number(liveDish.price || 0)) : (Number(si?.original_price) || 0);
    return sum + (livePrice * (Number(si?.qty) || 1));
  }, 0);
  const savings = (price !== '' && price !== null) ? originalTotal - Number(price) : 0;

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (e.target) e.target.value = '';
    if (file.size > 5 * 1024 * 1024) {
      setError('Image size must be under 5MB.');
      return;
    }
    setUploading(true);
    setError('');
    try {
      const prevTemp = image;
      const url = await uploadImage(file, token, 'combos');
      const resolvedUrl = resolveImageUrl(url) || url;
      setImage(resolvedUrl);
      setTempUploadedImages(prev => [...prev, resolvedUrl]);
      if (prevTemp && prevTemp !== combo?.image) {
        deleteImageApi(prevTemp, token).catch(() => {});
      }
    } catch (err) {
      setError('Image upload failed: ' + err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    setError('');
    if (!name.trim()) {
      setActiveTab('info');
      setError('Combo / Bundle name is required');
      return;
    }
    const numComboPrice = Number(price);
    if (price === '' || price === null || isNaN(numComboPrice) || !Number.isFinite(numComboPrice) || numComboPrice < 0) {
      setActiveTab('info');
      setError('Enter a valid non-negative combo price');
      return;
    }
    if (selectedItems.length < 2) {
      setActiveTab('dishes');
      setError(`Add at least 2 ${terminology.dishPlural?.toLowerCase() || 'items'} to create a combo`);
      return;
    }

    setSaving(true);
    try {
      const syncedSelectedItems = selectedItems.map(si => {
        const liveDish = findMatchingDishForComboItem(si, dishMap);
        if (!liveDish) return si;
        const isHalf = String(si.portion || '').toLowerCase() === 'half';
        const liveOrigPrice = (isHalf && liveDish.price_half !== null && liveDish.price_half !== undefined && liveDish.price_half !== '')
          ? Number(liveDish.price_half)
          : (liveDish.price !== null && liveDish.price !== undefined && liveDish.price !== '' ? Number(liveDish.price) : (Number(si.original_price) || 0));
        return {
          ...si,
          dish_id: liveDish.id ?? si.dish_id,
          dish_name: liveDish.name || si.dish_name,
          original_price: liveOrigPrice
        };
      });

      const numericSort = Number.isFinite(Number(sortOrder)) ? Math.max(0, Math.trunc(Number(sortOrder))) : 0;
      await onSave({
        name: name.trim(),
        name_hi: nameHi.trim() || translateFoodNameToHindi(name.trim()),
        description: description.trim(),
        price: numComboPrice,
        image,
        items: syncedSelectedItems,
        badge,
        sort_order: numericSort
      });
      if (tempUploadedImages.length > 0) {
        tempUploadedImages.forEach(tmp => {
          if (tmp && tmp !== image && tmp !== combo?.image) {
            deleteImageApi(tmp, token).catch(() => {});
          }
        });
      }
      setTempUploadedImages([]);
    } catch (err) {
      setError(err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const badgeOptions = [
    { value: '', label: 'No Badge' },
    { value: 'Bestseller', label: '🔥 Bestseller' },
    { value: 'New', label: '✨ New Pack' },
    { value: 'Value Deal', label: '💰 Value Deal' },
    { value: 'Family Pack', label: '👪 Family Pack' }
  ];

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(10, 25, 16, 0.70)',
      backdropFilter: 'blur(6px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 3500,
      padding: '12px',
      boxSizing: 'border-box'
    }} onClick={handleCancelClose}>
      <div 
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? 'Edit Combo' : 'Create Combo'}
        onClick={(e) => e.stopPropagation()}
        className="combo-modal-container"
        style={{
          background: '#FFFFFF',
          borderRadius: '20px',
          width: '100%',
          maxWidth: '520px',
          maxHeight: '92vh',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          border: '1px solid #E2E8F0',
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
          .combo-tab-btn {
            flex: 1;
            padding: 7px 8px;
            font-size: 0.72rem;
            font-weight: 650;
            border: none;
            background: transparent;
            cursor: pointer;
            display: flex;
            align-items: center;
            justifyContent: center;
            gap: 5px;
            transition: all 0.2s ease;
            border-radius: 7px;
            color: #64748B;
            white-space: nowrap;
            height: 36px;
            min-width: 0;
            overflow: hidden;
          }
          .combo-tab-btn.active {
            background: #FFFFFF;
            color: #0A2315;
            box-shadow: 0 1px 3px rgba(0,0,0,0.08);
            font-weight: 750;
          }
          @media (max-width: 600px) {
            .combo-modal-container {
              max-width: 100% !important;
              border-radius: 16px !important;
              max-height: 94vh !important;
            }
            .combo-modal-body-form {
              padding: 12px 14px !important;
            }
            .combo-modal-body-form input:not(.combo-dish-search-input),
            .combo-modal-body-form select,
            .combo-modal-body-form textarea {
              font-size: 16px !important;
              padding: 8px 11px !important;
            }
            .combo-modal-body-form input.combo-dish-search-input {
              font-size: 16px !important;
              padding-left: 40px !important;
              padding-right: 12px !important;
              padding-top: 9px !important;
              padding-bottom: 9px !important;
              min-height: 42px !important;
              box-sizing: border-box !important;
            }
          }
        `}} />

        {/* Header */}
        <div style={{
          padding: '12px 16px',
          background: 'linear-gradient(135deg, #0A2315 0%, #143A24 100%)',
          color: '#FFFFFF',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <ShoppingBag size={15} color="#D4AF37" />
            <h3 style={{ fontSize: '0.94rem', fontWeight: 700, margin: 0, letterSpacing: '0.1px', lineHeight: 1.2 }}>
              {isEdit ? 'Edit Value Combo' : 'Create Value Combo'}
            </h3>
          </div>
          <button 
            onClick={handleCancelClose}
            type="button"
            style={{ 
              background: 'rgba(255, 255, 255, 0.12)', 
              border: 'none', 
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

        {/* Segmented Tabs */}
        <div style={{
          background: '#F1F5F9',
          padding: '3px',
          display: 'flex',
          gap: '3px',
          borderBottom: '1px solid #E2E8F0'
        }}>
          <button
            type="button"
            className={`combo-tab-btn ${activeTab === 'info' ? 'active' : ''}`}
            onClick={() => setActiveTab('info')}
          >
            <ShoppingBag size={12} color={activeTab === 'info' ? '#0A2315' : '#64748B'} />
            <span>1. Combo Info & Price</span>
          </button>

          <button
            type="button"
            className={`combo-tab-btn ${activeTab === 'dishes' ? 'active' : ''}`}
            onClick={() => setActiveTab('dishes')}
          >
            <Utensils size={12} color={activeTab === 'dishes' ? '#0A2315' : '#64748B'} />
            <span>2. Included {terminology.dishPlural || 'Items'} ({selectedItems.length})</span>
            {selectedItems.length >= 2 && (
              <Check size={11} color="#16A34A" />
            )}
          </button>
        </div>

        {/* Modal Body */}
        <div className="combo-modal-body-form" style={{ flex: 1, overflowY: 'auto', padding: '14px 16px' }}>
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

          {/* TAB 1: COMBO INFO */}
          {activeTab === 'info' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {/* Name */}
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Combo / Bundle Name *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder={comboTerms.namePlaceholder}
                  style={{
                    width: '100%',
                    padding: '8px 11px',
                    borderRadius: '8px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '0.82rem',
                    outline: 'none',
                    boxSizing: 'border-box',
                    color: '#0F172A',
                    lineHeight: 1.35
                  }}
                  onFocus={(e) => e.target.style.borderColor = '#0A2315'}
                  onBlur={(e) => e.target.style.borderColor = '#CBD5E1'}
                />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '8px', marginBottom: '4px' }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#334155', margin: 0 }}>
                    Hindi Name (हिंदी नाम)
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
                  onChange={e => setNameHi(e.target.value)}
                  placeholder="उदा. फैमिली कॉम्बो पैक"
                  style={{
                    width: '100%',
                    padding: '8px 11px',
                    borderRadius: '8px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '0.82rem',
                    outline: 'none',
                    boxSizing: 'border-box',
                    color: '#0F172A',
                    lineHeight: 1.35
                  }}
                />
              </div>

              {/* Price + Badge Row */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Combo Price ({curr}) *
                  </label>
                  <input
                    type="number"
                    value={price}
                    onChange={e => setPrice(e.target.value)}
                    placeholder="199"
                    style={{
                      width: '100%',
                      padding: '8px 11px',
                      borderRadius: '8px',
                      border: '1.5px solid #CBD5E1',
                      fontSize: '0.84rem',
                      fontWeight: 750,
                      outline: 'none',
                      boxSizing: 'border-box',
                      color: '#16A34A',
                      lineHeight: 1.35
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Highlight Badge
                  </label>
                  <select
                    value={badge}
                    onChange={e => setBadge(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 11px',
                      borderRadius: '8px',
                      border: '1.5px solid #CBD5E1',
                      background: '#FFFFFF',
                      color: '#0F172A',
                      fontSize: '0.78rem',
                      outline: 'none',
                      boxSizing: 'border-box',
                      cursor: 'pointer',
                      lineHeight: 1.35
                    }}
                  >
                    {badgeOptions.map(b => <option key={b.value} value={b.value}>{b.label}</option>)}
                  </select>
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Display Order
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={sortOrder}
                    onChange={e => setSortOrder(e.target.value)}
                    placeholder="0"
                    style={{
                      width: '100%',
                      padding: '8px 11px',
                      borderRadius: '8px',
                      border: '1.5px solid #CBD5E1',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      outline: 'none',
                      boxSizing: 'border-box',
                      color: '#0F172A',
                      lineHeight: 1.35
                    }}
                  />
                </div>
              </div>

              {/* Live Savings Banner */}
              {selectedItems.length > 0 && price !== '' && (
                <div style={{
                  background: savings > 0 ? '#F0FDF4' : '#F8FAFC',
                  borderRadius: '7px',
                  padding: '7px 10px',
                  border: savings > 0 ? '1px solid #BBF7D0' : '1px solid #E2E8F0',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center'
                }}>
                  <span style={{ color: '#64748B', fontSize: '0.72rem', fontWeight: 600 }}>
                    Items Total: <span style={{ textDecoration: 'line-through', color: '#EF4444', fontWeight: 700 }}>{curr}{originalTotal}</span>
                  </span>
                  <span style={{ color: savings > 0 ? '#15803D' : '#D97706', fontWeight: 750, fontSize: '0.76rem' }}>
                    {savings > 0 ? `🎉 Save ${curr}${savings}!` : savings < 0 ? '⚠️ Costs more' : '➡️ Same price'}
                  </span>
                </div>
              )}

              {/* Description */}
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Description (Optional)
                </label>
                <textarea
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder={comboTerms.descPlaceholder}
                  rows={2}
                  style={{
                    width: '100%',
                    minHeight: '68px',
                    maxHeight: '76px',
                    padding: '7px 10px',
                    borderRadius: '8px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '0.80rem',
                    outline: 'none',
                    resize: 'none',
                    boxSizing: 'border-box',
                    color: '#0F172A',
                    lineHeight: 1.35
                  }}
                />
              </div>

              {/* Image Upload */}
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Combo Image (Optional)
                </label>
                <div style={{ 
                  display: 'flex', 
                  gap: '10px', 
                  alignItems: 'center',
                  background: '#F8FAFC',
                  padding: '7px 10px',
                  borderRadius: '8px',
                  border: '1px dashed #CBD5E1'
                }}>
                  {image ? (
                    <img
                      src={resolveImageUrl(image) || image}
                      alt="combo"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = '/images/default-combo.webp?v=3';
                      }}
                      style={{ width: '48px', height: '48px', borderRadius: '7px', objectFit: 'cover', border: '1px solid #E2E8F0' }}
                    />
                  ) : (
                    <img src="/images/default-combo.webp?v=3" alt="default combo" style={{ width: '48px', height: '48px', borderRadius: '7px', objectFit: 'cover', border: '1px solid #E2E8F0' }} />
                  )}
                  
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <label style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      background: '#0A2315',
                      color: '#FFFFFF',
                      fontSize: '0.72rem',
                      fontWeight: 650,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      minWidth: '100px',
                      justifyContent: 'center'
                    }}>
                      <Upload size={11} color="#D4AF37" />
                      <span>{uploading ? 'Uploading...' : 'Upload Photo'}</span>
                      <input type="file" accept="image/*" onChange={handleImageUpload} style={{ display: 'none' }} />
                    </label>

                    {image && (
                      <button
                        type="button"
                        onClick={() => setImage('')}
                        style={{
                          padding: '5px 8px',
                          borderRadius: '6px',
                          background: '#FEE2E2',
                          border: 'none',
                          color: '#991B1B',
                          fontSize: '0.70rem',
                          fontWeight: 650,
                          cursor: 'pointer'
                        }}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Next Tab Hint */}
              <button
                type="button"
                onClick={() => setActiveTab('dishes')}
                style={{
                  padding: '8px 12px',
                  height: '40px',
                  borderRadius: '8px',
                  background: '#F1F5F9',
                  border: '1px solid #CBD5E1',
                  color: '#0A2315',
                  fontSize: '0.74rem',
                  fontWeight: 650,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginTop: '2px'
                }}
              >
                <span>🍱 Next: Select Included {terminology.dishPlural || 'Items'} ({selectedItems.length} added)</span>
                <span>➔</span>
              </button>
            </div>
          )}

          {/* TAB 2: INCLUDED DISHES PICKER */}
          {activeTab === 'dishes' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
              {/* Selected Items List */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>
                  Selected Items in Combo ({selectedItems.length})
                </label>
                {selectedItems.length < 2 && (
                  <span style={{ fontSize: '0.68rem', color: '#DC2626', fontWeight: 700 }}>
                    ⚠️ Need min 2 items
                  </span>
                )}
              </div>

              {selectedItems.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '135px', overflowY: 'auto' }}>
                  {selectedItems.map((si, idx) => {
                    const liveDish = findMatchingDishForComboItem(si, dishMap);
                    const isDishMissing = si?.dish_id !== undefined && si?.dish_id !== null && !liveDish;
                    const isDishSoldOut = Boolean(liveDish && !isFlagEnabled(liveDish.available, true));
                    const isHalf = String(si.portion || '').toLowerCase() === 'half';
                    const livePrice = liveDish ? ((isHalf && liveDish.price_half) ? Number(liveDish.price_half) : Number(liveDish.price || 0)) : Number(si.original_price || 0);
                    return (
                    <div key={`${si.dish_id}-${si.portion}-${idx}`} style={{
                      background: (isDishMissing || isDishSoldOut) ? '#FEF2F2' : '#F8FAFC',
                      borderRadius: '7px',
                      padding: '5px 8px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      border: (isDishMissing || isDishSoldOut) ? '1px solid #FCA5A5' : '1px solid #CBD5E1'
                    }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                          <span style={{ color: '#0F172A', fontSize: '0.76rem', fontWeight: 700, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {liveDish?.name || si.dish_name}
                          </span>
                          {(isDishMissing || isDishSoldOut) && (
                            <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#B91C1C', background: '#FEE2E2', padding: '1px 5px', borderRadius: '4px' }}>
                              {isDishMissing ? 'Deleted' : 'Sold Out'}
                            </span>
                          )}
                        </div>
                        <span style={{ color: '#64748B', fontSize: '0.68rem' }}>
                          {si.portion === 'half' ? 'Half' : 'Full'} • {curr}{livePrice}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                        <button type="button" onClick={() => handleQtyChange(si.dish_id, si.portion, -1)} style={{
                          width: '22px', height: '22px', borderRadius: '4px', border: '1px solid #CBD5E1',
                          background: '#FFFFFF', color: '#475569', cursor: 'pointer',
                          display: 'flex', alignItems: 'center', justifyContent: 'center'
                        }}><Minus size={10} /></button>
                        <span style={{ color: '#0F172A', fontWeight: 750, fontSize: '0.78rem', minWidth: '16px', textAlign: 'center' }}>{si.qty}</span>
                        <button type="button" onClick={() => handleQtyChange(si.dish_id, si.portion, 1)} style={{
                          width: '22px', height: '22px', borderRadius: '4px', border: '1px solid #CBD5E1',
                          background: '#FFFFFF', color: '#475569', cursor: 'pointer',
                          display: 'flex', alignItems: 'center', justifyContent: 'center'
                        }}><Plus size={10} /></button>
                        <button type="button" onClick={() => handleRemoveDish(si.dish_id, si.portion)} style={{
                          width: '22px', height: '22px', borderRadius: '4px', border: '1px solid #FEE2E2',
                          background: '#FFF5F5', color: '#EF4444', cursor: 'pointer',
                          display: 'flex', alignItems: 'center', justifyContent: 'center'
                        }}><Trash2 size={10} /></button>
                      </div>
                    </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ padding: '10px', background: '#F8FAFC', borderRadius: '7px', textAlign: 'center', fontSize: '0.72rem', color: '#64748B', border: '1px dashed #CBD5E1' }}>
                  No {terminology.dishPlural?.toLowerCase() || 'items'} added to combo yet. Tap below to add items.
                </div>
              )}

              {/* Search & Dish Picker */}
              <div style={{ position: 'relative', width: '100%', minWidth: 0, marginTop: '2px', boxSizing: 'border-box' }}>
                <Search size={15} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', zIndex: 2 }} />
                <input
                  type="text"
                  className="combo-dish-search-input"
                  value={dishSearch}
                  onChange={e => setDishSearch(e.target.value)}
                  placeholder={`Search ${terminology.dishPlural?.toLowerCase() || 'items'} to add...`}
                  style={{
                    width: '100%',
                    padding: '9px 12px 9px 40px',
                    borderRadius: '8px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '0.80rem',
                    outline: 'none',
                    boxSizing: 'border-box',
                    color: '#0F172A',
                    background: '#FFFFFF'
                  }}
                  onFocus={(e) => e.target.style.borderColor = '#0A2315'}
                  onBlur={(e) => e.target.style.borderColor = '#CBD5E1'}
                />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '8px', marginBottom: '4px' }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#334155', margin: 0 }}>
                    Hindi Name (हिंदी नाम)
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
                  onChange={e => setNameHi(e.target.value)}
                  placeholder="उदा. फैमिली कॉम्बो पैक"
                  style={{
                    width: '100%',
                    padding: '8px 11px',
                    borderRadius: '8px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '0.82rem',
                    outline: 'none',
                    boxSizing: 'border-box',
                    color: '#0F172A',
                    lineHeight: 1.35
                  }}
                />
              </div>

              <div style={{
                maxHeight: '135px',
                overflowY: 'auto',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                background: '#F8FAFC'
              }}>
                {availableDishes.length === 0 ? (
                  <div style={{ padding: '12px', textAlign: 'center', color: '#64748B', fontSize: '0.72rem' }}>
                    {dishSearch ? 'No matching dishes found' : 'All available dishes added'}
                  </div>
                ) : availableDishes.map(dish => (
                  <div key={dish.id} style={{
                    padding: '6px 9px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    borderBottom: '1px solid #F1F5F9',
                    background: '#FFFFFF'
                  }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ color: '#0F172A', fontSize: '0.75rem', fontWeight: 700, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{dish.name}</span>
                      <span style={{ color: '#64748B', fontSize: '0.67rem' }}>{curr}{dish.price}{dish.price_half ? ` / ${curr}${dish.price_half} Half` : ''}</span>
                    </div>
                    <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                      <button type="button" onClick={() => handleAddDish(dish, 'full')} style={{
                        padding: '3px 7px', borderRadius: '5px', border: '1px solid #BBF7D0',
                        background: '#F0FDF4', color: '#16A34A', cursor: 'pointer',
                        fontSize: '0.68rem', fontWeight: 700
                      }}>+ Full</button>
                      {dish.price_half && (
                        <button type="button" onClick={() => handleAddDish(dish, 'half')} style={{
                          padding: '3px 7px', borderRadius: '5px', border: '1px solid #FDE68A',
                          background: '#FFFBEB', color: '#D97706', cursor: 'pointer',
                          fontSize: '0.68rem', fontWeight: 700
                        }}>+ Half</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div style={{
          padding: '10px 16px',
          borderTop: '1px solid #E2E8F0',
          display: 'flex',
          gap: '8px',
          background: '#FFFFFF'
        }}>
          <button
            type="button"
            disabled={saving || uploading}
            onClick={handleCancelClose}
            style={{
              padding: '8px 14px',
              height: '42px',
              borderRadius: '8px',
              border: '1.5px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#475569',
              fontSize: '0.74rem',
              fontWeight: 650,
              cursor: (saving || uploading) ? 'not-allowed' : 'pointer'
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving || uploading}
            style={{
              flex: 1,
              padding: '8px 16px',
              height: '42px',
              borderRadius: '8px',
              border: '1px solid #D4AF37',
              background: 'linear-gradient(135deg, #0A2315 0%, #143A24 100%)',
              color: '#FFFFFF',
              fontWeight: 700,
              fontSize: '0.76rem',
              boxShadow: '0 2px 6px rgba(10, 35, 21, 0.18)',
              cursor: (saving || uploading) ? 'not-allowed' : 'pointer'
            }}
          >
            {saving ? 'Saving...' : isEdit ? '✓ Update Combo' : '✓ Create Combo'}
          </button>
        </div>
      </div>
    </div>
  );
}
