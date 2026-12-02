import React, { useState, useEffect } from 'react';
import { 
  Archive, Shield, Key, Download, RefreshCw, Search, Check, Copy, 
  AlertTriangle, Database, Clock, ChevronLeft, ChevronRight, X 
} from 'lucide-react';

export default function AuditArchivesView({ 
  token: propToken = '',
  onBackToLive, 
  apiBaseUrl = '/api/superadmin/audit-logs/archives' 
}) {
  const [archives, setArchives] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [copiedKey, setCopiedKey] = useState(null);
  const [selectedArchive, setSelectedArchive] = useState(null);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState(null);
  const [restoreLoading, setRestoreLoading] = useState(false);
  const [restoreMessage, setRestoreMessage] = useState(null);
  const [modalError, setModalError] = useState(null);

  const getAuthToken = () => {
    return propToken ||
           localStorage.getItem('saas_super_token') ||
           localStorage.getItem('touchqr_superadmin_token') ||
           localStorage.getItem('sa_token') ||
           localStorage.getItem('token') ||
           sessionStorage.getItem('saas_super_token') ||
           sessionStorage.getItem('touchqr_superadmin_token') || '';
  };

  const fetchArchives = async (targetPage = 1) => {
    setLoading(true);
    setError(null);
    try {
      const token = getAuthToken();
      if (!token) {
        throw new Error('Authentication session missing. Please log in again.');
      }
      const res = await fetch(`${apiBaseUrl}?page=${targetPage}&limit=15`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (!res.ok) {
        throw new Error(`Failed to load archives (Status ${res.status})`);
      }
      const data = await res.json();
      setArchives(data.archives || []);
      setPagination(data.pagination || { page: targetPage, total: 0, totalPages: 1 });
      setPage(targetPage);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchArchives(1);
  }, []);

  const handleCloseSearchModal = () => {
    if (searchLoading || restoreLoading) return;
    setModalError(null);
    setSearchModalOpen(false);
  };

  useEffect(() => {
    if (!searchModalOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !searchLoading && !restoreLoading) {
        setModalError(null);
        setSearchModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchModalOpen, searchLoading, restoreLoading]);

  const handleCopy = (text, id) => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleOpenSearch = (archive) => {
    setSelectedArchive(archive);
    setSearchQuery('');
    setSearchResults(null);
    setRestoreMessage(null);
    setModalError(null);
    setSearchModalOpen(true);
  };

  const handleExecuteSearch = async () => {
    if (!selectedArchive || searchLoading) return;
    setSearchLoading(true);
    setModalError(null);
    try {
      const token = getAuthToken();
      if (!token) {
        throw new Error('Authentication session missing. Please log in again.');
      }
      const res = await fetch(`${apiBaseUrl}/${selectedArchive.id}/search`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ query: searchQuery, limit: 50 })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.message || errJson.error || 'Archive search failed');
      }
      const data = await res.json();
      setSearchResults(data.matches || []);
    } catch (err) {
      setSearchResults(null);
      setModalError(`Search error: ${err.message}`);
    } finally {
      setSearchLoading(false);
    }
  };

  const handleRestoreToStaging = async () => {
    if (!selectedArchive || restoreLoading) return;
    const confirmed = window.confirm(
      `Restore Archive #${selectedArchive.id} (${selectedArchive.total_records} records) into staging table 'audit_logs_archive_staging'?\n\nThis will NOT modify or overwrite the primary live audit_logs table.`
    );
    if (!confirmed) return;

    setRestoreLoading(true);
    setRestoreMessage(null);
    setModalError(null);
    try {
      const token = getAuthToken();
      if (!token) {
        throw new Error('Authentication session missing. Please log in again.');
      }
      const res = await fetch(`${apiBaseUrl}/${selectedArchive.id}/restore`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        }
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.message || errJson.error || 'Restore failed');
      }
      const data = await res.json();
      setRestoreMessage(data.message || `Restored ${data.restored_count} records into staging table.`);
    } catch (err) {
      setModalError(`Restore failed: ${err.message}`);
    } finally {
      setRestoreLoading(false);
    }
  };

  return (
    <div className="sa-audit-archives-view" style={{ padding: '4px 0' }}>
      
      {/* Top Banner */}
      <div style={{
        background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)',
        borderRadius: '16px',
        padding: '20px 24px',
        color: '#FFFFFF',
        marginBottom: '20px',
        border: '1px solid rgba(255,255,255,0.1)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <Archive size={22} color="#D4AF37" style={{ flexShrink: 0 }} />
            <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 900 }}>
              Cold Storage Audit Archives Vault
            </h3>
            <span style={{
              background: '#047857', color: '#D1FAE5', fontSize: '0.68rem', fontWeight: 900,
              padding: '2px 8px', borderRadius: '6px'
            }}>
              R2 ENCRYPTED WORM
            </span>
          </div>
          <p style={{ margin: '6px 0 0 0', fontSize: '0.78rem', color: '#94A3B8', maxWidth: '750px' }}>
            Historical operational logs older than 180 days are durably stored in isolated Cloudflare R2 storage with full cryptographic checksums. Live security & billing logs remain in the hot PostgreSQL stream.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={onBackToLive}
            className="sa-btn"
            style={{
              background: 'rgba(255,255,255,0.08)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.2)',
              fontSize: '0.76rem', fontWeight: 800, padding: '8px 14px', borderRadius: '10px', cursor: 'pointer'
            }}
          >
            ← Back to Live Stream
          </button>
          <button
            type="button"
            onClick={() => fetchArchives(page)}
            disabled={loading}
            className="sa-btn"
            style={{
              background: '#D4AF37', color: '#0A2315', border: 'none',
              fontSize: '0.76rem', fontWeight: 900, padding: '8px 14px', borderRadius: '10px', cursor: 'pointer'
            }}
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} /> Refresh Vault
          </button>
        </div>
      </div>

      {error && (
        <div style={{
          padding: '12px 16px', borderRadius: '12px', background: '#FEF2F2',
          border: '1px solid #FCA5A5', color: '#991B1B', marginBottom: '16px', fontSize: '0.82rem'
        }}>
          ⚠️ {error}
        </div>
      )}

      {/* Archives Table */}
      <div className="sa-table-container sa-responsive-table" style={{
        background: '#FFFFFF', borderRadius: '16px', border: '1px solid var(--sa-border, #E2E8F0)',
        boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
      }}>
        <table className="sa-table" style={{ width: '100%', minWidth: '720px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.8rem' }}>
          <thead>
            <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569', fontWeight: 800 }}>
              <th style={{ padding: '12px 16px' }}>CHUNKS & TRACK</th>
              <th style={{ padding: '12px 16px' }}>DATE RANGE (UTC)</th>
              <th style={{ padding: '12px 16px' }}>RECORDS & PRUNED</th>
              <th style={{ padding: '12px 16px' }}>SIZE & CHECKSUM</th>
              <th style={{ padding: '12px 16px' }}>STATUS</th>
              <th style={{ padding: '12px 16px', textAlign: 'right' }}>ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            {loading && archives.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>
                  Loading archive vault catalog...
                </td>
              </tr>
            ) : archives.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>
                  📦 No cold archives exist yet. Operational records older than 180 days will appear here once archived.
                </td>
              </tr>
            ) : (
              archives.map(a => (
                <tr key={a.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                  <td style={{ padding: '12px 16px' }}>
                    <div style={{ fontWeight: 800, color: '#0F172A' }}>#{a.id} • {a.track?.toUpperCase()}</div>
                    <div style={{ fontSize: '0.7rem', color: '#64748B', fontFamily: 'monospace' }}>
                      {a.archive_uid?.substring(0, 8)}...
                    </div>
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <div>{new Date(a.start_date).toLocaleDateString('en-IN', { timeZone: 'UTC' })}</div>
                    <div style={{ fontSize: '0.7rem', color: '#64748B' }}>to {new Date(a.end_date).toLocaleDateString('en-IN', { timeZone: 'UTC' })}</div>
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <div style={{ fontWeight: 800 }}>{Number(a.total_records).toLocaleString()} total</div>
                    <div style={{ fontSize: '0.7rem', color: Number(a.pruned_records) === Number(a.total_records) ? '#059669' : '#D97706' }}>
                      {Number(a.pruned_records).toLocaleString()} pruned
                    </div>
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <div>{(Number(a.file_size_bytes) / 1024).toFixed(1)} KB</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.68rem', fontFamily: 'monospace', color: '#64748B' }}>
                      <span>{a.file_sha256?.substring(0, 10)}...</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(a.file_sha256, a.id)}
                        style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: '4px', minWidth: '36px', minHeight: '36px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                        title="Copy SHA-256"
                      >
                        {copiedKey === a.id ? <Check size={11} color="#059669" /> : <Copy size={11} color="#94A3B8" />}
                      </button>
                    </div>
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <span style={{
                      padding: '3px 8px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 900,
                      background: a.status === 'COMPLETED' ? '#ECFDF5' : a.status === 'VERIFIED' ? '#EFF6FF' : '#FFFBEB',
                      color: a.status === 'COMPLETED' ? '#065F46' : a.status === 'VERIFIED' ? '#1E40AF' : '#92400E',
                      border: `1px solid ${a.status === 'COMPLETED' ? '#A7F3D0' : '#BFDBFE'}`
                    }}>
                      {a.status}
                    </span>
                  </td>
                  <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                    <button
                      type="button"
                      onClick={() => handleOpenSearch(a)}
                      className="sa-btn"
                      style={{
                        padding: '6px 12px', fontSize: '0.74rem', fontWeight: 800,
                        background: '#0F172A', color: '#FFFFFF', borderRadius: '8px', border: 'none', cursor: 'pointer'
                      }}
                    >
                      <Search size={11} /> Search / Inspect
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pagination.totalPages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', padding: '10px 4px', fontSize: '0.78rem', color: '#475569', fontWeight: 700 }}>
          <span>Page {pagination.page || page} of {pagination.totalPages} ({pagination.total} archives)</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={() => fetchArchives(Math.max(1, (pagination.page || page) - 1))}
              disabled={loading || (pagination.page || page) <= 1}
              className="sa-btn sa-btn-secondary sa-btn-sm"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
            >
              <ChevronLeft size={14} /> Prev
            </button>
            <button
              type="button"
              onClick={() => fetchArchives(Math.min(pagination.totalPages, (pagination.page || page) + 1))}
              disabled={loading || (pagination.page || page) >= pagination.totalPages}
              className="sa-btn sa-btn-secondary sa-btn-sm"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Search / Inspect Modal */}
      {searchModalOpen && selectedArchive && (
        <div
          onClick={handleCloseSearchModal}
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(3px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 9999, padding: '14px'
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Inspect Archive ${selectedArchive.id}`}
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF', borderRadius: '20px', width: '100%', maxWidth: '850px',
              maxHeight: '90dvh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxSizing: 'border-box',
              boxShadow: '0 20px 40px rgba(0,0,0,0.25)'
            }}
          >
            {/* Modal Header */}
            <div style={{
              padding: 'clamp(14px, 3vw, 18px) clamp(14px, 4vw, 24px)', background: '#0F172A', color: '#FFFFFF',
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px'
            }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 900, overflowWrap: 'break-word' }}>
                  Inspect Archive #{selectedArchive.id} ({selectedArchive.total_records} records)
                </h4>
                <div style={{ fontSize: '0.72rem', color: '#94A3B8', marginTop: '2px', fontFamily: 'monospace', wordBreak: 'break-all', overflowWrap: 'anywhere' }}>
                  {selectedArchive.archive_key}
                </div>
              </div>
              <button
                type="button"
                disabled={searchLoading || restoreLoading}
                onClick={handleCloseSearchModal}
                aria-label="Close modal"
                style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#FFFFFF', cursor: (searchLoading || restoreLoading) ? 'not-allowed' : 'pointer', width: '38px', height: '38px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: 'clamp(14px, 4vw, 20px) clamp(14px, 4vw, 24px)', flex: 1, minHeight: 0, overflowY: 'auto' }}>
              
              {/* Search Bar */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
                <input
                  type="text"
                  placeholder="Filter by action, details, restaurant ID..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleExecuteSearch()}
                  style={{
                    flex: '1 1 200px', minWidth: 0, padding: '10px 14px', borderRadius: '10px',
                    border: '1.5px solid #CBD5E1', fontSize: '1rem', boxSizing: 'border-box'
                  }}
                />
                <button
                  type="button"
                  onClick={handleExecuteSearch}
                  disabled={searchLoading}
                  style={{
                    padding: '10px 18px', borderRadius: '10px', background: '#D4AF37',
                    color: '#0A2315', fontWeight: 900, border: 'none', cursor: 'pointer', minHeight: '42px'
                  }}
                >
                  {searchLoading ? 'Streaming...' : 'Stream Search'}
                </button>
              </div>

              {/* Restore Button */}
              <div style={{
                background: '#F8FAFC', padding: '12px 16px', borderRadius: '12px',
                border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px',
                marginBottom: '16px'
              }}>
                <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                  <div style={{ fontWeight: 800, fontSize: '0.8rem', color: '#1E293B' }}>
                    Rehydrate into Isolated Staging Table
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#64748B', wordBreak: 'break-word' }}>
                    Loads records into <code>audit_logs_archive_staging</code> for forensic SQL exploration.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRestoreToStaging}
                  disabled={restoreLoading}
                  style={{
                    padding: '8px 14px', borderRadius: '8px', background: '#1E40AF',
                    color: '#FFFFFF', fontWeight: 800, fontSize: '0.74rem', border: 'none', cursor: 'pointer', flexShrink: 0, minHeight: '38px'
                  }}
                >
                  {restoreLoading ? 'Rehydrating...' : 'Restore to Staging'}
                </button>
              </div>

              {restoreMessage && (
                <div style={{
                  padding: '10px 14px', borderRadius: '8px', background: '#ECFDF5',
                  border: '1px solid #A7F3D0', color: '#065F46', marginBottom: '16px', fontSize: '0.78rem'
                }}>
                  ✅ {restoreMessage}
                </div>
              )}

              {modalError && (
                <div style={{
                  padding: '10px 14px', borderRadius: '8px', background: '#FEF2F2',
                  border: '1px solid #FCA5A5', color: '#991B1B', marginBottom: '16px', fontSize: '0.78rem',
                  fontWeight: 700
                }}>
                  ⚠️ {modalError}
                </div>
              )}

              {/* Results */}
              {searchResults && (
                <div>
                  <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#475569', marginBottom: '8px' }}>
                    Found {searchResults.length} matching records:
                  </div>
                  <div style={{
                    maxHeight: '300px', overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: '10px'
                  }}>
                    {searchResults.length === 0 ? (
                      <div style={{ padding: '24px', textAlign: 'center', color: '#94A3B8', fontSize: '0.8rem' }}>
                        No records matched your search query in this archive.
                      </div>
                    ) : (
                      searchResults.map((r, i) => (
                        <div key={i} style={{
                          padding: '10px 14px', borderBottom: '1px solid #F1F5F9', fontSize: '0.76rem',
                          display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '6px'
                        }}>
                          <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                            <span style={{ fontWeight: 800, color: '#0F172A', wordBreak: 'break-word' }}>#{r.id} {r.action}</span>
                            <span style={{ color: '#64748B', marginLeft: '8px' }}>Resto #{r.restaurant_id || 'Global'}</span>
                            <div style={{ color: '#475569', marginTop: '2px', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>{r.details}</div>
                          </div>
                          <div style={{ fontSize: '0.7rem', color: '#94A3B8', whiteSpace: 'nowrap', flexShrink: 0 }}>
                            {new Date(r.created_at).toLocaleString()}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

            </div>
          </div>
        </div>
      )}

    </div>
  );
}
