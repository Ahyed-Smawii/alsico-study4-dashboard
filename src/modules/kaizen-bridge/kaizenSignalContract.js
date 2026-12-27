import {
  APP_NAME,
  APP_SOURCE_ID,
  APP_VERSION,
  KAIZEN_SIGNAL_FORMAT,
  KAIZEN_SIGNAL_VERSION,
} from '../../config/appMetadata.js';

/**
 * Reference-Based Integration Model: Study 4 -> Digital Kaizen Board.
 *
 * STRICT BOUNDARY:
 * - Study 4 detects, quantifies, and explains economic/operational signals.
 * - Digital Kaizen Board owns root-cause analysis (5 Whys, Ishikawa), corrective
 *   actions, Kanban, and PDCA.
 * - No live DB link or duplicated Kaizen workflow exists here.
 */
export const KAIZEN_HANDOFF_STATUSES = Object.freeze([
  'pending-handoff',
  'exported-json',
  'acknowledged-external',
]);

export function buildKaizenSignalReference({ alert, ownerNote = '', createdBy = 'Superviseur / Analyste Study 4' }) {
  if (!alert || !alert.id) {
    throw new Error('Une alerte Study 4 valide est requise pour créer une référence Kaizen.');
  }

  const now = new Date().toISOString();
  const refId = `kzref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    referenceId: refId,
    format: KAIZEN_SIGNAL_FORMAT,
    schemaVersion: KAIZEN_SIGNAL_VERSION,
    alertId: alert.id,
    alertType: alert.type || 'operational-anomaly',
    title: alert.title,
    affectedEntity: alert.affectedEntity,
    entityScope: alert.entityScope || 'unknown',
    measurement: alert.measurement,
    baseline: alert.baseline,
    magnitude: alert.magnitude,
    severity: alert.severity || 'info',
    confidence: alert.confidence || 'Medium',
    detectionDate: alert.detectionDate || now.slice(0, 10),
    suggestedInvestigation: alert.suggestedInvestigation || '',
    ownerNote: String(ownerNote || '').trim(),
    createdBy,
    createdAt: now,
    handoffStatus: 'pending-handoff',
    externalKaizenId: null,
    boundaryRule:
      'Study 4 fournit uniquement le signal référencé. L’investigation (5 Pourquoi, Ishikawa, PDCA, actions correctives) reste gérée exclusivement dans Digital Kaizen Board.',
  };
}

export function buildKaizenExportBundle(references = []) {
  return {
    format: KAIZEN_SIGNAL_FORMAT,
    schemaVersion: KAIZEN_SIGNAL_VERSION,
    exportedAt: new Date().toISOString(),
    sourceApplication: {
      id: APP_SOURCE_ID,
      name: APP_NAME,
      version: APP_VERSION,
    },
    targetApplication: 'digital-kaizen-board',
    ownershipRule:
      'Transmission en lecture seule par référence. Study 4 ne modifie ni la base ni le workflow de Digital Kaizen Board.',
    count: references.length,
    signals: references,
  };
}
