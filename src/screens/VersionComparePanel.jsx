import React, { useMemo, useState } from 'react';
import { Icons } from '../components/Icons.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { computeScheduleDiff } from '../modules/schedule-versioning/index.js';

export function VersionComparePanel({ versions = [] }) {
  const [baseId, setBaseId] = useState(versions[1]?.versionId || versions[0]?.versionId || '');
  const [targetId, setTargetId] = useState(versions[0]?.versionId || '');

  const baseVer = versions.find((v) => v.versionId === baseId) || null;
  const targetVer = versions.find((v) => v.versionId === targetId) || null;

  const diff = useMemo(() => {
    if (!baseVer || !targetVer) return null;
    return computeScheduleDiff(baseVer.entries, targetVer.entries);
  }, [baseVer, targetVer]);

  if (versions.length < 2) {
    return (
      <EmptyState
        icon={Icons.Compare}
        title="Au moins deux versions sont nécessaires pour comparer"
        description="Dès que deux révisions de planning sont publiées, vous pourrez comparer les lignes ajoutées, modifiées et supprimées."
      />
    );
  }

  return (
    <div className="stack-16">
      <div className="card">
        <div className="grid-2">
          <div>
            <label className="field-label">Version de base (Avant)</label>
            <select className="select" value={baseId} onChange={(e) => setBaseId(e.target.value)}>
              {versions.map((v) => (
                <option key={v.versionId} value={v.versionId}>
                  #{v.sequenceNumber} — {v.revisionLabel} ({v.status})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label">Version cible (Après)</label>
            <select className="select" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
              {versions.map((v) => (
                <option key={v.versionId} value={v.versionId}>
                  #{v.sequenceNumber} — {v.revisionLabel} ({v.status})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {diff && (
        <>
          <div className="grid-4">
            <div className="metric-card">
              <div className="metric-label">Ajoutées</div>
              <div className="metric-value" style={{ color: '#4ade80' }}>{diff.summary.added}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Modifiées</div>
              <div className="metric-value" style={{ color: '#fbbf24' }}>{diff.summary.modified}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Inchangées</div>
              <div className="metric-value">{diff.summary.unchanged}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Supprimées</div>
              <div className="metric-value" style={{ color: '#f87171' }}>{diff.summary.removed}</div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Écarts</span>
                <div className="card-title">
                  {baseVer.revisionLabel} → {targetVer.revisionLabel}
                </div>
              </div>
            </div>
            {diff.added.length === 0 && diff.modified.length === 0 && diff.removed.length === 0 ? (
              <div className="text-secondary" style={{ padding: 20, textAlign: 'center' }}>
                Ces deux versions contiennent exactement les mêmes entrées.
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Statut</th>
                      <th>Date</th>
                      <th>Chaîne</th>
                      <th>OF</th>
                      <th>Réf. produit</th>
                      <th>Changements</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diff.added.map((e, i) => (
                      <tr key={`a-${i}`} className="diff-added">
                        <td><StatusBadge tone="ok">Ajoutée</StatusBadge></td>
                        <td className="mono">{e.businessDate || '—'}</td>
                        <td>{e.productionLine || '—'}</td>
                        <td className="mono">{e.orderNumber || '—'}</td>
                        <td className="mono">{e.productReference || '—'}</td>
                        <td className="mono">Jour : {e.dailyScheduledQuantity ?? '—'} · Total : {e.totalOrderQuantity ?? '—'}</td>
                      </tr>
                    ))}
                    {diff.modified.map((m, i) => (
                      <tr key={`m-${i}`} className="diff-modified">
                        <td><StatusBadge tone="warn">Modifiée</StatusBadge></td>
                        <td className="mono">{m.after.businessDate || '—'}</td>
                        <td>{m.after.productionLine || '—'}</td>
                        <td className="mono">{m.after.orderNumber || '—'}</td>
                        <td className="mono">{m.after.productReference || '—'}</td>
                        <td className="mono">
                          {m.changes.map((c) => `${c.field} : ${c.before ?? '∅'} → ${c.after ?? '∅'}`).join(' | ')}
                        </td>
                      </tr>
                    ))}
                    {diff.removed.map((e, i) => (
                      <tr key={`r-${i}`} className="diff-removed">
                        <td><StatusBadge tone="err">Supprimée</StatusBadge></td>
                        <td className="mono">{e.businessDate || '—'}</td>
                        <td>{e.productionLine || '—'}</td>
                        <td className="mono">{e.orderNumber || '—'}</td>
                        <td className="mono">{e.productReference || '—'}</td>
                        <td className="mono">Supprimée dans la version cible</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
