import React from 'react';
import { ArrowRight } from 'lucide-react';

export default function AnnouncementBar({ trialDays = 16, onStartTrial }) {
  return (
    <div className="tq-announce">
      <div className="tq-announce-inner">
        <span className="tq-announce-dot" aria-hidden="true" />
        <span>
          <strong>{trialDays}-Day Free Trial</strong> on Monthly Plans &middot; Yearly Plans get <strong>2 Months Free</strong> with zero auto-debit
        </span>
        <button type="button" className="tq-announce-btn" onClick={onStartTrial}>
          Start now <ArrowRight size={13} />
        </button>
      </div>
    </div>
  );
}
