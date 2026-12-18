import React from 'react';
import { X } from 'lucide-react';

export function TqButton({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}) {
  return (
    <button
      className={`tq-btn tq-btn-${variant} tq-btn-${size} ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}

export function TqCard({ className = '', padding = '20px', style = {}, children, ...props }) {
  return (
    <div
      className={`tq-card ${className}`.trim()}
      style={{ padding, ...style }}
      {...props}
    >
      {children}
    </div>
  );
}

export function TqBadge({ variant = 'neutral', className = '', children, ...props }) {
  const variantClass = variant === 'neutral' ? '' : `tq-badge-${variant}`;
  return (
    <span className={`tq-badge ${variantClass} ${className}`.trim()} {...props}>
      {children}
    </span>
  );
}

export function TqFormField({ label, hint, error, required = false, children }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      {label && (
        <label style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--tq-text)' }}>
          {label} {required && <span style={{ color: 'var(--tq-danger)' }}>*</span>}
        </label>
      )}
      {children}
      {hint && !error && (
        <span style={{ fontSize: '0.75rem', color: 'var(--tq-text-secondary)' }}>{hint}</span>
      )}
      {error && (
        <span style={{ fontSize: '0.75rem', color: 'var(--tq-danger)', fontWeight: 500 }}>{error}</span>
      )}
    </div>
  );
}

export function TqInput({ className = '', ...props }) {
  return <input className={`tq-input ${className}`.trim()} {...props} />;
}

export function TqSelect({ className = '', children, ...props }) {
  return (
    <select className={`tq-select ${className}`.trim()} {...props}>
      {children}
    </select>
  );
}

export function TqDropdown({ label, options = [], value, onChange, className = '' }) {
  return (
    <TqSelect
      aria-label={label}
      value={value}
      onChange={(e) => onChange && onChange(e.target.value)}
      className={className}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </TqSelect>
  );
}

export function TqNavLink({ active = false, href = '#', onClick, children, style = {} }) {
  return (
    <a
      href={href}
      onClick={onClick}
      style={{
        fontFamily: 'var(--tq-font)',
        fontSize: '0.875rem',
        fontWeight: active ? 600 : 500,
        color: active ? 'var(--tq-brand)' : 'var(--tq-text-secondary)',
        background: active ? 'var(--tq-selected-bg)' : 'transparent',
        padding: '7px 12px',
        borderRadius: 'var(--tq-radius-md)',
        textDecoration: 'none',
        transition: 'color 0.15s ease, background-color 0.15s ease',
        ...style
      }}
    >
      {children}
    </a>
  );
}

export function TqTable({ columns = [], rows = [], emptyText = 'No records found.' }) {
  return (
    <div className="tq-table-wrap">
      <table className="tq-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} style={{ textAlign: col.align || 'left' }}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} style={{ textAlign: 'center', color: 'var(--tq-text-secondary)', padding: '24px' }}>
                {emptyText}
              </td>
            </tr>
          ) : (
            rows.map((row, idx) => (
              <tr key={row.id ?? idx}>
                {columns.map((col) => (
                  <td key={col.key} style={{ textAlign: col.align || 'left' }}>
                    {col.render ? col.render(row) : row[col.key]}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function TqModal({ open, onClose, title, maxWidth = '480px', children }) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Dialog'}
      onClick={(e) => { if (e.target === e.currentTarget && onClose) onClose(); }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(23, 26, 31, 0.45)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        boxSizing: 'border-box'
      }}
    >
      <div
        className="tq-card"
        style={{
          width: '100%',
          maxWidth,
          maxHeight: '90dvh',
          overflowY: 'auto',
          padding: '24px',
          boxShadow: 'var(--tq-shadow-modal)',
          boxSizing: 'border-box'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: 700, color: 'var(--tq-text)' }}>
            {title}
          </h3>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              style={{
                border: '1px solid var(--tq-border)',
                background: 'var(--tq-surface)',
                borderRadius: 'var(--tq-radius-sm)',
                width: '32px',
                height: '32px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: 'var(--tq-text-secondary)'
              }}
            >
              <X size={16} />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}
