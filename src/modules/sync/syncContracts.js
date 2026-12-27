import {
  APP_NAME,
  APP_SOURCE_ID,
  APP_VERSION,
  SYNC_CONTRACT_VERSION,
  SYNC_ENVELOPE_FORMAT,
} from '../../config/appMetadata.js';

export const SYNC_ENTITY_TYPES = Object.freeze([
  'schedule-version',
  'qc-export-summary',
  'cost-assumption',
  'labor-capacity',
  'optimization-decision',
  'kaizen-signal-reference',
]);

export const SYNC_QUEUE_STATUSES = Object.freeze([
  'pending',
  'syncing',
  'synced',
  'duplicate-skipped',
  'conflict',
  'failed',
]);

export const SYNC_API_CONTRACT = Object.freeze({
  format: SYNC_ENVELOPE_FORMAT,
  contractVersion: SYNC_CONTRACT_VERSION,
  sourceApplication: {
    id: APP_SOURCE_ID,
    name: APP_NAME,
    version: APP_VERSION,
  },
  mode: 'hybrid-offline-first',
  liveEndpointConfigured: false,
  endpointsSpec: Object.freeze({
    push: 'POST <AUTHORIZED_BASE_URL>/api/v1/study4/sync/envelope (NOT CONFIGURED)',
    pullStatus: 'GET <AUTHORIZED_BASE_URL>/api/v1/study4/sync/status?since=<ISO> (NOT CONFIGURED)',
    conflictAck: 'POST <AUTHORIZED_BASE_URL>/api/v1/study4/sync/conflicts/<id>/resolve (NOT CONFIGURED)',
  }),
  guarantees: [
    'Idempotency key required on every envelope item (idempotencyKey).',
    'Server never overwrites a newer revision silently — revision mismatch returns HTTP 409 conflict.',
    'Transient network/5xx errors trigger bounded retry with exponential backoff.',
    'No direct cross-app IndexedDB access (QC Mobile and Digital Kaizen remain isolated).',
    'No live Divatex connection exists without explicit ALSICO technical authorization.',
  ],
});

export function buildSyncEnvelope({
  queueItem,
  runId,
  adapterMode = 'simulated-test-adapter',
}) {
  return {
    format: SYNC_ENVELOPE_FORMAT,
    contractVersion: SYNC_CONTRACT_VERSION,
    runId,
    adapterMode,
    isSimulated: adapterMode !== 'authorized-http-api',
    sentAt: new Date().toISOString(),
    sourceApplication: SYNC_API_CONTRACT.sourceApplication,
    item: {
      queueId: queueItem.queueId,
      idempotencyKey: queueItem.idempotencyKey,
      entityType: queueItem.entityType,
      entityKey: queueItem.entityKey,
      operation: queueItem.operation || 'upsert',
      localRevision: queueItem.localRevision ?? 1,
      payloadHash: queueItem.payloadHash || null,
      payload: queueItem.payload,
      createdAt: queueItem.createdAt,
    },
  };
}
