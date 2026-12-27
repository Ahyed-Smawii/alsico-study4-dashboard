import {
  APP_NAME,
  APP_SOURCE_ID,
  APP_VERSION,
  SCHEDULE_CONTRACT_VERSION,
  SCHEDULE_EXPORT_FORMAT,
  SCHEDULE_SCHEMA_VERSION,
} from '../../config/appMetadata.js';

function createExportId() {
  if (globalThis.crypto?.randomUUID) {
    return `schexp-${globalThis.crypto.randomUUID().slice(0, 12)}`;
  }
  return `schexp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Builds the versioned normalized schedule JSON export (`alsico-study4-schedule-export` v1.0.0).
 * Pure function: produces read-only output aligned with ALSICO QC's integration contract philosophy.
 * Never mixes dailyScheduledQuantity and totalOrderQuantity.
 */
export function buildScheduleExport(version, options = {}) {
  if (!version || !Array.isArray(version.entries)) {
    throw new Error('Cannot build schedule export: invalid schedule version object.');
  }

  const filterDate = options.businessDate || null;
  const filterLine = options.productionLine || null;

  const filteredEntries = version.entries.filter((entry) => {
    if (filterDate && entry.businessDate !== filterDate) return false;
    if (filterLine && entry.productionLine !== filterLine) return false;
    return true;
  });

  const distinctOrders = new Set(filteredEntries.map((e) => e.orderNumber).filter(Boolean)).size;
  const distinctLines = new Set(filteredEntries.map((e) => e.productionLine).filter(Boolean)).size;
  const exportedAt = options.exportedAt || new Date().toISOString();

  return {
    format: SCHEDULE_EXPORT_FORMAT,
    schemaVersion: SCHEDULE_SCHEMA_VERSION,
    contractVersion: SCHEDULE_CONTRACT_VERSION,
    contractStatus: 'provisional-pending-alsico-signoff',
    exportId: options.exportId || createExportId(),
    exportedAt,
    sourceApplication: {
      id: APP_SOURCE_ID,
      name: APP_NAME,
      version: APP_VERSION,
    },
    dataOwnership: {
      owner: 'Alsico — Production Planning / Study 4',
      sourceOfTruth: 'Immutable validated schedule version stored inside ALSICO Study 4 Dashboard',
      rule: 'Read-only derived export. Consumers must never write directly to Study 4 storage or ALSICO QC IndexedDB.',
    },
    exportPermissions: {
      localExport: 'authorized on this workstation',
      externalTransfer: 'requires ALSICO-approved data-sharing policy and transport mechanism',
      externalSynchronization: 'not-configured — no network transport exists in this version',
    },
    scope: {
      businessDate: filterDate,
      productionLine: filterLine,
      fullVersion: !filterDate && !filterLine,
    },
    scheduleVersion: {
      versionId: version.versionId,
      revisionLabel: version.revisionLabel,
      sequenceNumber: version.sequenceNumber,
      status: version.status,
      supersedesVersionId: version.supersedesVersionId || null,
      restoredFromVersionId: version.restoredFromVersionId || null,
      revisionReason: version.revisionReason || '',
      coveredDateRange: version.coveredDateRange || { from: null, to: null },
      createdAt: version.createdAt,
    },
    sourceProvenance: {
      ...version.sourceProvenance,
    },
    idempotency: {
      stableVersionKey: 'versionId',
      stableEntryKey: 'scheduleEntryId',
      compositeBusinessKey: [
        'businessDate',
        'productionLine',
        'orderNumber',
        'shift',
        'sequenceInDay',
      ],
      rule: 'Deduplicate versions by versionId and rows by scheduleEntryId. Never apply a revoked or superseded version over a newer active version.',
    },
    validationSummary: {
      ...version.validationSummary,
    },
    diffSummary: {
      ...version.diffSummary,
    },
    recordCounts: {
      entries: filteredEntries.length,
      distinctOrders,
      distinctLines,
    },
    quantityMappingNotice:
      'dailyScheduledQuantity and totalOrderQuantity are intentionally kept separate until ALSICO confirms which field maps to QC orders.quantitePlanifiee.',
    entries: filteredEntries.map((entry) => ({
      schemaVersion: SCHEDULE_SCHEMA_VERSION,
      recordType: 'production-schedule-entry',
      scheduleEntryId: entry.scheduleEntryId,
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
      entryStatus: entry.entryStatus || 'active',
      sourceRowNumber: entry.sourceRowNumber ?? null,
      sourceExtras: entry.sourceExtras ?? null,
    })),
  };
}
