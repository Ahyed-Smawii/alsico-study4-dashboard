export const APP_SOURCE_ID = 'alsico-study4-dashboard';
export const APP_NAME = 'ALSICO Study 4 — Quality Economics & Rework Intelligence';
export const APP_SUBTITLE_FR = "Système intelligent d'analyse économique de la non-qualité et d'aide à la décision industrielle";
export const APP_VERSION = '0.2.0';
export const APP_STAGE = 'development-phase';

export const SCHEDULE_EXPORT_FORMAT = 'alsico-study4-schedule-export';
export const SCHEDULE_SCHEMA_VERSION = '1.0.0';
export const SCHEDULE_CONTRACT_VERSION = '1.0.0';
export const SCHEDULE_RECORD_TYPE = 'production-schedule-entry';

export const QC_EXPORT_FORMAT = 'alsico-qc-quality-export';
export const QC_EXPORT_SUPPORTED_MAJOR = 1;
export const QC_EVENT_RECORD_TYPE = 'quality-inspection-event';
export const QC_SESSION_RECORD_TYPE = 'quality-inspection-session';
export const QC_ANNULMENT_RECORD_TYPE = 'quality-inspection-annulment';

export const STUDY4_DB_NAME = 'alsico-study4';
export const STUDY4_DB_VERSION = 3;

export const SYNC_ENVELOPE_FORMAT = 'alsico-study4-sync-envelope';
export const SYNC_CONTRACT_VERSION = '1.0.0';
export const KAIZEN_SIGNAL_FORMAT = 'alsico-study4-kaizen-signal-export';
export const KAIZEN_SIGNAL_VERSION = '1.0.0';
export const OPTIMIZATION_DECISION_FORMAT = 'alsico-study4-optimization-decision';
export const OPTIMIZATION_CONTRACT_VERSION = '1.0.0';

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB client-side guard
export const APPROVED_EXTENSIONS = Object.freeze(['.csv', '.xlsx', '.xls']);
export const APPROVED_QC_EXTENSIONS = Object.freeze(['.json']);

export const DATA_BADGES = Object.freeze({
  DEMO: 'DONNÉES DE DÉMONSTRATION — FICTIVES',
  ESTIMATION: 'ESTIMATION — FONDÉE SUR DES HYPOTHÈSES CONFIGURABLES',
  SIMULATION: 'SIMULATION — PRÉVISION NON VALIDÉE EN PRODUCTION',
});

/**
 * Compatibility constraints observed in the separate ALSICO QC app (orderRepository.js v1.6.0).
 * Study 4 does NOT connect to QC; these limits only flag potential future incompatibility.
 */
export const QC_COMPATIBILITY_LIMITS = Object.freeze({
  orderNumberMaxLength: 40,
  productReferenceMaxLength: 60,
  productDesignationMaxLength: 120,
  productionLineMaxLength: 60,
  quantityMin: 1,
  quantityMax: 100000,
});
