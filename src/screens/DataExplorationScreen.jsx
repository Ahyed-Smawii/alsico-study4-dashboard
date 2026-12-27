import React from 'react';
import { Icons } from '../components/Icons.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { PROPOSED_ANALYSIS_MODULES } from '../modules/analytics/index.js';

export function DataExplorationScreen() {
  return (
    <div className="stack-20">
      <div className="page-header">
        <div>
          <h1 className="page-title">Data Exploration &amp; Proposed Analyses</h1>
          <p className="page-subtitle">
            No KPIs, charts, or AI predictions are active yet. Below are candidate modules marked as proposals until ALSICO finalizes Study 4 requirements and validates real data quality.
          </p>
        </div>
        <StatusBadge tone="neutral">Not Configured</StatusBadge>
      </div>

      <div className="banner banner-info">
        <Icons.Lock width={18} height={18} style={{ color: '#56b3e8', flexShrink: 0, marginTop: 2 }} />
        <div>
          <div className="banner-title">No fake KPIs, no fake trends, no unvalidated AI</div>
          <div className="banner-body">
            Analytical modules stay locked until approved QC exports, real production schedules, and (where required) actual production output denominators are verified.
          </div>
        </div>
      </div>

      <div className="grid-2">
        {PROPOSED_ANALYSIS_MODULES.map((mod) => (
          <div key={mod.id} className="card" style={{ opacity: 0.9 }}>
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">{mod.category}</span>
                <div className="card-title">{mod.title}</div>
              </div>
              <StatusBadge tone={mod.status === 'not-ready' ? 'err' : 'warn'}>
                {mod.status === 'not-ready' ? 'Deferred' : 'Proposal'}
              </StatusBadge>
            </div>
            <p className="text-secondary" style={{ fontSize: 13, marginBottom: 14 }}>
              {mod.description}
            </p>
            <div className="kv-item">
              <div className="kv-label" style={{ marginBottom: 6 }}>Prerequisites</div>
              <ul style={{ paddingLeft: 18, color: 'var(--text-subtle)', fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {mod.dependencies.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
