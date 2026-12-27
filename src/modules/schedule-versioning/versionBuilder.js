import { SCHEDULE_RECORD_TYPE, SCHEDULE_SCHEMA_VERSION } from '../../config/appMetadata.js';
import { computeScheduleDiff } from './diffEngine.js';

function shortId(prefix) {
  if (globalThis.crypto?.randomUUID) {
    return `${prefix}-${globalThis.crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function computeDateRange(entries = []) {
  const dates = entries
    .map((e) => e.businessDate)
    .filter((d) => typeof d === 'string' && d.length >= 10)
    .sort();
  if (dates.length === 0) return { from: null, to: null };
  return { from: dates[0], to: dates[dates.length - 1] };
}

export function buildImmutableScheduleVersion({
  sequenceNumber,
  revisionLabel,
  revisionReason = '',
  sourceProvenance,
  mappingSnapshot,
  validationSummary,
  validationIssues = [],
  entries = [],
  previousVersion = null,
  warningsAcknowledged = false,
  actionType = 'published',
  restoredFromVersionId = null,
  createdAt = null,
}) {
  const now = createdAt || new Date().toISOString();
  const versionId = shortId('schv');

  const stampedEntries = entries.map((entry, idx) => ({
    schemaVersion: SCHEDULE_SCHEMA_VERSION,
    recordType: SCHEDULE_RECORD_TYPE,
    scheduleEntryId: entry.scheduleEntryId || `${versionId}-e${String(idx + 1).padStart(4, '0')}`,
    businessDate: entry.businessDate ?? null,
    productionLine: entry.productionLine ?? null,
    productionLineRaw: entry.productionLineRaw ?? null,
    orderNumber: entry.orderNumber ?? null,
    productReference: entry.productReference ?? null,
    productDesignation: entry.productDesignation ?? null,
    dailyScheduledQuantity: entry.dailyScheduledQuantity ?? null,
    totalOrderQuantity: entry.totalOrderQuantity ?? null,
    sequenceInDay: entry.sequenceInDay ?? null,
    shift: entry.shift ?? null,
    entryStatus: 'active',
    sourceRowNumber: entry.sourceRowNumber ?? null,
    sourceExtras: entry.sourceExtras ?? null,
  }));

  const diff = computeScheduleDiff(previousVersion?.entries || [], stampedEntries);
  const distinctOrders = new Set(stampedEntries.map((e) => e.orderNumber).filter(Boolean)).size;
  const distinctLines = new Set(stampedEntries.map((e) => e.productionLine).filter(Boolean)).size;
  const dateRange = computeDateRange(stampedEntries);

  return {
    versionId,
    sequenceNumber,
    revisionLabel: String(revisionLabel || `REV-${sequenceNumber}`).trim(),
    status: 'published', // published | superseded | revoked
    supersedesVersionId: previousVersion ? previousVersion.versionId : null,
    restoredFromVersionId,
    actionType,
    revisionReason: String(revisionReason || '').trim(),
    warningsAcknowledged: Boolean(warningsAcknowledged),
    createdAt: now,
    statusChangedAt: now,
    revokedReason: null,
    coveredDateRange: dateRange,
    sourceProvenance: {
      sourceSystem: sourceProvenance?.sourceSystem || 'manual-excel-planning',
      sourceSystemLabel: sourceProvenance?.sourceSystemLabel || 'Manual upload',
      fileName: sourceProvenance?.fileName || 'unknown',
      fileType: sourceProvenance?.fileType || 'unknown',
      sheetName: sourceProvenance?.sheetName || null,
      headerRow: sourceProvenance?.headerRow || 1,
      fileSha256: sourceProvenance?.fileSha256 || null,
      mappingProfileId: sourceProvenance?.mappingProfileId || null,
      mappingProfileName: sourceProvenance?.mappingProfileName || null,
      importedAt: now,
    },
    mappingSnapshot: mappingSnapshot ? { ...mappingSnapshot } : {},
    validationSummary: {
      ...validationSummary,
      warningsAcknowledged: Boolean(warningsAcknowledged),
    },
    validationIssues: validationIssues.slice(0, 500), // cap stored snapshot issues cleanly
    diffSummary: {
      comparedAgainstVersionId: previousVersion ? previousVersion.versionId : null,
      ...diff.summary,
    },
    recordCounts: {
      entries: stampedEntries.length,
      distinctOrders,
      distinctLines,
    },
    entries: stampedEntries,
  };
}

export function createAuditEvent({
  type,
  versionId,
  revisionLabel = null,
  relatedVersionId = null,
  reason = '',
  details = null,
  at = null,
}) {
  return {
    id: shortId('aud'),
    type, // 'version-published' | 'version-superseded' | 'version-revoked' | 'version-rolled-back' | 'export-downloaded'
    versionId,
    revisionLabel,
    relatedVersionId,
    reason: String(reason || '').trim(),
    details,
    at: at || new Date().toISOString(),
  };
}
