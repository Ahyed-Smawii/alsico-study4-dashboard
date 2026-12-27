import { STUDY4_DB_NAME, STUDY4_DB_VERSION } from '../config/appMetadata.js';

export const STORES = Object.freeze({
  META: 'meta',
  VERSIONS: 'versions',
  AUDIT_LOG: 'auditLog',
  MAPPING_PROFILES: 'mappingProfiles',
  // Schema v2 — Quality Economics, Rework & QC Read-Only Intake
  QC_IMPORTS: 'qcImports',
  QC_EVENTS: 'qcEvents',
  QC_ANNULMENTS: 'qcAnnulments',
  COST_ASSUMPTIONS: 'costAssumptions',
  LABOR_CAPACITY: 'laborCapacity',
  PRODUCT_METADATA: 'productMetadata',
  EXTERNAL_COSTS: 'externalCosts',
  // Schema v3 — Hybrid Synchronization, Optimization Decisions & Kaizen References
  SYNC_QUEUE: 'syncQueue',
  SYNC_RUNS: 'syncRuns',
  OPTIMIZATION_DECISIONS: 'optimizationDecisions',
  KAIZEN_REFERENCES: 'kaizenReferences',
});

export function applySchemaMigrations(db, oldVersion, _newVersion, transaction) {
  if (oldVersion < 1) {
    if (!db.objectStoreNames.contains(STORES.META)) {
      db.createObjectStore(STORES.META, { keyPath: 'key' });
    }
    if (!db.objectStoreNames.contains(STORES.VERSIONS)) {
      const versions = db.createObjectStore(STORES.VERSIONS, { keyPath: 'versionId' });
      versions.createIndex('by_sequence', 'sequenceNumber', { unique: true });
      versions.createIndex('by_status', 'status', { unique: false });
      versions.createIndex('by_created', 'createdAt', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORES.AUDIT_LOG)) {
      const audit = db.createObjectStore(STORES.AUDIT_LOG, { keyPath: 'id' });
      audit.createIndex('by_version', 'versionId', { unique: false });
      audit.createIndex('by_at', 'at', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORES.MAPPING_PROFILES)) {
      const profiles = db.createObjectStore(STORES.MAPPING_PROFILES, { keyPath: 'id' });
      profiles.createIndex('by_source', 'sourceSystem', { unique: false });
    }
  }

  if (oldVersion < 2) {
    if (!db.objectStoreNames.contains(STORES.QC_IMPORTS)) {
      const imports = db.createObjectStore(STORES.QC_IMPORTS, { keyPath: 'importId' });
      imports.createIndex('by_importedAt', 'importedAt', { unique: false });
      imports.createIndex('by_sha256', 'fileSha256', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORES.QC_EVENTS)) {
      const events = db.createObjectStore(STORES.QC_EVENTS, { keyPath: 'eventId' });
      events.createIndex('by_recordedAt', 'recordedAt', { unique: false });
      events.createIndex('by_order', 'orderNumber', { unique: false });
      events.createIndex('by_line', 'productionLine', { unique: false });
      events.createIndex('by_product', 'productReference', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORES.QC_ANNULMENTS)) {
      const ann = db.createObjectStore(STORES.QC_ANNULMENTS, { keyPath: 'eventId' });
      ann.createIndex('by_annulledAt', 'annulledAt', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORES.COST_ASSUMPTIONS)) {
      const costs = db.createObjectStore(STORES.COST_ASSUMPTIONS, { keyPath: 'id' });
      costs.createIndex('by_key', 'parameterKey', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORES.LABOR_CAPACITY)) {
      const cap = db.createObjectStore(STORES.LABOR_CAPACITY, { keyPath: 'id' });
      cap.createIndex('by_period', 'period', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORES.PRODUCT_METADATA)) {
      db.createObjectStore(STORES.PRODUCT_METADATA, { keyPath: 'productReference' });
    }
    if (!db.objectStoreNames.contains(STORES.EXTERNAL_COSTS)) {
      const ext = db.createObjectStore(STORES.EXTERNAL_COSTS, { keyPath: 'id' });
      ext.createIndex('by_period', 'period', { unique: false });
    }
  }

  if (oldVersion < 3) {
    if (!db.objectStoreNames.contains(STORES.SYNC_QUEUE)) {
      const sq = db.createObjectStore(STORES.SYNC_QUEUE, { keyPath: 'queueId' });
      sq.createIndex('by_status', 'status', { unique: false });
      sq.createIndex('by_idempotency', 'idempotencyKey', { unique: true });
      sq.createIndex('by_entity', 'entityKey', { unique: false });
      sq.createIndex('by_createdAt', 'createdAt', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORES.SYNC_RUNS)) {
      const sr = db.createObjectStore(STORES.SYNC_RUNS, { keyPath: 'runId' });
      sr.createIndex('by_startedAt', 'startedAt', { unique: false });
      sr.createIndex('by_status', 'status', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORES.OPTIMIZATION_DECISIONS)) {
      const od = db.createObjectStore(STORES.OPTIMIZATION_DECISIONS, { keyPath: 'decisionId' });
      od.createIndex('by_createdAt', 'createdAt', { unique: false });
      od.createIndex('by_status', 'status', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORES.KAIZEN_REFERENCES)) {
      const kr = db.createObjectStore(STORES.KAIZEN_REFERENCES, { keyPath: 'referenceId' });
      kr.createIndex('by_alertId', 'alertId', { unique: false });
      kr.createIndex('by_status', 'handoffStatus', { unique: false });
    }
  }

  transaction.objectStore(STORES.META).put({
    key: 'schema',
    value: {
      database: STUDY4_DB_NAME,
      version: STUDY4_DB_VERSION,
      upgradedAt: new Date().toISOString(),
    },
  });
}
