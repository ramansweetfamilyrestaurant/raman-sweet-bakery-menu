import React from 'react';

export default function SectionSkeleton() {
  return (
    <div style={{ padding: '18px 4px', display: 'flex', flexDirection: 'column', gap: '16px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px' }}>
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            style={{
              background: '#FFFFFF',
              borderRadius: '12px',
              border: '1px solid #E6E8EB',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px'
            }}
          >
            <div className="tq-skeleton" style={{ width: '46%', height: '11px' }} />
            <div className="tq-skeleton" style={{ width: '64%', height: '22px' }} />
            <div className="tq-skeleton" style={{ width: '38%', height: '10px' }} />
          </div>
        ))}
      </div>
      <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E6E8EB', padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div className="tq-skeleton" style={{ width: '28%', height: '16px' }} />
        <div className="tq-skeleton" style={{ width: '100%', height: '42px', borderRadius: '8px' }} />
        <div className="tq-skeleton" style={{ width: '100%', height: '42px', borderRadius: '8px' }} />
        <div className="tq-skeleton" style={{ width: '82%', height: '42px', borderRadius: '8px' }} />
      </div>
    </div>
  );
}
