import React from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

export default function ProblemSolution() {
  const problems = [
    'Reprinting paper menus whenever dish prices or availability change.',
    'Waiters missing table calls or verbal orders during peak rush hours.',
    'High marketplace commissions eating into dine-in and takeaway margins.',
    'Disconnected kitchen slips, billing counters, and guest feedback.'
  ];

  const solutions = [
    'Instant digital QR menus with real-time availability, portions, and add-ons.',
    'Direct table, room, and cinema seat ordering with instant waiter & KDS alerts.',
    '0% order commission — customer food payments settle via your own PhonePe or UPI.',
    'Unified KOT printing, GST invoicing, analytics, and Google review workflows.'
  ];

  return (
    <section id="problem-solution" style={{ padding: '64px 0', background: '#FFFFFF', borderBottom: '1px solid #E6E8EB' }}>
      <div className="km-container">
        <div className="km-section-header" style={{ marginBottom: '36px' }}>
          <div style={{
            display: 'inline-flex',
            padding: '4px 10px',
            borderRadius: '6px',
            background: '#EAF4EE',
            border: '1px solid #B7DEC8',
            color: '#167A55',
            fontSize: '0.75rem',
            fontWeight: 600,
            marginBottom: '12px'
          }}>
            Problem &amp; Solution
          </div>
          <h2 className="km-title-lg" style={{ color: '#171A1F' }}>
            Replace Manual Bottlenecks with Structured QR Operations
          </h2>
          <p className="km-subtitle" style={{ color: '#667085', margin: '0 auto' }}>
            Designed around real hospitality workflows — from table scan to kitchen ticket and final settlement.
          </p>
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
          gap: '20px'
        }}>
          {/* Problems */}
          <div style={{
            background: '#F6F7F8',
            border: '1px solid #E6E8EB',
            borderRadius: '12px',
            padding: '24px'
          }}>
            <h3 style={{ margin: '0 0 16px 0', fontSize: '1.05rem', fontWeight: 700, color: '#171A1F' }}>
              Without TouchQR
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {problems.map((item, idx) => (
                <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', fontSize: '0.9rem', color: '#667085', lineHeight: 1.5 }}>
                  <AlertCircle size={17} color="#B42318" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Solutions */}
          <div style={{
            background: '#EAF4EE',
            border: '1px solid #B7DEC8',
            borderRadius: '12px',
            padding: '24px'
          }}>
            <h3 style={{ margin: '0 0 16px 0', fontSize: '1.05rem', fontWeight: 700, color: '#171A1F' }}>
              With TouchQR
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {solutions.map((item, idx) => (
                <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', fontSize: '0.9rem', color: '#171A1F', lineHeight: 1.5, fontWeight: 500 }}>
                  <CheckCircle2 size={17} color="#167A55" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
