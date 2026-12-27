import React from 'react';

export function StatusBadge({ tone = 'neutral', children, title }) {
  const toneClass = {
    ok: 'badge-ok',
    warn: 'badge-warn',
    err: 'badge-err',
    cyan: 'badge-cyan',
    lavender: 'badge-lavender',
    neutral: 'badge-neutral',
  }[tone] || 'badge-neutral';

  return (
    <span className={`badge ${toneClass}`} title={title}>
      {children}
    </span>
  );
}
