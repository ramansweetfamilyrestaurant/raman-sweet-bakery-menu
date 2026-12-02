import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export default function AdminDrawer({ isOpen, onClose, title, subtitle, children, footer }) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onCloseRef.current?.();
    };
    const prevOverflow = typeof document !== 'undefined' ? document.body.style.overflow : '';
    window.addEventListener('keydown', handleKeyDown);
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (typeof document !== 'undefined') {
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="adm-drawer-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adm-drawer-title"
      onClick={onClose}
    >
      <div className="adm-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="adm-drawer-header">
          <div>
            <h3 id="adm-drawer-title" style={{ fontSize: '1.05rem', fontWeight: 900, color: 'var(--adm-text)', margin: 0 }}>
              {title}
            </h3>
            {subtitle && (
              <span style={{ fontSize: '0.74rem', color: 'var(--adm-muted)', fontWeight: 600 }}>
                {subtitle}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Close drawer"
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--adm-muted)', padding: '4px' }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="adm-drawer-body">
          {children}
        </div>

        {footer && (
          <div className="adm-drawer-footer">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
