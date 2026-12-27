import React from 'react';
import { Icons } from '../components/Icons.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { EmptyState } from '../components/EmptyState.jsx';

export function AuditLogPanel({ auditLog = [] }) {
  if (auditLog.length === 0) {
    return (
      <EmptyState
        icon={Icons.History}
        title="Journal d’audit vide"
        description="Chaque publication, remplacement, révocation, restauration, export, import QC et décision d’optimisation est journalisé ici en mode ajout seul."
      />
    );
  }

  const toneForType = (type) => {
    if (type === 'version-published' || type === 'optimization-validated') return 'ok';
    if (type === 'version-revoked' || type === 'optimization-rejected') return 'err';
    if (type === 'version-rolled-back') return 'lavender';
    if (type === 'export-downloaded' || type === 'qc-export-imported') return 'cyan';
    return 'neutral';
  };

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title-group">
          <span className="section-chip">Audit</span>
          <div>
            <div className="card-title">Journal d’audit immuable ({auditLog.length})</div>
            <div className="card-desc">Historique en ajout seul de chaque opération du dépôt local Étude 4.</div>
          </div>
        </div>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Horodatage</th>
              <th>Type d’événement</th>
              <th>Révision</th>
              <th>Identifiant</th>
              <th>Motif / détails</th>
            </tr>
          </thead>
          <tbody>
            {auditLog.map((evt) => (
              <tr key={evt.id}>
                <td className="mono text-secondary" style={{ fontSize: 11.5 }}>
                  {new Date(evt.at).toLocaleString('fr-FR')}
                </td>
                <td>
                  <StatusBadge tone={toneForType(evt.type)}>{evt.type}</StatusBadge>
                </td>
                <td className="mono" style={{ fontWeight: 600 }}>{evt.revisionLabel || '—'}</td>
                <td className="mono text-subtle" style={{ fontSize: 11.5 }}>{evt.versionId}</td>
                <td>{evt.reason || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
