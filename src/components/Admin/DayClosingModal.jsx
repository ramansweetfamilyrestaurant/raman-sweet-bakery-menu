import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, Printer, Send, CheckCircle2, AlertTriangle, Clock, Calendar, RefreshCw, History, DollarSign, Smartphone, CreditCard, ChevronRight } from 'lucide-react';
import { fetchDayClosingSummary, submitDayClosing, fetchDayClosingHistory } from '../../api/client';
import { buildDayClosingSlipHtml, buildDayClosingWhatsAppMessage } from '../../utils/billingHelper';
import { getCurrencySymbol } from '../../utils/currencyHelper';

export default function DayClosingModal({
  isOpen,
  onClose,
  token,
  restaurantInfo = {},
  settingsForm = {},
  onSilentPrint
}) {
  const [activeTab, setActiveTab] = useState('summary'); // 'summary' | 'history'
  const [selectedDate, setSelectedDate] = useState(() => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    } catch (_) {
      return new Date().toISOString().slice(0, 10);
    }
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);

  // Cashier inputs
  const [actualCashInput, setActualCashInput] = useState('');
  const [closedByInput, setClosedByInput] = useState('Cashier');
  const [shiftName, setShiftName] = useState('Full Day');
  const [notesInput, setNotesInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState('');
  const loadSeqRef = useRef(0);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) {
        if (e.target?.tagName === 'SELECT') return;
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, submitting, onClose]);

  // History state
  const [historyList, setHistoryList] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const rawCurr = restaurantInfo?.currency_symbol !== undefined
    ? restaurantInfo.currency_symbol
    : settingsForm?.currency_symbol;
  const currency = getCurrencySymbol(rawCurr);

  const loadSummary = async (date) => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError('');
    setSaveError('');
    try {
      const res = await fetchDayClosingSummary(token, date);
      if (seq !== loadSeqRef.current) return;
      if (res && res.success) {
        setData(res);
        // Pre-fill if already closed previously, otherwise reset editable drawer defaults cleanly
        if (res.latest_closing) {
          setActualCashInput(String(res.latest_closing.actual_cash_counted ?? res.summary?.cash_sales ?? 0));
          setClosedByInput(res.latest_closing.closed_by || 'Cashier');
          setShiftName(res.latest_closing.shift_name || 'Full Day');
          setNotesInput(res.latest_closing.notes || '');
        } else {
          setActualCashInput(String(res.summary?.cash_sales ?? 0));
          setClosedByInput('Cashier');
          setShiftName('Full Day');
          setNotesInput('');
        }
      } else {
        setError(res?.error || 'Could not load summary');
      }
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err.message || 'Failed to fetch summary');
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  };

  const loadHistory = async () => {
    setHistoryLoading(true);
    try {
      const res = await fetchDayClosingHistory(token);
      if (res && res.success) {
        setHistoryList(res.history || []);
      }
    } catch (_) {
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setSaveSuccess(false);
      setSaveError('');
      loadSummary(selectedDate);
      loadHistory();
    }
  }, [isOpen, selectedDate]);

  const summary = data?.summary || {
    total_orders: 0,
    gross_sales: 0,
    cash_sales: 0,
    upi_sales: 0,
    card_sales: 0,
    other_sales: 0,
    tax_amount: 0,
    top_items: [],
    dine_in_orders: 0,
    dine_in_sales: 0,
    takeaway_orders: 0,
    takeaway_sales: 0,
    delivery_orders: 0,
    delivery_sales: 0,
    room_orders: 0,
    room_sales: 0,
    cinema_orders: 0,
    cinema_sales: 0
  };

  const serviceModel = restaurantInfo?.service_model || settingsForm?.service_model || data?.restaurant?.service_model || '';
  const businessType = restaurantInfo?.business_type || settingsForm?.business_type || data?.restaurant?.business_type || '';
  const isCinema = serviceModel === 'cinema' || businessType === 'cinema_theatre' || Boolean(data?.restaurant?.is_cinema || data?.summary?.is_cinema);
  const isHotel = serviceModel === 'hotel' || businessType === 'hotel_resort' || Boolean(data?.restaurant?.is_hotel || data?.summary?.is_hotel);

  const expectedCash = Number(summary.cash_sales) || 0;
  const parsedActualCash = parseFloat(String(actualCashInput).replace(/,/g, ''));
  const countedCash = String(actualCashInput).trim() === ''
    ? 0
    : (Number.isFinite(parsedActualCash) ? parsedActualCash : 0);
  const discrepancy = Math.round((countedCash - expectedCash) * 100) / 100;

  const isMatched = discrepancy === 0;
  const isOver = discrepancy > 0;
  const isShort = discrepancy < 0;

  const fallbackPrintWindow = (htmlContent) => {
    const printWindow = window.open('', '_blank', 'width=420,height=600');
    if (!printWindow) {
      setSaveError('Please allow popups to print closing slips.');
      return;
    }
    try { printWindow.opener = null; } catch (_) { }
    printWindow.document.open();
    printWindow.document.write(`
      ${htmlContent}
      <script>
        function doPrint() {
          window.focus();
          window.print();
        }
        if (document.readyState === 'complete') {
          setTimeout(doPrint, 250);
        } else {
          window.addEventListener('load', function() {
            setTimeout(doPrint, 250);
          });
        }
      </script>
    `);
    printWindow.document.close();
  };

  const handlePrintSlip = () => {
    setSaveError('');
    const paperWidth = settingsForm?.printer_paper_width || '80mm';
    const htmlContent = buildDayClosingSlipHtml({
      restaurant: {
        ...(restaurantInfo?.name ? restaurantInfo : settingsForm),
        service_model: serviceModel,
        business_type: businessType,
        is_cinema: isCinema,
        is_hotel: isHotel
      },
      closingData: {
        ...summary,
        service_model: serviceModel,
        business_type: businessType,
        is_cinema: isCinema,
        is_hotel: isHotel,
        date: selectedDate
      },
      actualCash: countedCash,
      discrepancy,
      closedBy: closedByInput || 'Cashier',
      shiftName,
      notes: notesInput,
      paperWidth
    });

    if (typeof onSilentPrint === 'function') {
      onSilentPrint(htmlContent, null, 'day_closing').catch(() => {
        fallbackPrintWindow(htmlContent);
      });
    } else {
      fallbackPrintWindow(htmlContent);
    }
  };

  const handleSendWhatsApp = () => {
    const msg = buildDayClosingWhatsAppMessage({
      restaurant: {
        ...(restaurantInfo?.name ? restaurantInfo : settingsForm),
        service_model: serviceModel,
        business_type: businessType,
        is_cinema: isCinema,
        is_hotel: isHotel
      },
      closingData: {
        ...summary,
        service_model: serviceModel,
        business_type: businessType,
        is_cinema: isCinema,
        is_hotel: isHotel,
        date: selectedDate
      },
      actualCash: countedCash,
      discrepancy,
      closedBy: closedByInput || 'Cashier',
      shiftName,
      notes: notesInput
    });

    const rawPhone = restaurantInfo?.whatsapp_number || restaurantInfo?.phone || settingsForm?.whatsapp_number || settingsForm?.phone || '';
    const cleanPhone = String(rawPhone).replace(/[^0-9]/g, '');
    const targetPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;

    const url = targetPhone
      ? `https://wa.me/${targetPhone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;

    setSaveError('');
    const waWin = window.open(url, '_blank', 'noopener,noreferrer');
    if (!waWin) {
      setSaveError('Please allow popups to share report on WhatsApp.');
    }
  };

  const handleSaveClosingRecord = async () => {
    setSubmitting(true);
    setSaveError('');
    try {
      const payload = {
        closing_date: selectedDate,
        shift_name: shiftName,
        closed_by: closedByInput || 'Cashier',
        actual_cash_counted: countedCash,
        notes: notesInput
      };
      const res = await submitDayClosing(token, payload);
      if (res && res.success) {
        setSaveSuccess(true);
        loadHistory();
        setTimeout(() => setSaveSuccess(false), 3500);
      } else {
        setSaveError(res?.error || 'Failed to save closing record');
      }
    } catch (err) {
      setSaveError(err.message || 'Error submitting day closing');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Day Closing and Cash Reconciliation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(15, 23, 42, 0.75)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 99999,
        padding: '16px',
        overflowY: 'auto'
      }}
    >
      <div style={{
        background: '#FFFFFF',
        borderRadius: '20px',
        width: '100%',
        maxWidth: '560px',
        maxHeight: '90dvh',
        margin: 'auto',
        overflowY: 'auto',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
        display: 'flex',
        flexDirection: 'column',
        boxSizing: 'border-box'
      }}>
        {/* MODAL HEADER */}
        <div style={{
          padding: '18px 20px',
          borderBottom: '1px solid #E2E8F0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          background: '#F8FAFC',
          borderTopLeftRadius: '20px',
          borderTopRightRadius: '20px'
        }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '1.25rem', flexShrink: 0 }}>{isCinema ? '🎬' : isHotel ? '🏨' : '🌙'}</span>
              <strong style={{ fontSize: '1.05rem', color: '#0F172A', fontWeight: 900, overflowWrap: 'anywhere' }}>
                {isCinema
                  ? 'Cinema Concessions & Seat Shift Closing'
                  : isHotel
                    ? 'Hotel Day-End Closing & Night Audit'
                    : 'Day-End Closing & Cash Tally'}
              </strong>
            </div>
            <p style={{ margin: '3px 0 0 0', fontSize: '0.74rem', color: '#64748B' }}>
              {isCinema
                ? 'Audit screen seat deliveries, interval canteen counter, and cashier cash drawer'
                : isHotel
                  ? 'Audit in-room dining, hotel restaurant billing, front desk cash, and daily guest revenue'
                  : 'Audit daily cash in drawer, UPI collections, and sales summary'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close day closing modal"
            disabled={submitting}
            onClick={() => {
              if (!submitting) onClose();
            }}
            style={{
              background: '#FFFFFF',
              border: '1px solid #CBD5E1',
              width: '36px',
              height: '36px',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: submitting ? 'not-allowed' : 'pointer',
              opacity: submitting ? 0.6 : 1,
              color: '#64748B',
              flexShrink: 0
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* TABS (SUMMARY vs HISTORY) */}
        <div style={{
          display: 'flex',
          borderBottom: '1px solid #E2E8F0',
          padding: '0 16px',
          background: '#FFFFFF',
          gap: '16px',
          overflowX: 'auto',
          scrollbarWidth: 'none'
        }}>
          <button
            type="button"
            onClick={() => {
              setSaveError('');
              setActiveTab('summary');
            }}
            style={{
              padding: '12px 4px',
              fontSize: '0.84rem',
              fontWeight: activeTab === 'summary' ? 800 : 600,
              color: activeTab === 'summary' ? '#064E3B' : '#64748B',
              border: 'none',
              borderBottom: activeTab === 'summary' ? '2.5px solid #064E3B' : '2.5px solid transparent',
              background: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
              flexShrink: 0
            }}
          >
            <span>Daily Audit & Reconciliation</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSaveError('');
              setActiveTab('history');
            }}
            style={{
              padding: '12px 4px',
              fontSize: '0.84rem',
              fontWeight: activeTab === 'history' ? 800 : 600,
              color: activeTab === 'history' ? '#064E3B' : '#64748B',
              border: 'none',
              borderBottom: activeTab === 'history' ? '2.5px solid #064E3B' : '2.5px solid transparent',
              background: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
              flexShrink: 0
            }}
          >
            <History size={15} style={{ flexShrink: 0 }} />
            <span>Past Closings History ({historyList.length})</span>
          </button>
        </div>

        {/* MODAL BODY */}
        <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {activeTab === 'summary' ? (
            <>
              {/* DATE PICKER & REFRESH */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
                background: '#F1F5F9',
                padding: '8px 12px',
                borderRadius: '12px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', minWidth: 0 }}>
                  <Calendar size={16} color="#475569" style={{ flexShrink: 0 }} />
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155', whiteSpace: 'nowrap' }}>Closing Date:</span>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    style={{
                      border: '1px solid #CBD5E1',
                      borderRadius: '8px',
                      padding: '6px 10px',
                      minHeight: '36px',
                      maxWidth: '100%',
                      boxSizing: 'border-box',
                      fontSize: '1rem',
                      fontWeight: 700,
                      color: '#0F172A',
                      outline: 'none',
                      background: '#FFFFFF'
                    }}
                  />
                </div>
                <button
                  onClick={() => loadSummary(selectedDate)}
                  disabled={loading}
                  style={{
                    background: '#FFFFFF',
                    border: '1px solid #CBD5E1',
                    borderRadius: '8px',
                    padding: '5px 10px',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    color: '#0F172A',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <RefreshCw size={13} className={loading ? 'spin' : ''} />
                  <span>Refresh</span>
                </button>
              </div>

              {loading ? (
                <div style={{ padding: '40px', textAlign: 'center', color: '#64748B', fontSize: '0.86rem' }}>
                  Calculating daily sales and payment channels...
                </div>
              ) : error ? (
                <div style={{ padding: '16px', background: '#FEF2F2', color: '#991B1B', borderRadius: '12px', fontSize: '0.82rem' }}>
                  ⚠️ {error}
                </div>
              ) : (
                <>
                  {/* OPEN UNPAID ORDERS NOTICE */}
                  {Number(summary.unsettled_orders) > 0 && (
                    <div style={{
                      background: '#FFFBEB',
                      border: '1px solid #FDE68A',
                      borderRadius: '10px',
                      padding: '8px 12px',
                      fontSize: '0.74rem',
                      color: '#B45309',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px'
                    }}>
                      <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                      <span>
                        {summary.unsettled_orders} open/unpaid {isHotel ? 'room / dining ' : isCinema ? 'seat / concession ' : 'table '}order{summary.unsettled_orders === 1 ? '' : 's'} ({currency}{(Number(summary.unsettled_sales) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}) excluded from cash drawer until settled.
                      </span>
                    </div>
                  )}

                  {/* KPI HIGHLIGHTS */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                    <div style={{
                      background: 'linear-gradient(135deg, #064E3B 0%, #047857 100%)',
                      borderRadius: '14px',
                      padding: '14px',
                      color: '#FFFFFF',
                      minWidth: 0
                    }}>
                      <div style={{ fontSize: '0.72rem', opacity: 0.85, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Total Gross Sales
                      </div>
                      <div style={{ fontSize: 'clamp(1.1rem, 4.2vw, 1.4rem)', fontWeight: 900, marginTop: '2px', overflowWrap: 'anywhere' }}>
                        {currency}{summary.gross_sales.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                      <div style={{ fontSize: '0.72rem', opacity: 0.9, marginTop: '4px' }}>
                        ✓ {summary.total_orders} Orders Served Today
                      </div>
                    </div>

                    <div style={{
                      background: '#F8FAFC',
                      border: '1.5px solid #E2E8F0',
                      borderRadius: '14px',
                      padding: '14px',
                      minWidth: 0,
                      overflowWrap: 'anywhere'
                    }}>
                      <div style={{ fontSize: '0.72rem', color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Tax Collected (GST)
                      </div>
                      <div style={{ fontSize: '1.4rem', fontWeight: 900, color: '#0F172A', marginTop: '2px' }}>
                        {currency}{summary.tax_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: '#059669', marginTop: '4px', fontWeight: 700 }}>
                        {(data?.restaurant?.gst_enabled ?? restaurantInfo?.gst_enabled) && restaurantInfo?.gst_invoice_enabled !== false && settingsForm?.gst_invoice_enabled !== false
                          ? '5% Food GST Included'
                          : 'GST Disabled (0%)'}
                      </div>
                    </div>
                  </div>

                  {/* SALES BY SERVICE CHANNEL (Dynamic for Cinema, Hotel, and Dine-In) */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '14px',
                    padding: '14px'
                  }}>
                    <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#334155', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      {isCinema ? '🎬 Cinema Sales Channels' : isHotel ? '🏨 Hotel Revenue Centers' : 'Sales by Service Channel'}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
                      {isCinema ? (
                        <>
                          <div style={{ background: '#F8FAFC', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', minWidth: 0, overflowWrap: 'anywhere' }}>
                            <div style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>
                              🎬 Seat Orders ({summary.cinema_orders || 0})
                            </div>
                            <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F172A', marginTop: '2px' }}>
                              {currency}{(summary.cinema_sales || 0).toFixed(2)}
                            </div>
                          </div>

                          <div style={{ background: '#F8FAFC', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', minWidth: 0, overflowWrap: 'anywhere' }}>
                            <div style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>
                              🍿 Concession ({summary.takeaway_orders || 0})
                            </div>
                            <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#059669', marginTop: '2px' }}>
                              {currency}{(summary.takeaway_sales || 0).toFixed(2)}
                            </div>
                          </div>

                          {((summary.dine_in_orders || 0) > 0 || (summary.dine_in_sales || 0) > 0) && (
                            <div style={{ background: '#F8FAFC', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', minWidth: 0, overflowWrap: 'anywhere' }}>
                              <div style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>
                                🍽️ Lounge ({summary.dine_in_orders || 0})
                              </div>
                              <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#2563EB', marginTop: '2px' }}>
                                {currency}{(summary.dine_in_sales || 0).toFixed(2)}
                              </div>
                            </div>
                          )}
                        </>
                      ) : isHotel ? (
                        <>
                          <div style={{ background: '#F8FAFC', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', minWidth: 0, overflowWrap: 'anywhere' }}>
                            <div style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>
                              🏨 Room Service ({summary.room_orders || 0})
                            </div>
                            <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#7C3AED', marginTop: '2px' }}>
                              {currency}{(summary.room_sales || 0).toFixed(2)}
                            </div>
                          </div>

                          <div style={{ background: '#F8FAFC', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', minWidth: 0, overflowWrap: 'anywhere' }}>
                            <div style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>
                              🍽️ Restaurant ({summary.dine_in_orders || 0})
                            </div>
                            <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F172A', marginTop: '2px' }}>
                              {currency}{(summary.dine_in_sales || 0).toFixed(2)}
                            </div>
                          </div>

                          <div style={{ background: '#F8FAFC', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', minWidth: 0, overflowWrap: 'anywhere' }}>
                            <div style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>
                              📦 Front Desk ({summary.takeaway_orders || 0})
                            </div>
                            <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#059669', marginTop: '2px' }}>
                              {currency}{(summary.takeaway_sales || 0).toFixed(2)}
                            </div>
                          </div>

                          {((summary.delivery_orders || 0) > 0 || (summary.delivery_sales || 0) > 0) && (
                            <div style={{ background: '#F8FAFC', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', minWidth: 0, overflowWrap: 'anywhere' }}>
                              <div style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>
                                🛵 Delivery ({summary.delivery_orders || 0})
                              </div>
                              <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#2563EB', marginTop: '2px' }}>
                                {currency}{(summary.delivery_sales || 0).toFixed(2)}
                              </div>
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          <div style={{ background: '#F8FAFC', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', minWidth: 0, overflowWrap: 'anywhere' }}>
                            <div style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>
                              🍽️ Dine-In ({summary.dine_in_orders || 0})
                            </div>
                            <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F172A', marginTop: '2px' }}>
                              {currency}{(summary.dine_in_sales || 0).toFixed(2)}
                            </div>
                          </div>

                          <div style={{ background: '#F8FAFC', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', minWidth: 0, overflowWrap: 'anywhere' }}>
                            <div style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>
                              📦 Takeaway ({summary.takeaway_orders || 0})
                            </div>
                            <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#059669', marginTop: '2px' }}>
                              {currency}{(summary.takeaway_sales || 0).toFixed(2)}
                            </div>
                          </div>

                          {((summary.delivery_orders || 0) > 0 || (summary.delivery_sales || 0) > 0) && (
                            <div style={{ background: '#F8FAFC', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', minWidth: 0, overflowWrap: 'anywhere' }}>
                              <div style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>
                                🛵 Delivery ({summary.delivery_orders || 0})
                              </div>
                              <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#2563EB', marginTop: '2px' }}>
                                {currency}{(summary.delivery_sales || 0).toFixed(2)}
                              </div>
                            </div>
                          )}

                          {((summary.room_orders || 0) > 0 || (summary.room_sales || 0) > 0) && (
                            <div style={{ background: '#F8FAFC', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', minWidth: 0, overflowWrap: 'anywhere' }}>
                              <div style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>
                                🏨 Room Srv ({summary.room_orders || 0})
                              </div>
                              <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#7C3AED', marginTop: '2px' }}>
                                {currency}{(summary.room_sales || 0).toFixed(2)}
                              </div>
                            </div>
                          )}

                          {((summary.cinema_orders || 0) > 0 || (summary.cinema_sales || 0) > 0) && (
                            <div style={{ background: '#F8FAFC', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', minWidth: 0, overflowWrap: 'anywhere' }}>
                              <div style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>
                                🎬 Seat Audi ({summary.cinema_orders || 0})
                              </div>
                              <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#D97706', marginTop: '2px' }}>
                                {currency}{(summary.cinema_sales || 0).toFixed(2)}
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* CINEMA GRANULAR BREAKDOWN (Screen, Slot & Runner) */}
                  {isCinema && summary.cinema_breakdown && (
                    <div style={{
                      background: '#FFFBEB',
                      border: '1px solid #FDE68A',
                      borderRadius: '14px',
                      padding: '14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px'
                    }}>
                      <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#92400E', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        🎬 Cinema Breakdown (Screens, Interval & Runners)
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px' }}>
                        <div style={{ background: '#FFFFFF', padding: '8px 10px', borderRadius: '10px', border: '1px solid #FDE68A' }}>
                          <div style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 700 }}>⚡ Deliver Now ({summary.cinema_breakdown.by_slot?.now?.orders || 0})</div>
                          <div style={{ fontSize: '0.95rem', fontWeight: 900, color: '#0F172A' }}>{currency}{Number(summary.cinema_breakdown.by_slot?.now?.sales || 0).toFixed(2)}</div>
                        </div>
                        <div style={{ background: '#FFFFFF', padding: '8px 10px', borderRadius: '10px', border: '1px solid #FDE68A' }}>
                          <div style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 700 }}>⏸️ Interval Batch ({summary.cinema_breakdown.by_slot?.interval?.orders || 0})</div>
                          <div style={{ fontSize: '0.95rem', fontWeight: 900, color: '#B45309' }}>{currency}{Number(summary.cinema_breakdown.by_slot?.interval?.sales || 0).toFixed(2)}</div>
                        </div>
                      </div>
                      {Array.isArray(summary.cinema_breakdown.by_screen) && summary.cinema_breakdown.by_screen.length > 0 && (
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {summary.cinema_breakdown.by_screen.map((sc) => (
                            <span key={sc.screen_number} style={{ fontSize: '0.72rem', fontWeight: 800, padding: '4px 9px', borderRadius: '8px', background: '#FFFFFF', border: '1px solid #FDE68A', color: '#0F172A' }}>
                              Screen {sc.screen_number}: {sc.orders} orders ({currency}{Number(sc.sales || 0).toFixed(0)})
                            </span>
                          ))}
                        </div>
                      )}
                      {Array.isArray(summary.cinema_breakdown.by_runner) && summary.cinema_breakdown.by_runner.length > 0 && (
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {summary.cinema_breakdown.by_runner.map((rn) => (
                            <span key={rn.runner_name} style={{ fontSize: '0.72rem', fontWeight: 700, padding: '4px 9px', borderRadius: '8px', background: '#FEF3C7', color: '#92400E' }}>
                              🏃 {rn.runner_name}: {rn.orders} deliveries ({currency}{Number(rn.sales || 0).toFixed(0)})
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* PAYMENT CHANNEL BREAKDOWN */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '14px',
                    padding: '14px'
                  }}>
                    <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#334155', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Payment Channel Breakdown
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', padding: '8px 10px', background: '#F8FAFC', borderRadius: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '1.1rem' }}>💵</span>
                          <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0F172A' }}>Cash Collected</span>
                        </div>
                        <span style={{ fontSize: '0.92rem', fontWeight: 900, color: '#065F46' }}>
                          {currency}{summary.cash_sales.toFixed(2)}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', padding: '8px 10px', background: '#F8FAFC', borderRadius: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '1.1rem' }}>📲</span>
                          <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0F172A' }}>UPI / Payment QR</span>
                        </div>
                        <span style={{ fontSize: '0.92rem', fontWeight: 900, color: '#1E40AF' }}>
                          {currency}{summary.upi_sales.toFixed(2)}
                        </span>
                      </div>

                      {summary.card_sales > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', padding: '8px 10px', background: '#F8FAFC', borderRadius: '10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{ fontSize: '1.1rem' }}>💳</span>
                            <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0F172A' }}>Card / POS Swipe</span>
                          </div>
                          <span style={{ fontSize: '0.92rem', fontWeight: 900, color: '#6B21A8' }}>
                            {currency}{summary.card_sales.toFixed(2)}
                          </span>
                        </div>
                      )}

                      {Number(summary.online_pg_sales || 0) > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', padding: '8px 10px', background: '#F8FAFC', borderRadius: '10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{ fontSize: '1.1rem' }}>🌐</span>
                            <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0F172A' }}>Online Gateway (Cashfree PG)</span>
                          </div>
                          <span style={{ fontSize: '0.92rem', fontWeight: 900, color: '#0F766E' }}>
                            {currency}{Number(summary.online_pg_sales || 0).toFixed(2)}
                          </span>
                        </div>
                      )}

                      {(() => {
                        const nonPgOtherSales = Math.max(0, Number(summary.other_sales || 0) - Number(summary.online_pg_sales || 0));
                        if (nonPgOtherSales <= 0.005) return null;
                        return (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', padding: '8px 10px', background: '#F8FAFC', borderRadius: '10px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ fontSize: '1.1rem' }}>⚡</span>
                              <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0F172A' }}>Other Payment Channels</span>
                            </div>
                            <span style={{ fontSize: '0.92rem', fontWeight: 900, color: '#374151' }}>
                              {currency}{nonPgOtherSales.toFixed(2)}
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* PHYSICAL CASH RECONCILIATION */}
                  <div style={{
                    background: isMatched ? '#F0FDF4' : (isOver ? '#EFF6FF' : '#FEF2F2'),
                    border: `1.5px solid ${isMatched ? '#86EFAC' : (isOver ? '#93C5FD' : '#FCA5A5')}`,
                    borderRadius: '16px',
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {isMatched ? (
                          <CheckCircle2 size={18} color="#15803D" />
                        ) : (
                          <AlertTriangle size={18} color={isOver ? '#2563EB' : '#B91C1C'} />
                        )}
                        <strong style={{ fontSize: '0.86rem', color: isMatched ? '#15803D' : (isOver ? '#1E40AF' : '#991B1B') }}>
                          Physical Cash Drawer Tally
                        </strong>
                      </div>
                      <span style={{
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        padding: '3px 8px',
                        borderRadius: '6px',
                        background: '#FFFFFF',
                        color: isMatched ? '#15803D' : (isOver ? '#1D4ED8' : '#B91C1C')
                      }}>
                        {isMatched ? 'TALLIED (0.00)' : (isOver ? `+${currency}${discrepancy.toFixed(2)} OVER` : `${currency}${discrepancy.toFixed(2)} SHORT`)}
                      </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px', alignItems: 'end' }}>
                      <div>
                        <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px' }}>
                          Physical Cash Counted in Drawer ({currency})
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          placeholder="e.g. 9200"
                          value={actualCashInput}
                          onChange={(e) => setActualCashInput(e.target.value)}
                          style={{
                            width: '100%',
                            height: '42px',
                            padding: '0 12px',
                            borderRadius: '10px',
                            border: '1.5px solid #CBD5E1',
                            fontSize: '1rem',
                            fontWeight: 800,
                            color: '#0F172A',
                            boxSizing: 'border-box',
                            outline: 'none',
                            background: '#FFFFFF'
                          }}
                        />
                      </div>

                      <div style={{
                        background: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '10px',
                        padding: '8px 12px',
                        height: '42px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        boxSizing: 'border-box'
                      }}>
                        <div style={{ fontSize: '0.64rem', color: '#64748B', textTransform: 'uppercase' }}>Expected Cash</div>
                        <div style={{ fontSize: '0.94rem', fontWeight: 900, color: '#0F172A' }}>
                          {currency}{expectedCash.toFixed(2)}
                        </div>
                      </div>
                    </div>

                    {/* Discrepancy explanation note */}
                    {!isMatched && (
                      <div>
                        <label style={{ fontSize: '0.70rem', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '4px' }}>
                          Note / Reason for discrepancy (Optional)
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. ₹50 paid to milk delivery boy, or petty cash expense"
                          value={notesInput}
                          onChange={(e) => setNotesInput(e.target.value)}
                          style={{
                            width: '100%',
                            height: '36px',
                            padding: '0 10px',
                            borderRadius: '8px',
                            border: '1px solid #CBD5E1',
                            fontSize: '0.78rem',
                            color: '#0F172A',
                            boxSizing: 'border-box',
                            background: '#FFFFFF'
                          }}
                        />
                      </div>
                    )}
                  </div>

                  {/* CLOSING AUDIT ATTRIBUTION */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px' }}>
                    <div>
                      <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px' }}>
                        Closed By (Cashier Name)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Cashier Amit"
                        value={closedByInput}
                        onChange={(e) => setClosedByInput(e.target.value)}
                        style={{
                          width: '100%',
                          height: '38px',
                          padding: '0 10px',
                          borderRadius: '8px',
                          border: '1px solid #CBD5E1',
                          fontSize: '0.80rem',
                          color: '#0F172A',
                          boxSizing: 'border-box'
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px' }}>
                        Shift Name
                      </label>
                      <select
                        value={shiftName}
                        onChange={(e) => setShiftName(e.target.value)}
                        style={{
                          width: '100%',
                          height: '38px',
                          padding: '0 10px',
                          borderRadius: '8px',
                          border: '1px solid #CBD5E1',
                          fontSize: '0.80rem',
                          color: '#0F172A',
                          boxSizing: 'border-box',
                          background: '#FFFFFF'
                        }}
                      >
                        <option value="Full Day">Full Day</option>
                        <option value="Morning Shift">Morning Shift</option>
                        <option value="Evening Shift">Evening Shift</option>
                      </select>
                    </div>
                  </div>

                  {/* ERROR NOTIFICATION */}
                  {saveError && (
                    <div role="alert" style={{
                      padding: '10px 14px',
                      background: '#FEF2F2',
                      border: '1px solid #FECACA',
                      borderRadius: '10px',
                      fontSize: '0.80rem',
                      color: '#B91C1C',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px'
                    }}>
                      <AlertTriangle size={16} />
                      <span>{saveError}</span>
                    </div>
                  )}

                  {/* SUCCESS NOTIFICATION */}
                  {saveSuccess && (
                    <div style={{
                      padding: '10px 14px',
                      background: '#D1FAE5',
                      border: '1px solid #6EE7B7',
                      borderRadius: '10px',
                      fontSize: '0.80rem',
                      color: '#065F46',
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px'
                    }}>
                      <CheckCircle2 size={16} />
                      <span>✓ Day Closing record saved to database successfully!</span>
                    </div>
                  )}

                  {/* ACTION BUTTONS */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginTop: '6px' }}>
                    <button
                      type="button"
                      onClick={handlePrintSlip}
                      style={{
                        padding: '12px',
                        borderRadius: '12px',
                        border: '1px solid #064E3B',
                        background: '#F0FDF4',
                        color: '#064E3B',
                        fontSize: '0.84rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px'
                      }}
                    >
                      <Printer size={16} />
                      <span>Print Thermal Slip</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSendWhatsApp}
                      style={{
                        padding: '12px',
                        borderRadius: '12px',
                        border: 'none',
                        background: '#25D366',
                        color: '#FFFFFF',
                        fontSize: '0.84rem',
                        fontWeight: 900,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        boxShadow: '0 2px 8px rgba(37, 211, 102, 0.3)'
                      }}
                    >
                      <Send size={15} />
                      <span>WhatsApp to Owner</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleSaveClosingRecord}
                    disabled={submitting}
                    style={{
                      padding: '12px',
                      borderRadius: '12px',
                      border: 'none',
                      background: '#064E3B',
                      color: '#FFFFFF',
                      fontSize: '0.86rem',
                      fontWeight: 900,
                      cursor: submitting ? 'not-allowed' : 'pointer',
                      opacity: submitting ? 0.7 : 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      boxShadow: '0 4px 12px rgba(6, 78, 59, 0.25)'
                    }}
                  >
                    <span>{submitting ? 'Saving Snapshot...' : '💾 Save Official Closing Record'}</span>
                  </button>
                </>
              )}
            </>
          ) : (
            /* HISTORY TAB */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ fontSize: '0.78rem', color: '#64748B' }}>
                Review past daily closings and physical cash drawer audits:
              </div>

              {historyLoading ? (
                <div style={{ padding: '30px', textAlign: 'center', color: '#64748B' }}>
                  Loading closing history...
                </div>
              ) : historyList.length === 0 ? (
                <div style={{
                  padding: '30px',
                  textAlign: 'center',
                  background: '#F8FAFC',
                  borderRadius: '12px',
                  color: '#64748B',
                  fontSize: '0.82rem'
                }}>
                  No past day closings recorded yet. Submit your first closing report today!
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '420px', overflowY: 'auto' }}>
                  {historyList.map((rec) => {
                    const isDiff = Number(rec.cash_discrepancy) !== 0;
                    return (
                      <div
                        key={rec.id}
                        style={{
                          background: '#FFFFFF',
                          border: '1px solid #E2E8F0',
                          borderRadius: '12px',
                          padding: '12px 14px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '8px'
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <strong style={{ fontSize: '0.86rem', color: '#0F172A' }}>
                              {rec.closing_date}
                            </strong>
                            <span style={{ fontSize: '0.68rem', padding: '1px 6px', background: '#F1F5F9', borderRadius: '4px', color: '#475569' }}>
                              {rec.shift_name || 'Full Day'}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '3px' }}>
                            By {rec.closed_by || 'Cashier'} • {rec.total_orders || 0} Orders
                          </div>
                        </div>

                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: '0.94rem', fontWeight: 900, color: '#064E3B' }}>
                            {currency}{Number(rec.gross_sales || 0).toFixed(2)}
                          </div>
                          <div style={{
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            color: isDiff ? '#B91C1C' : '#059669',
                            marginTop: '2px'
                          }}>
                            {isDiff ? `Diff: ${currency}${Number(rec.cash_discrepancy).toFixed(2)}` : '✓ Cash Matched'}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
