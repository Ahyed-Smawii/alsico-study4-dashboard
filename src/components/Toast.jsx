import React from 'react';
import { Icons } from './Icons.jsx';

export function ToastList({ toasts = [], onDismiss }) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-container" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone || 'ok'}`}>
          {t.tone === 'err' ? (
            <Icons.AlertTriangle width={16} height={16} style={{ color: '#f87171', flexShrink: 0 }} />
          ) : t.tone === 'warn' ? (
            <Icons.AlertTriangle width={16} height={16} style={{ color: '#fbbf24', flexShrink: 0 }} />
          ) : (
            <Icons.CheckCircle width={16} height={16} style={{ color: '#4ade80', flexShrink: 0 }} />
          )}
          <span style={{ flex: 1 }}>{t.message}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ padding: 2 }}
            onClick={() => onDismiss?.(t.id)}
            aria-label="Dismiss"
          >
            <Icons.X width={14} height={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
