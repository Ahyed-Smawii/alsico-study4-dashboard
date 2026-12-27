import React, { useRef, useState } from 'react';
import { Icons } from '../components/Icons.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import {
  validateQcExportPayload,
} from '../modules/qc-data-intake/index.js';
import { computeSha256Hex } from '../modules/schedule-import/index.js';
import { MAX_UPLOAD_BYTES } from '../config/appMetadata.js';

const EXCLUDED_FR = [
  'Photographies (photoBlob / photoDataUrl / photo — rejet strict)',
  'Commentaires libres (retirés par défaut à l’import)',
  'Référence opérateur (retirée par défaut à l’import)',
  'Référence inspectrice (retirée par défaut à l’import)',
  'Enregistrements demo-seed (toujours exclus)',
  'sessions[] & aggregates (ignorés pour le comptage afin d’éviter tout double comptage)',
];

const PREREQ_FR = [
  'Approbation par ALSICO de la politique de transfert et de rétention des exports JSON',
  'Vérification terrain sur un fichier export pilote réel issu d’une tablette atelier',
  'Identifiants uniques par vêtement requis pour une traçabilité pièce à pièce exacte',
  'Autorisation technique explicite avant toute synchronisation automatisée ou API',
];

export function QcDataIntakeScreen({
  qcImports = [],
  qcEvents = [],
  qcAnnulments = [],
  isDemoMode = false,
  onImportQcExport,
  onClearQcData,
  notify,
}) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [pending, setPending] = useState(null);
  const [parseError, setParseError] = useState(null);
  const [importing, setImporting] = useState(false);

  const handleFile = async (file) => {
    setParseError(null);
    setPending(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.json')) {
      setParseError('Seuls les fichiers JSON autorisés (alsico-qc-quality-export v1.x.x) sont acceptés.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setParseError(`Le fichier dépasse la taille maximale autorisée (${MAX_UPLOAD_BYTES / 1024 / 1024} Mo).`);
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const sha256 = await computeSha256Hex(buf);
      const text = new TextDecoder('utf-8').decode(buf);
      const json = JSON.parse(text);
      const validation = validateQcExportPayload(json);
      setPending({ fileName: file.name, sha256, validation });
    } catch (err) {
      setParseError(`Échec de lecture JSON : ${err.message}`);
    }
  };

  const handleCommit = async () => {
    if (!pending?.validation?.canImport) return;
    if (isDemoMode) {
      notify?.('Quittez le mode démo avant d’importer de vrais exports QC.', 'warn');
      return;
    }
    setImporting(true);
    try {
      const record = await onImportQcExport({
        fileName: pending.fileName,
        fileSha256: pending.sha256,
        validationResult: pending.validation,
      });
      notify?.(
        `${record.reconciliation.eventsAdded} nouvel(aux) événement(s) QC importé(s) ; ${record.reconciliation.duplicatesSkipped} doublon(s) ignoré(s).`,
        'ok',
      );
      setPending(null);
    } catch (err) {
      notify?.(err.message || 'Échec de l’import.', 'err');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="stack-20">
      <div className="page-header">
        <div>
          <h1 className="page-title">Import données QC (JSON en lecture seule)</h1>
          <p className="page-subtitle">
            Importez les fichiers autorisés <code className="mono">alsico-qc-quality-export v1.x.x</code> avec déduplication idempotente, gestion autoritaire des annulations et respect strict de la confidentialité.
          </p>
        </div>
        <div className="row-wrap">
          <StatusBadge tone="cyan">Import fichier prêt</StatusBadge>
          <StatusBadge tone="neutral">Accès IndexedDB QC : bloqué</StatusBadge>
        </div>
      </div>

      <div className="grid-4">
        <div className="metric-card">
          <div className="metric-label">Exports QC archivés</div>
          <div className="metric-value">{qcImports.length}</div>
          <div className="metric-foot">Traçabilité en lecture seule</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">Événements QC actifs</div>
          <div className="metric-value">{qcEvents.length}</div>
          <div className="metric-foot">Dédupliqués par eventId</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">Annulations enregistrées</div>
          <div className="metric-value">{qcAnnulments.length}</div>
          <div className="metric-foot">Réactivation définitivement bloquée</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">1er passage / réinspections</div>
          <div className="metric-value">
            {qcEvents.filter((e) => e.mode === 'firstPass').length} / {qcEvents.filter((e) => e.mode === 'reinspection').length}
          </div>
          <div className="metric-foot">Comptés séparément</div>
        </div>
      </div>

      <div className="card">
        <div
          className={`dropzone ${dragging ? 'dragging' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
          onClick={() => inputRef.current?.click()}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => { handleFile(e.target.files?.[0]); e.target.value = ''; }}
          />
          <div className="dropzone-icon"><Icons.Upload width={22} height={22} /></div>
          <div className="dropzone-title">Déposez ici un export JSON autorisé ALSICO QC</div>
          <div className="dropzone-sub">
            Contrat : <span className="mono">alsico-qc-quality-export</span> · Schéma v1.x.x · Analyse locale uniquement
          </div>
        </div>

        {parseError && (
          <div className="banner banner-err" style={{ marginTop: 14 }}>
            <Icons.AlertTriangle width={18} height={18} style={{ color: '#f87171', flexShrink: 0 }} />
            <div><div className="banner-title">Erreur de fichier</div><div className="banner-body">{parseError}</div></div>
          </div>
        )}

        {pending && (
          <div className="stack-16" style={{ marginTop: 18 }}>
            <div className="row-between">
              <div>
                <div style={{ fontWeight: 700, color: '#fff' }}>Aperçu de validation : {pending.fileName}</div>
                <div className="mono text-subtle" style={{ fontSize: 11 }}>SHA-256 : {pending.sha256.slice(0, 24)}…</div>
              </div>
              <StatusBadge tone={pending.validation.canImport ? 'ok' : 'err'}>
                {pending.validation.canImport ? 'Contrat valide — prêt à importer' : 'Bloqué par des erreurs de contrat'}
              </StatusBadge>
            </div>

            {pending.validation.summary && (
              <div className="kv-grid">
                <div className="kv-item">
                  <div className="kv-label">Version du schéma</div>
                  <div className="kv-value mono">{pending.validation.summary.schemaVersion || '—'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-label">Événements actifs valides</div>
                  <div className="kv-value mono">{pending.validation.summary.validActiveEvents}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-label">Annulations</div>
                  <div className="kv-value mono">{pending.validation.summary.annulledRecords}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-label">Exclus (demo-seed)</div>
                  <div className="kv-value mono">{pending.validation.summary.demoEventsSkipped}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-label">Couverture dates</div>
                  <div className="kv-value mono">
                    {pending.validation.summary.dateRange.from || '—'} → {pending.validation.summary.dateRange.to || '—'}
                  </div>
                </div>
              </div>
            )}

            {pending.validation.errors.length > 0 && (
              <div className="banner banner-err">
                <div className="stack-12" style={{ width: '100%' }}>
                  {pending.validation.errors.map((err, i) => (
                    <div key={i}><span className="mono">[{err.code}]</span> {err.message}</div>
                  ))}
                </div>
              </div>
            )}

            {pending.validation.warnings.length > 0 && (
              <div className="banner banner-warn">
                <div className="stack-12" style={{ width: '100%', fontSize: 12.5 }}>
                  {pending.validation.warnings.slice(0, 8).map((w, i) => (
                    <div key={i}><span className="mono">[{w.code}]</span> {w.message}</div>
                  ))}
                  {pending.validation.warnings.length > 8 && (
                    <div className="text-subtle">…et {pending.validation.warnings.length - 8} avertissement(s) supplémentaire(s).</div>
                  )}
                </div>
              </div>
            )}

            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!pending.validation.canImport || importing || isDemoMode}
                onClick={handleCommit}
              >
                {importing ? 'Import en cours…' : 'Valider et enregistrer dans Étude 4'}
              </button>
              <button type="button" className="btn" onClick={() => setPending(null)}>Annuler</button>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <div className="card-title-group">
            <span className="section-chip">Historique</span>
            <div className="card-title">Exports QC importés ({qcImports.length})</div>
          </div>
          {qcImports.length > 0 && !isDemoMode && (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => {
                if (window.confirm('Effacer tous les exports, événements et annulations QC importés localement dans Étude 4 ? Cela ne touche jamais ALSICO QC.')) {
                  onClearQcData();
                }
              }}
            >
              <Icons.Trash width={13} height={13} />
              Vider le dépôt QC local
            </button>
          )}
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Nom du fichier</th><th>Importé le</th><th>Ajoutés</th><th>Doublons ignorés</th><th>Annulations</th><th>Schéma</th></tr>
            </thead>
            <tbody>
              {qcImports.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-subtle)', padding: 20 }}>Aucun export QC importé pour le moment.</td></tr>
              ) : (
                qcImports.map((imp) => (
                  <tr key={imp.importId}>
                    <td style={{ fontWeight: 700, color: '#fff' }}>{imp.fileName}</td>
                    <td className="mono text-secondary" style={{ fontSize: 11.5 }}>{new Date(imp.importedAt).toLocaleString('fr-FR')}</td>
                    <td className="mono">{imp.reconciliation?.eventsAdded ?? imp.summary?.validActiveEvents ?? 0}</td>
                    <td className="mono">{imp.reconciliation?.duplicatesSkipped ?? 0}</td>
                    <td className="mono">{imp.reconciliation?.newAnnulmentsAdded ?? imp.summary?.annulledRecords ?? 0}</td>
                    <td className="mono">{imp.summary?.schemaVersion || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-title" style={{ marginBottom: 10 }}>Confidentialité &amp; anti-double comptage</div>
          <ul style={{ paddingLeft: 18, color: 'var(--text-secondary)', fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {EXCLUDED_FR.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
        <div className="card">
          <div className="card-title" style={{ marginBottom: 10 }}>Prérequis de gouvernance</div>
          <ul style={{ paddingLeft: 18, color: 'var(--text-secondary)', fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {PREREQ_FR.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}
