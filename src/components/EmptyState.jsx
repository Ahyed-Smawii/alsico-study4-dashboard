import React from 'react';

export function EmptyState({ icon: Icon, title, description, action, meta }) {
  return (
    <div className="empty-state">
      {Icon && (
        <div className="empty-icon">
          <Icon width={22} height={22} />
        </div>
      )}
      <div className="empty-title">{title}</div>
      <div className="empty-desc">{description}</div>
      {meta && <div className="row-wrap" style={{ justifyContent: 'center', marginBottom: action ? 16 : 0 }}>{meta}</div>}
      {action}
    </div>
  );
}
