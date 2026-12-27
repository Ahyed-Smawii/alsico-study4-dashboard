import { APP_NAME, APP_SOURCE_ID, APP_VERSION } from './appMetadata.js';

export const INTEGRATION_STATUS = Object.freeze({
  sourceApplication: {
    id: APP_SOURCE_ID,
    name: APP_NAME,
    version: APP_VERSION,
  },
  storage: {
    id: 'local-study4-indexeddb',
    label: 'Study 4 Local IndexedDB (alsico-study4)',
    status: 'active',
    configured: true,
    note: 'Completely isolated from ALSICO QC IndexedDB. All data stays on this workstation.',
  },
  externalSync: {
    configured: false,
    status: 'not-configured',
    networkCallsEnabled: false,
    message: 'External synchronization is not configured.',
  },
  targets: Object.freeze({
    qcApp: Object.freeze({
      id: 'alsico-qc-app',
      label: 'ALSICO QC Application',
      status: 'manual-file-import',
      configured: true,
      enabled: true,
      direction: 'read-only-json-file-intake',
      contracts: {
        outbound: 'alsico-study4-schedule-export v1.0.0 (provisional)',
        inbound: 'alsico-qc-quality-export v1.0.0 (manual read-only JSON import)',
      },
      requiredConfiguration: [
        'No live sync or direct IndexedDB access exists — manual authorized file import only',
        'ALSICO approval of data-sharing policy and identifier handling',
        'Field verification against a real pilot export file',
        'Confirmation of dailyScheduledQuantity vs totalOrderQuantity mapping',
      ],
    }),
    kaizenBoard: Object.freeze({
      id: 'digital-kaizen-board',
      label: 'Digital Kaizen Board (separate existing app)',
      status: 'not-configured',
      configured: false,
      enabled: false,
      requiredConfiguration: [
        'Scope confirmation for whether Study 4 should ingest Kaizen actions',
        'Approved contract and transport',
      ],
    }),
    divatex: Object.freeze({
      id: 'divatex-erp',
      label: 'Divatex / ERP Source',
      status: 'not-authorized',
      configured: false,
      enabled: false,
      requiredConfiguration: [
        'Explicit technical, security, and management authorization from ALSICO',
        'Official approved export specification',
      ],
    }),
  }),
});

export function getTruthfulStatusSummary() {
  return {
    localOnly: true,
    networkCallsEnabled: false,
    directQcIndexedDbAccess: false,
    divatexConnected: false,
    qcExportConnected: false,
    message: 'Local workspace only — external integrations are not configured.',
  };
}
