import React from 'react';

export function Logo() {
  return (
    <div className="brand-mark">
      <div className="brand-icon" aria-hidden="true">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none">
          <rect x="3" y="13" width="4.2" height="8" rx="1.2" fill="#5eead4" opacity="0.85" />
          <rect x="9.9" y="8" width="4.2" height="13" rx="1.2" fill="#60a5fa" />
          <rect x="16.8" y="3" width="4.2" height="18" rx="1.2" fill="#a5b4fc" />
        </svg>
      </div>
      <div className="brand-meta">
        <div className="brand-text-main">ALSICO <span className="brand-accent">Étude 4</span></div>
        <div className="brand-text-sub">Économie qualité &amp; retouches</div>
      </div>
    </div>
  );
}
