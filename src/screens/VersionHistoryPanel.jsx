import React, { useState } from 'react';
import { Icons } from '../components/Icons.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { Modal } from '../components/Modal.jsx';
import { shortChecksum } from '../modules/schedule-import/index.js';
import { buildScheduleExport, downloadJsonFile } from '../modules/schedule-export/index.js';

export function VersionHistoryPanel({
  versions = [],
  activeVersionId,
  onRevoke,
  onRollback,
  onRecordExport,
  onStartUpload,
  notify,
}) {
  const [inspectVersion, setInspectVersion] = useState(null);
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [rollbackTarget, setRollbackTarget] = useState(null);
  const [rollbackReason, setRollbackReason] = useState('');

  if (versions.length === 0) {
    return (
      <EmptyState
        icon={Icons.History}
        title="Aucune version de planning publiée"
        description="Importez et validez un fichier CSV ou Excel autorisé pour créer votre première version immuable."
        action={
          <button type="button" className="btn btn-primary" onClick={onStartUpload}>
            <Icons.Upload width={16} height={16} />
            Importer un planning
          </button>
        }
      />
    );
  }

  const statusTone = (v) => {
    if (v.status === 'published' && v.versionId === activeVersionId) return 'ok';
    if (v.status === 'revoked') return 'err';
    if (v.status === 'superseded') return 'neutral';
    return 'warn';
  };

  const statusLabel = (v) => {
    if (v.status === 'published' && v.versionId === activeVersionId) return 'Active';
    if (v.status === 'revoked') return 'Révoquée';
    if (v.status === 'superseded') return 'Remplacée';
    return v.status;
  };

  const handleExport = async (v) => {
    const payload = buildScheduleExport(v);
    const safe = v.revisionLabel.replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadJsonFile(payload, `alsico-schedule-${safe}.v1.json`);
    await onRecordExport?.(v, 'version-history');
    notify?.(`Export JSON normalisé généré pour « ${v.revisionLabel} ».`, 'ok');
  };

  const submitRevoke = async () => {
    try {
      await onRevoke(revokeTarget.versionId, revokeReason);
      notify?.(`Version « ${revokeTarget.revisionLabel} » révoquée et journalisée.`, 'warn');
      setRevokeTarget(null);
      setRevokeReason('');
    } catch (err) {
      notify?.(err.message, 'err');
    }
  };

  const submitRollback = async () => {
    try {
      const created = await onRollback(rollbackTarget.versionId, rollbackReason);
      notify?.(`Version restaurée créée : « ${created.revisionLabel} ».`, 'ok');
      setRollbackTarget(null);
      setRollbackReason('');
    } catch (err) {
      notify?.(err.message, 'err');
    }
  };

  return (
    <div className="stack-16">
      <div className="card">
        <div className="card-header">
          <div className="card-title-group">
            <span className="section-chip">Historique</span>
            <div>
              <div className="card-title">Versions immuables du planning ({versions.length})</div>
              <div className="card-desc">Les anciennes versions ne sont jamais supprimées ni écrasées. Toute révocation ou restauration est journalisée.</div>
            </div>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Seq</th>
                <th>Révision</th>
                <th>Statut</th>
                <th>Fichier source / SHA-256</th>
                <th>Dates</th>
                <th>Lignes / OF</th>
                <th>Importé le</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.versionId}>
                  <td className="mono">#{v.sequenceNumber}</td>
                  <td>
                    <div className="mono" style={{ fontWeight: 700, color: '#fff' }}>{v.revisionLabel}</div>
                    <div className="mono text-muted" style={{ fontSize: 11 }}>{v.versionId}</div>
                  </td>
                  <td><StatusBadge tone={statusTone(v)}>{statusLabel(v)}</StatusBadge></td>
                  <td>
                    <div>{v.sourceProvenance?.fileName}</div>
                    <div className="mono text-subtle" style={{ fontSize: 11 }}>
                      {shortChecksum(v.sourceProvenance?.fileSha256, 14)}
                    </div>
                  </td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    {v.coveredDateRange?.from || '—'}<br />
                    <span className="text-muted">→ {v.coveredDateRange?.to || '—'}</span>
                  </td>
                  <td className="mono">
                    {v.recordCounts?.entries ?? 0} / {v.recordCounts?.distinctOrders ?? 0}
                  </td>
                  <td className="mono text-secondary" style={{ fontSize: 11.5 }}>
                    {new Date(v.createdAt).toLocaleString('fr-FR')}
                  </td>
                  <td>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <button type="button" className="btn btn-sm" onClick={() => setInspectVersion(v)} title="Consulter les lignes">
                        <Icons.Eye width={13} height={13} />
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => handleExport(v)} title="Exporter JSON normalisé">
                        <Icons.Download width={13} height={13} />
                      </button>
                      {v.versionId !== activeVersionId && v.status !== 'revoked' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setRollbackTarget(v);
                            setRollbackReason('');
                          }}
                          title="Restaurer (crée une nouvelle version)"
                        >
                          <Icons.Rollback width={13} height={13} />
                        </button>
                      )}
                      {v.status !== 'revoked' && (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => {
                            setRevokeTarget(v);
                            setRevokeReason('');
                          }}
                          title="Révoquer la version"
                        >
                          Révoquer
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={Boolean(inspectVersion)}
        title={inspectVersion ? `Détails de la version — ${inspectVersion.revisionLabel}` : ''}
        wide
        onClose={() => setInspectVersion(null)}
        footer={
          inspectVersion && (
            <>
              <button type="button" className="btn" onClick={() => handleExport(inspectVersion)}>
                <Icons.Download width={15} height={15} />
                Exporter JSON normalisé
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setInspectVersion(null)}>
                Fermer
              </button>
            </>
          )
        }
      >
        {inspectVersion && (
          <div className="stack-16">
            <div className="kv-grid">
              <div className="kv-item">
                <div className="kv-label">ID de version</div>
                <div className="kv-value mono">{inspectVersion.versionId}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Système source</div>
                <div className="kv-value">{inspectVersion.sourceProvenance?.sourceSystemLabel}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Empreinte SHA-256</div>
                <div className="kv-value mono" style={{ fontSize: 11 }}>{inspectVersion.sourceProvenance?.fileSha256 || '—'}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Motif / note</div>
                <div className="kv-value">{inspectVersion.revisionReason || inspectVersion.revokedReason || '—'}</div>
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID entrée</th>
                    <th>Date</th>
                    <th>Chaîne</th>
                    <th>OF</th>
                    <th>Réf.</th>
                    <th>Désignation</th>
                    <th>Qté jour</th>
                    <th>Qté totale</th>
                    <th>Équipe</th>
                  </tr>
                </thead>
                <tbody>
                  {inspectVersion.entries.slice(0, 150).map((e) => (
                    <tr key={e.scheduleEntryId}>
                      <td className="mono text-subtle" style={{ fontSize: 11 }}>{e.scheduleEntryId}</td>
                      <td className="mono">{e.businessDate || '—'}</td>
                      <td>{e.productionLine || '—'}</td>
                      <td className="mono">{e.orderNumber || '—'}</td>
                      <td className="mono">{e.productReference || '—'}</td>
                      <td>{e.productDesignation || '—'}</td>
                      <td className="mono">{e.dailyScheduledQuantity ?? '—'}</td>
                      <td className="mono">{e.totalOrderQuantity ?? '—'}</td>
                      <td>{e.shift || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(revokeTarget)}
        title={revokeTarget ? `Révoquer la version — ${revokeTarget.revisionLabel}` : ''}
        onClose={() => setRevokeTarget(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setRevokeTarget(null)}>Annuler</button>
            <button type="button" className="btn btn-danger" disabled={!revokeReason.trim()} onClick={submitRevoke}>
              Confirmer la révocation
            </button>
          </>
        }
      >
        <div className="stack-12">
          <div className="banner banner-err">
            <Icons.AlertTriangle width={18} height={18} style={{ color: '#f87171', flexShrink: 0 }} />
            <div className="banner-body">
              La révocation invalide cette version dans l’historique sans la supprimer et ajoute une entrée dans le journal d’audit.
            </div>
          </div>
          <div>
            <label className="field-label">Motif de révocation (obligatoire) *</label>
            <textarea
              className="textarea"
              placeholder="Expliquez pourquoi cette version est révoquée…"
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(rollbackTarget)}
        title={rollbackTarget ? `Restaurer — ${rollbackTarget.revisionLabel}` : ''}
        onClose={() => setRollbackTarget(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setRollbackTarget(null)}>Annuler</button>
            <button type="button" className="btn btn-primary" disabled={!rollbackReason.trim()} onClick={submitRollback}>
              Créer la version restaurée
            </button>
          </>
        }
      >
        <div className="stack-12">
          <div className="banner banner-info">
            <Icons.Info width={18} height={18} style={{ color: '#60a5fa', flexShrink: 0 }} />
            <div className="banner-body">
              La restauration préserve l’immuabilité en créant une <strong>nouvelle version active</strong> copiée depuis{' '}
              <code className="mono">{rollbackTarget?.revisionLabel}</code>.
            </div>
          </div>
          <div>
            <label className="field-label">Motif de restauration (obligatoire) *</label>
            <textarea
              className="textarea"
              placeholder="Expliquez pourquoi vous restaurez cette révision précédente…"
              value={rollbackReason}
              onChange={(e) => setRollbackReason(e.target.value)}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
