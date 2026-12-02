import React from 'react';
import StatusBadge from './StatusBadge';
import { Eye, Edit3, Trash2, ExternalLink } from 'lucide-react';
import { BUSINESS_TYPE_METADATA, BUSINESS_TYPE_ALIASES } from '../../../utils/businessTaxonomy';
import { formatTenantPlanDisplay } from '../../../utils/subscriptionState';

export default function TenantCard({ resto, onOpen360, onEdit, onDelete, onImpersonate }) {
  const rawType = String(resto.business_type || '').trim().toLowerCase();
  const canonicalType = BUSINESS_TYPE_ALIASES[rawType] || rawType;
  const bizMeta = BUSINESS_TYPE_METADATA[canonicalType] || { icon: '🏢', label: canonicalType || 'Restaurant' };
  const planInfo = formatTenantPlanDisplay(resto);

  return (
    <div className="sa-stat-card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0, flex: '1 1 160px' }}>
          <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: 'var(--sa-text-main)', overflowWrap: 'break-word', wordBreak: 'break-word' }}>{resto.name}</h3>
          <span style={{ fontSize: '0.74rem', color: 'var(--sa-text-muted)', overflowWrap: 'anywhere' }}>/{resto.slug || resto.subdomain}</span>
        </div>
        <div style={{ flexShrink: 0 }}>
          <StatusBadge status={resto.subscription_status} type={resto.subscription_type} active={resto.active} />
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <span style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '5px',
          padding: '2px 8px',
          borderRadius: 'var(--sa-radius-sm)',
          fontSize: '0.72rem',
          fontWeight: 800,
          background: 'var(--sa-surface-subtle)',
          border: '1px solid var(--sa-border)',
          color: 'var(--sa-text-main)'
        }}>
          <span>{bizMeta.icon}</span>
          <span>{(bizMeta.label || 'Restaurant').replace(/\s*\(.*\)/, '')}</span>
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.78rem', color: 'var(--sa-text-muted)' }}>
        <div>
          <strong>Plan:</strong> {planInfo.primaryLabel}
          {(resto.is_vip === true || Number(resto.is_vip) === 1 || String(resto.is_vip).toLowerCase() === 'true') && <span style={{ marginLeft: 6, color: '#a855f7', fontWeight: 800 }}>★ VIP</span>}
          <span style={{ marginLeft: 6, color: 'var(--sa-text-muted)' }}>
            ({planInfo.secondaryLabel.replace(' (', ' • ').replace(')', '')})
          </span>
        </div>
        <div style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}><strong>Owner:</strong> {resto.owner_email || resto.email || resto.phone || 'N/A'}</div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', borderTop: '1px solid var(--sa-border)', paddingTop: '12px', marginTop: 'auto' }}>
        <button
          type="button"
          onClick={() => onOpen360(resto)}
          className="sa-btn sa-btn-accent sa-btn-sm"
        >
          <Eye size={13} /> 360° Profile
        </button>
        <div style={{ display: 'flex', gap: '6px' }}>
          {onEdit && (
            <button type="button" onClick={() => onEdit(resto)} className="sa-btn sa-btn-secondary sa-btn-sm" title="Edit details">
              <Edit3 size={13} />
            </button>
          )}
          {onDelete && (
            <button type="button" onClick={() => onDelete(resto.id, resto.name)} className="sa-btn sa-btn-danger sa-btn-sm" title="Delete restaurant">
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
