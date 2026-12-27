/**
 * Read-only intake specification for authorized ALSICO QC exports.
 * Study 4 NEVER reads QC IndexedDB directly and performs NO network calls.
 * Authorized `alsico-qc-quality-export` v1.x.x JSON files are imported manually.
 */
export const QC_EXPORT_CONTRACT_EXPECTATION = Object.freeze({
  format: 'alsico-qc-quality-export',
  supportedMajorVersion: 1,
  expectedVersion: '1.0.0',
  stableEventKey: 'eventId',
  annulmentsSection: 'annulledEvents',
  status: 'manual-file-import-ready',
  connected: false,
  directIndexedDbAccess: false,
  availableFields: [
    'eventId (inspection event ID — NOT a physical garment serial)',
    'sessionId',
    'orderNumber',
    'productReference',
    'productDesignation',
    'productionLine',
    'sequence',
    'mode (firstPass | reinspection)',
    'outcome (conforme | retouche | rejete)',
    'defectIds[]',
    'locationIds[]',
    'correctionStatus (active | annulled)',
    'recordedAt (ISO 8601 UTC)',
    'eventLocalTime (HH:MM display clock)',
    'photoAttached (boolean only — never binary)',
    'annulledEvents[] (authoritative undo list)',
  ],
  excludedByDefault: [
    'photos (photoBlob / photoDataUrl / photo — hard rejected)',
    'comment (stripped on intake by default)',
    'operatorReference (stripped on intake by default)',
    'inspectorReference (stripped on intake by default)',
    'demo-seed records (always excluded)',
    'sessions[] & aggregates (ignored for counting to prevent double-counting)',
  ],
  prerequisites: [
    'ALSICO approval of exported JSON transfer policy and retention',
    'Written verification against a real pilot export from the workshop tablet',
    'Unique garment IDs required before exact piece-level disposition / backlog closure',
    'Explicit technical authorization before any automated sync or API endpoint',
  ],
});

export function getQcIntakeStatus(qcImportsCount = 0) {
  return {
    configured: true,
    liveSyncConnected: false,
    status: qcImportsCount > 0 ? 'data-imported' : 'ready-for-file-import',
    importedExportsCount: qcImportsCount,
    message:
      qcImportsCount > 0
        ? `${qcImportsCount} authorized QC export file(s) imported read-only. No live sync or direct QC IndexedDB link exists.`
        : 'Manual read-only JSON intake is ready (alsico-qc-quality-export v1.x.x). Study 4 never accesses ALSICO QC IndexedDB directly.',
  };
}
