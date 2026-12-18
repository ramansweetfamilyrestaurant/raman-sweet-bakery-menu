import React, { useState, useEffect } from 'react';
import { sanitizeHttpUrl, openSafeExternalUrl } from '../../../utils/customerHelpers';

export default function ReviewView({
  settingsForm = {},
  setSettingsForm,
  handleSaveSettings,
  token,
  capabilities = {},
  onUpgrade,
  onBackToSetup,
  refreshTrigger = 0,
  onFeedbackUpdated
}) {
  const [privateFeedback, setPrivateFeedback] = useState([]);
  const [loadingFeedback, setLoadingFeedback] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'new' | 'resolved'
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [googleUrlInput, setGoogleUrlInput] = useState(settingsForm?.google_review_url || '');
  const [savingUrl, setSavingUrl] = useState(false);
  const [urlError, setUrlError] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const reviewsLocked = capabilities?.google_reviews_enabled === false;

  useEffect(() => {
    setGoogleUrlInput(settingsForm?.google_review_url || '');
  }, [settingsForm?.google_review_url]);

  const safeGoogleUrl = sanitizeHttpUrl(settingsForm?.google_review_url);
  const isGoogleConnected = Boolean(safeGoogleUrl);

  const fetchPrivateFeedback = async () => {
    if (!token) return;
    setLoadingFeedback(true);
    setFeedbackError('');
    try {
      const res = await fetch('/api/admin/private-feedback', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedbackError(data?.message || 'Could not load private feedback.');
        return;
      }
      if (Array.isArray(data.items)) {
        setPrivateFeedback(data.items);
      }
    } catch {
      setFeedbackError('Network error while loading private feedback.');
    } finally {
      setLoadingFeedback(false);
    }
  };

  useEffect(() => {
    fetchPrivateFeedback();
  }, [token, refreshTrigger]);

  const handleToggleStatus = async (item) => {
    if (!token || !item?.id) return;
    const nextStatus = item.status === 'resolved' ? 'new' : 'resolved';
    setFeedbackError('');
    try {
      const res = await fetch(`/api/admin/private-feedback/${item.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: nextStatus })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedbackError(data?.message || 'Could not update feedback status.');
        return;
      }
      setPrivateFeedback((prev) =>
        prev.map((f) => (f.id === item.id ? { ...f, status: nextStatus } : f))
      );
      if (onFeedbackUpdated) onFeedbackUpdated();
    } catch {
      setFeedbackError('Network error while updating feedback status.');
    }
  };

  const normalizeGoogleReviewInput = (rawVal) => {
    const trimmed = String(rawVal || '').trim();
    if (!trimmed) return { url: '', error: '' };

    // Auto-convert raw Google Place ID (e.g. ChIJ...) into direct write-review link
    if (/^ChIJ[A-Za-z0-9_-]{10,120}$/.test(trimmed)) {
      return {
        url: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(trimmed)}`,
        error: ''
      };
    }

    const safeUrl = sanitizeHttpUrl(trimmed);
    if (!safeUrl) {
      return {
        url: '',
        error: 'Please enter a valid Google Review link (https://...) or Place ID (ChIJ...).'
      };
    }

    try {
      const host = new URL(safeUrl).hostname.toLowerCase();
      const isGoogleHost =
        host === 'g.page' ||
        host === 'goo.gl' ||
        host === 'maps.app.goo.gl' ||
        host === 'search.google.com' ||
        host === 'maps.google.com' ||
        host === 'www.google.com' ||
        host === 'google.com' ||
        /^([a-z0-9-]+\.)*google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host);

      if (!isGoogleHost) {
        return {
          url: '',
          error: 'Only official Google links (g.page, maps.app.goo.gl, google.com) or Place IDs (ChIJ...) are allowed.'
        };
      }
      return { url: safeUrl, error: '' };
    } catch {
      return { url: '', error: 'Please enter a valid Google Review URL.' };
    }
  };

  const handleSaveGoogleUrl = async (e) => {
    e.preventDefault();
    const { url: normalizedUrl, error } = normalizeGoogleReviewInput(googleUrlInput);
    if (error) {
      setUrlError(error);
      return;
    }
    setUrlError('');
    setSavingUrl(true);
    try {
      const updated = { ...settingsForm, google_review_url: normalizedUrl };
      if (setSettingsForm) setSettingsForm(updated);
      if (handleSaveSettings) await handleSaveSettings(updated);
      setGoogleUrlInput(normalizedUrl);
      setShowConnectModal(false);
      setToastMsg(normalizedUrl ? 'Google Review link saved.' : 'Google Review link removed.');
      setTimeout(() => setToastMsg(''), 3000);
    } catch (err) {
      setUrlError('Failed to save Google Review link: ' + (err?.message || 'Error'));
    } finally {
      setSavingUrl(false);
    }
  };

  const newCount = privateFeedback.filter((f) => f.status !== 'resolved').length;
  const resolvedCount = privateFeedback.filter((f) => f.status === 'resolved').length;
  const filteredFeedback = privateFeedback.filter((f) => {
    if (statusFilter === 'new') return f.status !== 'resolved';
    if (statusFilter === 'resolved') return f.status === 'resolved';
    return true;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '1080px', margin: '0 auto', width: '100%' }}>
      {/* HEADER */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '12px',
        background: '#FFFFFF',
        border: '1px solid #E6E8EB',
        borderRadius: '14px',
        padding: '16px 20px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {onBackToSetup && (
            <button
              type="button"
              onClick={onBackToSetup}
              style={{
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                borderRadius: '8px',
                padding: '6px 12px',
                fontSize: '0.76rem',
                fontWeight: 700,
                cursor: 'pointer',
                color: '#334155'
              }}
            >
              Back
            </button>
          )}
          <div>
            <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: '#171A1F' }}>
              Reviews & Private Feedback
            </h2>
            <p style={{ margin: '2px 0 0 0', fontSize: '0.78rem', color: '#667085' }}>
              Anonymous 1-3 star customer feedback and your Google Reviews link.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{
            fontSize: '0.72rem',
            fontWeight: 700,
            padding: '5px 10px',
            borderRadius: '999px',
            background: isGoogleConnected ? '#EAF4EE' : '#FEF3C7',
            color: isGoogleConnected ? '#167A55' : '#B45309',
            border: isGoogleConnected ? '1px solid #C6E3D5' : '1px solid #FDE68A'
          }}>
            {isGoogleConnected ? 'Connected' : 'Not Connected'}
          </span>
          {isGoogleConnected && (
            <button
              type="button"
              onClick={() => openSafeExternalUrl(safeGoogleUrl)}
              style={{
                background: '#167A55',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                padding: '7px 14px',
                fontSize: '0.76rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              Open Google Reviews
            </button>
          )}
        </div>
      </div>

      {reviewsLocked && (
        <div style={{
          background: '#FFFFFF',
          border: '1px solid #E6E8EB',
          borderRadius: '12px',
          padding: '14px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap'
        }}>
          <div style={{ fontSize: '0.82rem', color: '#171A1F', fontWeight: 600 }}>
            Google Reviews &amp; AI Review Booster are available on <strong>Pro</strong> and <strong>Enterprise</strong> plans.
          </div>
          {onUpgrade && (
            <button
              type="button"
              onClick={onUpgrade}
              style={{
                background: '#167A55',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                padding: '7px 14px',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                flexShrink: 0
              }}
            >
              Upgrade Plan
            </button>
          )}
        </div>
      )}

      {feedbackError && (
        <div style={{
          background: '#FEF2F2',
          border: '1px solid #FECACA',
          color: '#B91C1C',
          padding: '10px 14px',
          borderRadius: '10px',
          fontSize: '0.80rem',
          fontWeight: 700
        }}>
          {feedbackError}
        </div>
      )}

      {toastMsg && (
        <div style={{
          background: '#EAF4EE',
          border: '1px solid #C6E3D5',
          color: '#167A55',
          padding: '10px 14px',
          borderRadius: '10px',
          fontSize: '0.80rem',
          fontWeight: 700
        }}>
          {toastMsg}
        </div>
      )}

      {/* SUMMARY + GOOGLE LINK ROW */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
        <div style={{
          background: '#FFFFFF',
          border: '1px solid #E6E8EB',
          borderRadius: '12px',
          padding: '16px 18px'
        }}>
          <span style={{ fontSize: '0.70rem', fontWeight: 700, color: '#B45309', textTransform: 'uppercase' }}>
            New Feedback
          </span>
          <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0F172A', marginTop: '4px' }}>
            {newCount}
          </div>
        </div>

        <div style={{
          background: '#FFFFFF',
          border: '1px solid #E6E8EB',
          borderRadius: '12px',
          padding: '16px 18px'
        }}>
          <span style={{ fontSize: '0.70rem', fontWeight: 700, color: '#167A55', textTransform: 'uppercase' }}>
            Resolved
          </span>
          <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#171A1F', marginTop: '4px' }}>
            {resolvedCount}
          </div>
        </div>

        <div style={{
          background: '#FFFFFF',
          border: '1px solid #E6E8EB',
          borderRadius: '12px',
          padding: '16px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px'
        }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <span style={{ fontSize: '0.70rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>
              Google Review Link
            </span>
            <div style={{
              fontSize: '0.76rem',
              fontWeight: 600,
              color: isGoogleConnected ? '#0F172A' : '#94A3B8',
              marginTop: '4px',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            }}>
              {isGoogleConnected ? safeGoogleUrl : 'Not connected yet'}
            </div>
          </div>
          <button
            type="button"
            disabled={reviewsLocked}
            onClick={() => { if (!reviewsLocked) setShowConnectModal(true); }}
            style={{
              background: reviewsLocked ? '#F1F5F9' : '#F6F7F8',
              border: '1px solid #E6E8EB',
              borderRadius: '8px',
              padding: '6px 12px',
              fontSize: '0.74rem',
              fontWeight: 700,
              color: reviewsLocked ? '#94A3B8' : '#171A1F',
              cursor: reviewsLocked ? 'not-allowed' : 'pointer',
              flexShrink: 0
            }}
          >
            {reviewsLocked ? 'Locked' : (isGoogleConnected ? 'Edit' : 'Connect')}
          </button>
        </div>
      </div>

      {/* PRIVATE FEEDBACK INBOX */}
      <div style={{
        background: '#FFFFFF',
        border: '1px solid #E6E8EB',
        borderRadius: '14px',
        padding: '18px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '0.94rem', fontWeight: 800, color: '#0F172A' }}>
              Private Customer Feedback (1-3 Star)
            </strong>
            <div style={{ display: 'inline-flex', gap: '4px', background: '#F8FAFC', padding: '3px', borderRadius: '999px', border: '1px solid #E2E8F0' }}>
              {[
                { id: 'all', label: `All (${privateFeedback.length})` },
                { id: 'new', label: `New (${newCount})` },
                { id: 'resolved', label: `Resolved (${resolvedCount})` }
              ].map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    style={{
                      border: 'none',
                      borderRadius: '999px',
                      padding: '4px 10px',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: active ? '#167A55' : 'transparent',
                      color: active ? '#FFFFFF' : '#667085'
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={fetchPrivateFeedback}
            disabled={loadingFeedback}
            style={{
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderRadius: '8px',
              padding: '6px 12px',
              fontSize: '0.74rem',
              fontWeight: 700,
              color: '#334155',
              cursor: loadingFeedback ? 'not-allowed' : 'pointer'
            }}
          >
            {loadingFeedback ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        {filteredFeedback.length === 0 ? (
          <div style={{
            padding: '28px 16px',
            borderRadius: '10px',
            background: '#F8FAFC',
            border: '1px dashed #CBD5E1',
            textAlign: 'center',
            fontSize: '0.82rem',
            color: '#64748B',
            fontWeight: 600
          }}>
            {loadingFeedback
              ? 'Loading private feedback...'
              : 'No private feedback yet. Anonymous 1-3 star customer feedback will appear here.'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {filteredFeedback.map((fb) => {
              const isResolved = fb.status === 'resolved';
              return (
                <div
                  key={fb.id}
                  style={{
                    background: isResolved ? '#F8FAFC' : '#FFFBEB',
                    border: isResolved ? '1px solid #E2E8F0' : '1px solid #FDE68A',
                    borderRadius: '10px',
                    padding: '14px 16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        padding: '2px 9px',
                        borderRadius: '999px',
                        background: fb.rating <= 2 ? '#FEE2E2' : '#FEF3C7',
                        color: fb.rating <= 2 ? '#B91C1C' : '#B45309'
                      }}>
                        {fb.rating} / 5
                      </span>
                      {fb.space_label && (
                        <span style={{
                          fontSize: '0.70rem',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '999px',
                          background: '#F1F5F9',
                          color: '#334155',
                          border: '1px solid #E2E8F0'
                        }}>
                          {fb.space_label}
                        </span>
                      )}
                      <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 600 }}>
                        {fb.created_at ? new Date(fb.created_at).toLocaleString() : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(fb)}
                      style={{
                        background: isResolved ? '#EAF4EE' : '#FFFFFF',
                        border: isResolved ? '1px solid #C6E3D5' : '1px solid #E6E8EB',
                        color: isResolved ? '#167A55' : '#171A1F',
                        borderRadius: '999px',
                        padding: '4px 12px',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      {isResolved ? 'Resolved' : 'Mark Resolved'}
                    </button>
                  </div>

                  <div style={{ fontSize: '0.86rem', color: '#0F172A', fontWeight: 500, lineHeight: 1.5 }}>
                    {fb.feedback_text}
                  </div>

                  {(fb.customer_name || fb.customer_phone || fb.ordered_items) && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '0.72rem', color: '#64748B', fontWeight: 600 }}>
                      {(fb.customer_name || fb.customer_phone) && (
                        <span>
                          Customer: {[fb.customer_name, fb.customer_phone].filter(Boolean).join(' • ')}
                        </span>
                      )}
                      {fb.ordered_items && (
                        <span>Ordered: {fb.ordered_items}</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* EDIT GOOGLE REVIEW LINK MODAL */}
      {showConnectModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
          onClick={() => setShowConnectModal(false)}
        >
          <form
            onSubmit={handleSaveGoogleUrl}
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              borderRadius: '14px',
              maxWidth: '460px',
              width: '100%',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <strong style={{ fontSize: '0.96rem', fontWeight: 800, color: '#0F172A' }}>
                Google Review Link
              </strong>
              <button
                type="button"
                onClick={() => setShowConnectModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B', fontSize: '0.78rem', fontWeight: 700 }}
              >
                Close
              </button>
            </div>

            <input
              type="text"
              value={googleUrlInput}
              onChange={(e) => {
                setUrlError('');
                setGoogleUrlInput(e.target.value);
              }}
              placeholder="https://g.page/r/.../review or Place ID (ChIJ...)"
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: urlError ? '1px solid #DC2626' : '1px solid #CBD5E1',
                fontSize: '0.84rem',
                boxSizing: 'border-box'
              }}
            />

            <div style={{ fontSize: '0.72rem', color: '#64748B', lineHeight: 1.4 }}>
              Paste your Google Review link or Place ID (ChIJ...). Place IDs are automatically converted to a direct review link.
            </div>

            {urlError && (
              <div style={{
                fontSize: '0.74rem',
                color: '#B91C1C',
                background: '#FEE2E2',
                borderRadius: '8px',
                padding: '7px 10px',
                fontWeight: 600
              }}>
                {urlError}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setShowConnectModal(false)}
                style={{
                  background: '#F1F5F9',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '8px 14px',
                  fontSize: '0.80rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  color: '#334155'
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingUrl}
                style={{
                  background: '#167A55',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '8px 16px',
                  fontSize: '0.80rem',
                  fontWeight: 700,
                  cursor: savingUrl ? 'not-allowed' : 'pointer'
                }}
              >
                {savingUrl ? 'Saving...' : 'Save Link'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
