import React from 'react';

export default function AnnouncementBar({ trialDays = 16, onStartTrial }) {
  return (
    <div className="km-announcement-bar">
      <div className="km-announcement-content">
        <span>🎁 <strong>{trialDays}-Day Free Trial</strong> · Cancel Anytime · Instant 60-Second Setup</span>
        <button
          type="button"
          className="km-announcement-link" 
          onClick={onStartTrial}
          style={{ background: 'none', border: 'none', padding: 0, fontFamily: 'inherit', fontSize: 'inherit' }}
        >
          Start Free Trial →
        </button>
      </div>
    </div>
  );
}
