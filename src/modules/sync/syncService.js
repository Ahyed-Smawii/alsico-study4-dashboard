import { buildSyncEnvelope } from './syncContracts.js';

function simpleHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export function computePayloadHash(payload) {
  const serialized = JSON.stringify(payload ?? null);
  return simpleHash(serialized);
}

/**
 * Creates a deterministic, idempotent queue entry for hybrid synchronization.
 */
export function buildSyncQueueItem({
  entityType,
  entityKey,
  operation = 'upsert',
  localRevision = 1,
  payload = {},
  idempotencyKey = null,
  maxAttempts = 3,
  createdAt = new Date().toISOString(),
}) {
  if (!entityType || !entityKey) {
    throw new Error('entityType et entityKey sont obligatoires pour la file de synchronisation.');
  }
  const payloadHash = computePayloadHash(payload);
  const stableIdemKey =
    idempotencyKey || `${entityType}::${entityKey}::r${localRevision}::${payloadHash}`;

  return {
    queueId: `sq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    idempotencyKey: stableIdemKey,
    entityType,
    entityKey,
    operation,
    localRevision,
    payloadHash,
    payload,
    status: 'pending',
    attempts: 0,
    maxAttempts,
    lastError: null,
    conflictDetails: null,
    createdAt,
    updatedAt: createdAt,
    syncedAt: null,
  };
}

/**
 * Processes pending/retryable items in `queue` against the provided adapter.
 * Pure orchestration function — returns updated items and an auditable `syncRun`.
 *
 * Guarantees:
 * - Bounded retry with exponential backoff metadata (no infinite loop).
 * - Duplicate idempotency keys marked `duplicate-skipped` without double-counting.
 * - Conflicts marked `conflict` with remote snapshot preserved for manual review.
 * - Every run clearly marks `isSimulated`.
 */
export async function runHybridSyncBatch({
  queueItems = [],
  adapter,
  maxAttempts = 3,
  baseBackoffMs = 500,
  runId = `srun-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  startedAt = new Date().toISOString(),
  includeRetriesInSameRun = true,
}) {
  if (!adapter || typeof adapter.pushEnvelope !== 'function') {
    throw new Error('A valid sync adapter is required.');
  }

  const updatedItems = [];
  const stats = {
    considered: 0,
    synced: 0,
    duplicatesSkipped: 0,
    conflicts: 0,
    failed: 0,
    retriesExecuted: 0,
  };
  const eventLog = [];

  for (const original of queueItems) {
    if (!original) continue;
    const isEligible =
      original.status === 'pending' ||
      (original.status === 'failed' && original.attempts < (original.maxAttempts || maxAttempts));

    if (!isEligible) {
      updatedItems.push(original);
      continue;
    }

    stats.considered += 1;
    let item = { ...original };
    const limit = item.maxAttempts || maxAttempts;
    let settled = false;

    while (!settled && item.attempts < limit) {
      item.attempts += 1;
      item.status = 'syncing';
      item.updatedAt = new Date().toISOString();

      const envelope = buildSyncEnvelope({
        queueItem: item,
        runId,
        adapterMode: adapter.mode,
      });

      const res = await adapter.pushEnvelope(envelope);

      if (res.ok && res.duplicate) {
        item.status = 'duplicate-skipped';
        item.lastError = null;
        item.syncedAt = new Date().toISOString();
        stats.duplicatesSkipped += 1;
        eventLog.push({
          queueId: item.queueId,
          idempotencyKey: item.idempotencyKey,
          outcome: 'duplicate-skipped',
          attempt: item.attempts,
          code: res.code,
          message: res.message,
        });
        settled = true;
      } else if (res.ok) {
        item.status = 'synced';
        item.lastError = null;
        item.conflictDetails = null;
        item.syncedAt = new Date().toISOString();
        item.remoteRevision = res.remoteRevision ?? item.localRevision;
        stats.synced += 1;
        eventLog.push({
          queueId: item.queueId,
          idempotencyKey: item.idempotencyKey,
          outcome: 'synced',
          attempt: item.attempts,
          code: res.code,
          message: res.message,
        });
        settled = true;
      } else if (res.conflict) {
        item.status = 'conflict';
        item.lastError = res.message;
        item.conflictDetails = {
          code: res.code,
          message: res.message,
          remoteState: res.remoteState || null,
          detectedAt: new Date().toISOString(),
        };
        stats.conflicts += 1;
        eventLog.push({
          queueId: item.queueId,
          idempotencyKey: item.idempotencyKey,
          outcome: 'conflict',
          attempt: item.attempts,
          code: res.code,
          message: res.message,
        });
        settled = true;
      } else if (res.retryable && item.attempts < limit && includeRetriesInSameRun) {
        stats.retriesExecuted += 1;
        item.nextRetryDelayMs = baseBackoffMs * 2 ** (item.attempts - 1);
        item.lastError = res.message;
        eventLog.push({
          queueId: item.queueId,
          idempotencyKey: item.idempotencyKey,
          outcome: 'retry-scheduled',
          attempt: item.attempts,
          delayMs: item.nextRetryDelayMs,
          code: res.code,
          message: res.message,
        });
        // Continue loop synchronously for deterministic testability without hanging UI
      } else {
        item.status = 'failed';
        item.lastError = res.message || 'Synchronization failed.';
        item.nextRetryDelayMs = res.retryable ? baseBackoffMs * 2 ** (item.attempts - 1) : null;
        stats.failed += 1;
        eventLog.push({
          queueId: item.queueId,
          idempotencyKey: item.idempotencyKey,
          outcome: 'failed',
          attempt: item.attempts,
          code: res.code || 'ERR',
          message: item.lastError,
        });
        settled = true;
      }
    }

    updatedItems.push(item);
  }

  let runStatus = 'no-op';
  if (stats.considered > 0) {
    if (stats.failed === 0 && stats.conflicts === 0) runStatus = 'succeeded';
    else if (stats.synced > 0 || stats.duplicatesSkipped > 0) runStatus = 'partial';
    else if (stats.conflicts > 0 && stats.failed === 0) runStatus = 'conflict';
    else runStatus = 'failed';
  }

  const syncRun = {
    runId,
    adapterMode: adapter.mode,
    isSimulated: Boolean(adapter.isSimulated),
    adapterLabel: adapter.label,
    startedAt,
    finishedAt: new Date().toISOString(),
    status: runStatus,
    stats,
    eventLog,
  };

  return { updatedItems, syncRun };
}
