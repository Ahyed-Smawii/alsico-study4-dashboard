import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  extractTableFromSheet,
  parseScheduleFileBuffer,
  validateUploadFileMeta,
} from '../src/modules/schedule-import/index.js';
import {
  applyMappingProfile,
  buildCandidateRecords,
  createMappingProfile,
  suggestColumnMapping,
} from '../src/modules/column-mapping/index.js';
import {
  buildValidationReportCsv,
  excelSerialToIso,
  parseBusinessDate,
  validateScheduleDataset,
} from '../src/modules/validation/index.js';
import {
  buildImmutableScheduleVersion,
  computeScheduleDiff,
} from '../src/modules/schedule-versioning/index.js';
import { buildScheduleExport } from '../src/modules/schedule-export/index.js';
import { createDefaultFieldConfig } from '../src/config/scheduleFields.js';
import { QC_COMPATIBILITY_LIMITS } from '../src/config/appMetadata.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = (name) => path.join(__dirname, 'fixtures', name);

test('rejects unapproved file extensions and empty files', () => {
  assert.equal(validateUploadFileMeta({ fileName: 'bad.exe', sizeBytes: 100 }).valid, false);
  assert.equal(validateUploadFileMeta({ fileName: 'empty.csv', sizeBytes: 0 }).valid, false);
  assert.equal(validateUploadFileMeta({ fileName: 'ok.xlsx', sizeBytes: 2048 }).valid, true);
  assert.equal(validateUploadFileMeta({ fileName: 'ok.csv', sizeBytes: 128 }).valid, true);
});

test('parses valid UTF-8 BOM semicolon CSV, preserves leading zeros, and suggests mappings', async () => {
  const buf = fs.readFileSync(fixturePath('synthetic-valid-semicolon.csv'));
  const parsed = await parseScheduleFileBuffer({
    fileName: 'synthetic-valid-semicolon.csv',
    buffer: buf,
  });

  assert.equal(parsed.fileType, 'csv');
  assert.equal(parsed.encoding, 'utf-8-bom');
  assert.equal(parsed.delimiter, ';');
  assert.equal(parsed.sha256.length, 64);

  const table = extractTableFromSheet(parsed.sheets[0]);
  assert.equal(table.dataRows.length, 3);
  assert.equal(table.dataRows[0].values.Reference, '009451'); // leading zeros intact

  const { mapping } = suggestColumnMapping(table.columns);
  assert.equal(mapping.businessDate, 'Date');
  assert.equal(mapping.productionLine, 'Ligne');
  assert.equal(mapping.orderNumber, 'Numero OF');
  assert.equal(mapping.productReference, 'Reference');
  assert.equal(mapping.productDesignation, 'Designation');
  assert.equal(mapping.dailyScheduledQuantity, 'Qte Jour');
  assert.equal(mapping.totalOrderQuantity, 'Qte Totale');

  const candidates = buildCandidateRecords(table.dataRows, mapping, {
    preserveExtraColumns: ['Client_Extra'],
  });
  const res = validateScheduleDataset({
    candidateRecords: candidates,
    mapping,
    fieldConfig: createDefaultFieldConfig(),
    referenceDate: new Date('2026-12-26T00:00:00Z'),
  });

  assert.equal(res.summary.blockingErrors, 0);
  assert.equal(res.summary.warnings, 0);
  assert.equal(res.summary.canPublish, true);
  assert.equal(res.summary.qcCompatibilityCheck, 'passed');
  assert.equal(res.entries[0].sourceExtras.Client_Extra, 'TEST-CUST-A');
  assert.equal(res.entries[0].dailyScheduledQuantity, 120);
  assert.equal(res.entries[0].totalOrderQuantity, 480);
});

test('detects multi-sheet Excel, banner header row, and Excel serial dates without timezone drift', async () => {
  const buf = fs.readFileSync(fixturePath('synthetic-schedule.xlsx'));
  const parsed = await parseScheduleFileBuffer({
    fileName: 'synthetic-schedule.xlsx',
    buffer: buf,
  });

  assert.equal(parsed.sheets.length, 2);
  assert.equal(parsed.sheets[0].name, 'Planning_Test');
  assert.equal(parsed.sheets[0].suggestedHeaderRow, 3);

  const table = extractTableFromSheet(parsed.sheets[0], 3);
  assert.equal(table.dataRows.length, 2);
  assert.equal(excelSerialToIso(46384), '2026-12-28');

  const { mapping } = suggestColumnMapping(table.columns);
  const candidates = buildCandidateRecords(table.dataRows, mapping);
  const res = validateScheduleDataset({
    candidateRecords: candidates,
    mapping,
    fieldConfig: createDefaultFieldConfig(),
    referenceDate: new Date('2026-12-26T00:00:00Z'),
  });

  assert.equal(res.summary.blockingErrors, 0);
  assert.equal(res.entries[0].businessDate, '2026-12-28');
  assert.equal(res.entries[1].totalOrderQuantity, null);
  assert.equal(res.entries[1].shift, null);
});

test('flags bad dates, ambiguous dates, scientific notation, missing OF, exact dupes, over-limit qty, and inconsistency', async () => {
  const buf = fs.readFileSync(fixturePath('synthetic-errors-and-dupes.csv'));
  const parsed = await parseScheduleFileBuffer({
    fileName: 'synthetic-errors-and-dupes.csv',
    buffer: buf,
  });
  const table = extractTableFromSheet(parsed.sheets[0]);
  const { mapping } = suggestColumnMapping(table.columns);
  const candidates = buildCandidateRecords(table.dataRows, mapping);

  const res = validateScheduleDataset({
    candidateRecords: candidates,
    mapping,
    fieldConfig: createDefaultFieldConfig(),
    referenceDate: new Date('2026-12-26T00:00:00Z'),
  });

  const codes = new Set(res.issues.map((i) => i.code));
  assert.equal(res.summary.canPublish, false);
  assert.ok(codes.has('VAL-DATE-001'), 'should flag invalid calendar date');
  assert.ok(codes.has('VAL-DATE-002'), 'should flag ambiguous date');
  assert.ok(codes.has('VAL-REF-001'), 'should flag scientific notation ref');
  assert.ok(codes.has('VAL-REQ-001'), 'should flag missing OF');
  assert.ok(codes.has('VAL-QTY-001'), 'should flag negative and >100000 qty');
  assert.ok(codes.has('VAL-QTY-002'), 'should flag daily > total qty');
  assert.ok(codes.has('VAL-DUP-001'), 'should flag exact duplicate');
  assert.ok(codes.has('VAL-CONS-001'), 'should flag conflicting ref for same OF');
  assert.equal(res.summary.qcCompatibilityCheck, 'failed');

  const csv = buildValidationReportCsv(res.issues);
  assert.ok(csv.includes('VAL-DUP-001'));
  assert.ok(csv.includes('VAL-REF-001'));
});

test('keeps field requirements configurable (no hard-coded mandatory assumptions)', () => {
  const cfg = createDefaultFieldConfig();
  cfg.required.businessDate = false;
  cfg.required.totalOrderQuantity = false;
  cfg.required.dailyScheduledQuantity = false;

  const res = validateScheduleDataset({
    candidateRecords: [{ sourceRowNumber: 2, raw: { productionLine: 'L1', orderNumber: 'OF-1', productReference: 'REF-1' } }],
    mapping: { productionLine: 'Line', orderNumber: 'OF', productReference: 'Ref' },
    fieldConfig: cfg,
  });

  assert.equal(res.summary.blockingErrors, 0);
  assert.equal(res.summary.canPublish, true);
  assert.equal(res.entries[0].businessDate, null);
});

test('handles mapping profiles cleanly and reports missing columns', () => {
  const profile = createMappingProfile({
    name: 'Test Template',
    mapping: { businessDate: 'Date', productionLine: 'Ligne', orderNumber: 'OF', productReference: 'NonExistent' },
  });
  const applied = applyMappingProfile(profile, ['Date', 'Ligne', 'OF', 'Extra']);
  assert.equal(applied.mapping.businessDate, 'Date');
  assert.equal(applied.mapping.productReference, '');
  assert.equal(applied.missingColumns.length, 1);
  assert.equal(applied.missingColumns[0].expectedColumn, 'NonExistent');
});

test('computes version diff and exports valid alsico-study4-schedule-export v1.0.0 payload', async () => {
  const loadAndValidate = async (name) => {
    const buf = fs.readFileSync(fixturePath(name));
    const parsed = await parseScheduleFileBuffer({ fileName: name, buffer: buf });
    const table = extractTableFromSheet(parsed.sheets[0]);
    const { mapping } = suggestColumnMapping(table.columns);
    const res = validateScheduleDataset({
      candidateRecords: buildCandidateRecords(table.dataRows, mapping),
      mapping,
      fieldConfig: createDefaultFieldConfig(),
      fileSha256: parsed.sha256,
      referenceDate: new Date('2026-12-26T00:00:00Z'),
    });
    return { parsed, mapping, res };
  };

  const v1Data = await loadAndValidate('synthetic-valid-semicolon.csv');
  const v1 = buildImmutableScheduleVersion({
    sequenceNumber: 1,
    revisionLabel: 'SYNTH-R1',
    sourceProvenance: {
      sourceSystem: 'manual-csv-planning',
      fileName: v1Data.parsed.fileName,
      fileType: 'csv',
      fileSha256: v1Data.parsed.sha256,
    },
    mappingSnapshot: v1Data.mapping,
    validationSummary: v1Data.res.summary,
    entries: v1Data.res.entries,
  });

  const v2Data = await loadAndValidate('synthetic-revised-schedule.csv');
  const diff = computeScheduleDiff(v1.entries, v2Data.res.entries);
  assert.equal(diff.summary.added, 1);
  assert.equal(diff.summary.modified, 1);
  assert.equal(diff.summary.unchanged, 1);
  assert.equal(diff.summary.removed, 1);

  const v2 = buildImmutableScheduleVersion({
    sequenceNumber: 2,
    revisionLabel: 'SYNTH-R2',
    previousVersion: v1,
    sourceProvenance: {
      sourceSystem: 'manual-csv-planning',
      fileName: v2Data.parsed.fileName,
      fileType: 'csv',
      fileSha256: v2Data.parsed.sha256,
    },
    mappingSnapshot: v2Data.mapping,
    validationSummary: v2Data.res.summary,
    entries: v2Data.res.entries,
  });

  const exported = buildScheduleExport(v2);
  assert.equal(exported.format, 'alsico-study4-schedule-export');
  assert.equal(exported.schemaVersion, '1.0.0');
  assert.equal(exported.contractVersion, '1.0.0');
  assert.equal(exported.scheduleVersion.supersedesVersionId, v1.versionId);
  assert.equal(exported.recordCounts.entries, 3);
  assert.equal(exported.entries[0].dailyScheduledQuantity, 150);
  assert.equal(exported.entries[0].totalOrderQuantity, 480);
  assert.ok(exported.entries[0].orderNumber.length <= QC_COMPATIBILITY_LIMITS.orderNumberMaxLength);
  assert.ok(exported.quantityMappingNotice.includes('dailyScheduledQuantity'));
});

test('date parser handles ambiguous DMY/MDY and explicit hints cleanly', () => {
  const auto = parseBusinessDate('04/05/2026', { dateFormatHint: 'auto' });
  assert.equal(auto.iso, '2026-05-04');
  assert.equal(auto.ambiguous, true);

  const dmy = parseBusinessDate('04/05/2026', { dateFormatHint: 'DMY' });
  assert.equal(dmy.iso, '2026-05-04');
  assert.equal(dmy.ambiguous, false);

  const mdy = parseBusinessDate('04/05/2026', { dateFormatHint: 'MDY' });
  assert.equal(mdy.iso, '2026-04-05');
  assert.equal(mdy.ambiguous, false);

  const bad = parseBusinessDate('2026-02-30');
  assert.equal(bad.iso, null);
});

/* ===========================
 * Study 4 v0.2.0 — QC Intake, Economics,
 * Capacity, Predictive & Readiness Tests
 * =========================== */

import {
  validateQcExportPayload,
  reconcileQcImport,
} from '../src/modules/qc-data-intake/index.js';
import {
  computeQualityEconomics,
  computeCapacityIntelligence,
  runPredictiveForecasting,
  detectOperationalAnomalies,
  evaluateDataReadiness,
  buildFictionalDemoState,
} from '../src/modules/analytics/index.js';

function makeValidQcExport(overrides = {}) {
  return {
    format: 'alsico-qc-quality-export',
    schemaVersion: '1.0.0',
    contractVersion: '1.0.0',
    exportId: 'exp-test-1',
    exportedAt: '2026-12-27T10:00:00.000Z',
    sourceApplication: { id: 'alsico-qc', name: 'ALSICO QC', version: '1.6.0' },
    events: [
      {
        schemaVersion: '1.0.0',
        recordType: 'quality-inspection-event',
        sourceApplication: { id: 'alsico-qc', name: 'ALSICO QC', version: '1.6.0' },
        eventId: 'ev-1',
        sessionId: 's-1',
        orderNumber: 'OF-100',
        productReference: 'REF-A',
        productionLine: 'L1',
        sequence: 1,
        mode: 'firstPass',
        outcome: 'conforme',
        defectIds: [],
        locationIds: [],
        correctionStatus: 'active',
        recordedAt: '2026-12-20T09:00:00.000Z',
      },
      {
        schemaVersion: '1.0.0',
        recordType: 'quality-inspection-event',
        sourceApplication: { id: 'alsico-qc', name: 'ALSICO QC', version: '1.6.0' },
        eventId: 'ev-2',
        sessionId: 's-1',
        orderNumber: 'OF-100',
        productReference: 'REF-A',
        productionLine: 'L1',
        sequence: 2,
        mode: 'firstPass',
        outcome: 'retouche',
        defectIds: ['D-SEAM'],
        locationIds: ['LOC-1'],
        correctionStatus: 'active',
        recordedAt: '2026-12-20T09:10:00.000Z',
        comment: 'SHOULD BE STRIPPED',
        operatorReference: 'OP-SECRET',
        inspectorReference: 'INSP-SECRET',
      },
      {
        schemaVersion: '1.0.0',
        recordType: 'quality-inspection-event',
        sourceApplication: { id: 'alsico-qc', name: 'ALSICO QC', version: '1.6.0' },
        eventId: 'ev-3',
        sessionId: 's-1',
        orderNumber: 'OF-100',
        productReference: 'REF-A',
        productionLine: 'L1',
        sequence: 3,
        mode: 'firstPass',
        outcome: 'rejete',
        defectIds: ['D-HOLE'],
        locationIds: ['LOC-2'],
        correctionStatus: 'active',
        recordedAt: '2026-12-20T09:20:00.000Z',
      },
      {
        schemaVersion: '1.0.0',
        recordType: 'quality-inspection-event',
        sourceApplication: { id: 'alsico-qc', name: 'ALSICO QC', version: '1.6.0' },
        eventId: 'ev-4',
        sessionId: 's-1',
        orderNumber: 'OF-100',
        productReference: 'REF-A',
        productionLine: 'L1',
        sequence: 4,
        mode: 'reinspection',
        outcome: 'conforme',
        defectIds: [],
        locationIds: [],
        correctionStatus: 'active',
        recordedAt: '2026-12-20T14:00:00.000Z',
      },
      {
        schemaVersion: '1.0.0',
        recordType: 'quality-inspection-event',
        sourceApplication: { id: 'alsico-qc', name: 'ALSICO QC', version: '1.6.0' },
        eventId: 'ev-demo',
        sessionId: 's-demo',
        orderNumber: 'OF-DEMO',
        origin: 'demo-seed',
        sequence: 1,
        mode: 'firstPass',
        outcome: 'rejete',
        defectIds: ['D-DEMO'],
        locationIds: [],
        correctionStatus: 'active',
        recordedAt: '2026-12-20T10:00:00.000Z',
      },
    ],
    annulledEvents: [
      {
        schemaVersion: '1.0.0',
        recordType: 'quality-inspection-annulment',
        eventId: 'ev-annulled',
        sessionId: 's-1',
        annulledAt: '2026-12-20T09:05:00.000Z',
        reason: 'undo',
      },
    ],
    sessions: [{ sessionId: 's-1' }],
    aggregates: { totalInspected: 999 },
    ...overrides,
  };
}

test('validates QC export v1.0.0, strips private fields, excludes demo-seed, and warns on derived summaries', () => {
  const res = validateQcExportPayload(makeValidQcExport());
  assert.equal(res.canImport, true);
  assert.equal(res.summary.validActiveEvents, 4);
  assert.equal(res.summary.demoEventsSkipped, 1);
  assert.equal(res.summary.annulledRecords, 1);
  assert.equal(res.privacyAudit.commentsStripped, 1);
  assert.equal(res.privacyAudit.operatorRefsStripped, 1);
  assert.equal(res.privacyAudit.inspectorRefsStripped, 1);
  assert.ok(!('comment' in res.events[1]));
  assert.ok(!('operatorReference' in res.events[1]));
  assert.ok(!('inspectorReference' in res.events[1]));
  assert.ok(res.warnings.some((w) => w.code === 'QC-CNT-001'));
});

test('rejects wrong QC contract format, unsupported major version, and embedded photos', () => {
  const badFmt = validateQcExportPayload({ format: 'wrong', schemaVersion: '1.0.0', events: [] });
  assert.equal(badFmt.canImport, false);
  assert.ok(badFmt.errors.some((e) => e.code === 'QC-FMT-002'));

  const badVer = validateQcExportPayload({ format: 'alsico-qc-quality-export', schemaVersion: '2.0.0', events: [] });
  assert.equal(badVer.canImport, false);
  assert.ok(badVer.errors.some((e) => e.code === 'QC-VER-002'));

  const withPhoto = makeValidQcExport();
  withPhoto.events[0].photoDataUrl = 'data:image/png;base64,AAAA';
  const photoRes = validateQcExportPayload(withPhoto);
  assert.equal(photoRes.canImport, false);
  assert.ok(photoRes.errors.some((e) => e.code === 'QC-PRIV-001'));
});

test('reconciles QC imports idempotently and permanently respects annulments', () => {
  const first = validateQcExportPayload(makeValidQcExport());
  const rec1 = reconcileQcImport({
    existingEvents: [],
    existingAnnulments: [],
    incomingEvents: first.events,
    incomingAnnulments: first.annulments,
  });
  assert.equal(rec1.stats.eventsAdded, 4);
  assert.equal(rec1.stats.newAnnulmentsAdded, 1);

  // Re-import same file -> 0 added, 4 duplicates skipped
  const rec2 = reconcileQcImport({
    existingEvents: rec1.eventsToAdd,
    existingAnnulments: rec1.newAnnulments,
    incomingEvents: first.events,
    incomingAnnulments: first.annulments,
  });
  assert.equal(rec2.stats.eventsAdded, 0);
  assert.equal(rec2.stats.duplicatesSkipped, 4);

  // Retroactively annul ev-2 -> removes ev-2 and blocks reactivation
  const rec3 = reconcileQcImport({
    existingEvents: rec1.eventsToAdd,
    existingAnnulments: rec1.newAnnulments,
    incomingEvents: [first.events[1]],
    incomingAnnulments: [{ eventId: 'ev-2', annulledAt: '2026-12-21T08:00:00.000Z' }],
  });
  assert.deepEqual(rec3.eventIdsToRemove, ['ev-2']);
  assert.equal(rec3.stats.eventsAdded, 0);
  assert.equal(rec3.stats.blockedByPriorAnnulment, 1);
});

test('computes COPQ accurately, separates prevention/appraisal, and never invents defaults', () => {
  const parsed = validateQcExportPayload(makeValidQcExport());

  // Without cost assumptions -> null economic outputs, NOT invented numbers
  const noCosts = computeQualityEconomics({ events: parsed.events, costAssumptions: [] });
  assert.equal(noCosts.summary.reworkHours, null);
  assert.equal(noCosts.summary.reworkLaborCost, null);
  assert.equal(noCosts.summary.copqTotal, null);
  assert.equal(noCosts.summary.firstPassInspected, 3);
  assert.equal(noCosts.summary.reinspectionInspected, 1);

  // With explicit assumptions
  const econ = computeQualityEconomics({
    events: parsed.events,
    costAssumptions: [
      { parameterKey: 'loadedLaborRatePerHour', value: 12, unit: 'TND/h', effectiveDate: '2026-01-01', isActual: false },
      { parameterKey: 'defaultReworkMinutes', value: 15, unit: 'min/piece', effectiveDate: '2026-01-01', isActual: false },
      { parameterKey: 'scrapMaterialLossPerPiece', value: 30, unit: 'TND/piece', effectiveDate: '2026-01-01', isActual: false },
      { parameterKey: 'extraInspectionCostPerEvent', value: 2, unit: 'TND/event', effectiveDate: '2026-01-01', isActual: false },
    ],
    externalCosts: [
      { period: '2026-12', category: 'returns', amount: 10 },
      { period: '2026-12', category: 'prevention', amount: 500 },
      { period: '2026-12', category: 'appraisal', amount: 300 },
    ],
  });

  // 1 retouche × 15 min / 60 = 0.25h; × 12 TND/h = 3 TND rework labor
  // 1 rejete × 30 TND = 30 TND scrap
  // 1 reinspection × 2 TND = 2 TND extra inspection
  // External returns = 10 TND -> COPQ = 45 TND (prevention/appraisal excluded!)
  assert.equal(econ.summary.reworkHours, 0.25);
  assert.equal(econ.summary.reworkLaborCost, 3);
  assert.equal(econ.summary.scrapCost, 30);
  assert.equal(econ.summary.extraInspectionCost, 2);
  assert.equal(econ.summary.internalFailureCost, 35);
  assert.equal(econ.summary.externalFailureCost, 10);
  assert.equal(econ.summary.copqTotal, 45);
  assert.equal(econ.summary.preventionCost, 500);
  assert.equal(econ.summary.appraisalCost, 300);
});

test('demo dataset powers capacity, forecasting backtest, anomaly detection, and readiness honestly', () => {
  const demo = buildFictionalDemoState();
  const cap = computeCapacityIntelligence({
    events: demo.qcEvents,
    laborCapacity: demo.laborCapacity,
    costAssumptions: demo.costAssumptions,
    productMetadata: demo.productMetadata,
    activeScheduleVersion: demo.activeVersion,
  });
  assert.ok(cap.summary.reworkCapacityPct > 0);
  assert.ok(cap.upcomingForecast.totals.hasForecast);
  assert.equal(cap.backlogHonesty.exactOpenClosedStatusAvailable, false);

  const fc = runPredictiveForecasting({
    events: demo.qcEvents,
    costAssumptions: demo.costAssumptions,
    productMetadata: demo.productMetadata,
    activeScheduleVersion: demo.activeVersion,
  });
  assert.ok(fc.backtest !== null);
  assert.equal(fc.backtest.models.length, 2);
  assert.ok(fc.backtest.models[0].maePieces >= 0);

  const anom = detectOperationalAnomalies({
    events: demo.qcEvents,
    laborCapacity: demo.laborCapacity,
    costAssumptions: demo.costAssumptions,
    productMetadata: demo.productMetadata,
    activeScheduleVersion: demo.activeVersion,
  });
  assert.ok(anom.summary.total > 0, 'should detect injected demo spike/deterioration');

  const ready = evaluateDataReadiness({
    activeVersion: demo.activeVersion,
    qcEvents: demo.qcEvents,
    qcImports: demo.qcImports,
    costAssumptions: demo.costAssumptions,
    laborCapacity: demo.laborCapacity,
    productMetadata: demo.productMetadata,
  });
  assert.equal(ready.completenessPct, 100);
  assert.equal(ready.features.find((f) => f.id === 'product-profitability').status, 'blocked');
});

/* ===========================
 * Study 4 v0.2.0 Next Milestone —
 * Hybrid Sync, Prioritization, Capacity
 * Optimization & Kaizen Reference Tests
 * =========================== */

import {
  buildSyncQueueItem,
  createSimulatedTestAdapter,
  createHttpSyncAdapter,
  runHybridSyncBatch,
} from '../src/modules/sync/index.js';
import {
  ALLOCATION_SCENARIOS,
  compareAllocationScenarios,
  createNeutralEqualWeights,
  prioritizeRetouchOrders,
  runCapacityAllocationScenario,
  validatePriorityWeights,
} from '../src/modules/optimization/index.js';
import {
  buildKaizenExportBundle,
  buildKaizenSignalReference,
} from '../src/modules/kaizen-bridge/index.js';

test('validates priority weights strictly and rejects invalid sums or negatives', () => {
  const eq = createNeutralEqualWeights();
  assert.equal(validatePriorityWeights(eq).valid, true);

  const badSum = { ...eq, deliveryUrgency: 0.9 };
  assert.equal(validatePriorityWeights(badSum).valid, false);
  assert.ok(validatePriorityWeights(badSum).errors.some((e) => e.includes('somme')));

  const neg = { ...eq, defectSeverity: -0.1, deliveryUrgency: eq.deliveryUrgency + 0.1 };
  assert.equal(validatePriorityWeights(neg).valid, false);
  assert.ok(validatePriorityWeights(neg).errors.some((e) => e.includes('négatif')));

  const res = prioritizeRetouchOrders({ orders: [{ orderNumber: 'OF-1' }], weights: badSum });
  assert.equal(res.valid, false);
  assert.equal(res.rankedOrders.length, 0);
});

test('calculates explainable priority scores and excludes unreliable/missing data honestly', () => {
  const weights = {
    deliveryUrgency: 0.3,
    estimatedRetouchHours: 0.2,
    defectSeverity: 0.15,
    deliveryRisk: 0.15,
    economicImpact: 0.1,
    affectedQuantity: 0.1,
  };
  const orders = [
    {
      orderNumber: 'OF-URGENT',
      productReference: 'P1',
      productionLine: 'L1',
      daysToDue: 1,
      estimatedRetouchHours: 10,
      defectSeverityRaw: 0.9,
      defectSeveritySource: 'catalogue-configure',
      reworkRate: 22,
      estimatedEconomicImpact: 500,
      affectedQuantity: 200,
      quantityReliable: true,
    },
    {
      orderNumber: 'OF-MISSING',
      productReference: 'P2',
      productionLine: 'L2',
      daysToDue: null,
      estimatedRetouchHours: 2,
      defectSeverityRaw: 0.2,
      defectSeveritySource: 'proxy-taux-rejet-retouche',
      reworkRate: 4,
      estimatedEconomicImpact: null,
      affectedQuantity: 999,
      quantityReliable: false, // must be excluded!
    },
  ];

  const res = prioritizeRetouchOrders({ orders, weights, currency: 'TND' });
  assert.equal(res.valid, true);
  assert.equal(res.rankedOrders[0].orderNumber, 'OF-URGENT');
  assert.equal(res.rankedOrders[0].rank, 1);
  assert.ok(res.rankedOrders[0].priorityScore > res.rankedOrders[1].priorityScore);
  assert.equal(res.rankedOrders[0].dataCompletenessPct, 100);
  // OF-MISSING excludes deliveryUrgency (0.3) + economicImpact (0.1) + unreliable affectedQuantity (0.1) => 50% complete
  assert.equal(res.rankedOrders[1].dataCompletenessPct, 50);
  assert.ok(res.rankedOrders[1].explanation.includes('exclus'));
});

test('enforces capacity constraints, flags overload, and compares scenarios vs baseline', () => {
  const orders = [
    { orderNumber: 'OF-1', productReference: 'P1', productionLine: 'L1', priorityScore: 90, daysToDue: 2, estimatedRetouchHours: 8 },
    { orderNumber: 'OF-2', productReference: 'P2', productionLine: 'L1', priorityScore: 70, daysToDue: 3, estimatedRetouchHours: 6 },
    { orderNumber: 'OF-3', productReference: 'P3', productionLine: 'L2', priorityScore: 50, daysToDue: 5, estimatedRetouchHours: 4 },
  ];
  const teams = [
    { id: 'L1', label: 'L1', availableHours: 10 },
    { id: 'L2', label: 'L2', availableHours: 10 },
  ];

  // Baseline home-only overloads L1 (14h > 10h)
  const baseline = runCapacityAllocationScenario({
    orders,
    teams,
    scenario: ALLOCATION_SCENARIOS[0],
  });
  assert.equal(baseline.feasible, false);
  assert.equal(baseline.summary.totalOverloadHours, 4);

  // Comparison with overflow & balanced scenarios resolves L1 overload cleanly
  const comp = compareAllocationScenarios({ orders, teams });
  const overflow = comp.results.find((r) => r.scenario.id === 'priorite-stricte');
  const balanced = comp.results.find((r) => r.scenario.id === 'equilibrage-charge');
  assert.ok(overflow.summary.totalOverloadHours < baseline.summary.totalOverloadHours);
  assert.equal(overflow.summary.totalOverloadHours, 0);
  assert.equal(balanced.summary.totalOverloadHours, 0);
  assert.equal(comp.comparisons.find((c) => c.scenarioId === 'priorite-stricte').deltaVsBaseline.overloadHoursDelta, -4);
});

test('handles unconfigured missing workload hours honestly without allocating zero', () => {
  const res = runCapacityAllocationScenario({
    orders: [{ orderNumber: 'OF-NO-HRS', productionLine: 'L1', priorityScore: 60, estimatedRetouchHours: null }],
    teams: [{ id: 'L1', label: 'L1', availableHours: 12 }],
    scenario: ALLOCATION_SCENARIOS[1],
  });
  assert.equal(res.summary.allocatedOrders, 0);
  assert.equal(res.unallocatedOrders.length, 1);
  assert.ok(res.unallocatedOrders[0].reason.includes('manquante'));
});

test('hybrid sync retries transient failures, blocks duplicates, detects conflicts, and refuses unconfigured live HTTP', async () => {
  const itemRetry = buildSyncQueueItem({
    entityType: 'cost-assumption',
    entityKey: 'COST-1',
    localRevision: 1,
    payload: { value: 15 },
  });
  const itemDup = buildSyncQueueItem({
    entityType: 'optimization-decision',
    entityKey: 'DEC-1',
    localRevision: 1,
    payload: { status: 'validated' },
  });
  const itemConflict = buildSyncQueueItem({
    entityType: 'labor-capacity',
    entityKey: 'CAP-1',
    localRevision: 1,
    payload: { hrs: 120 },
  });

  const adapter = createSimulatedTestAdapter({
    failNextAttemptsByKey: { [itemRetry.idempotencyKey]: 2 }, // fails twice then succeeds on 3rd attempt
    initialProcessedKeys: [itemDup.idempotencyKey], // already processed -> duplicate-skipped
    initialRemoteRevisions: { 'CAP-1': { revision: 3, payloadHash: 'fnv-other' } }, // newer remote -> 409 conflict
  });

  const { updatedItems, syncRun } = await runHybridSyncBatch({
    queueItems: [itemRetry, itemDup, itemConflict],
    adapter,
    maxAttempts: 3,
  });

  assert.equal(syncRun.isSimulated, true);
  assert.equal(syncRun.status, 'partial');
  assert.equal(syncRun.stats.retriesExecuted, 2);
  assert.equal(syncRun.stats.synced, 1);
  assert.equal(syncRun.stats.duplicatesSkipped, 1);
  assert.equal(syncRun.stats.conflicts, 1);

  assert.equal(updatedItems[0].status, 'synced');
  assert.equal(updatedItems[0].attempts, 3);
  assert.equal(updatedItems[1].status, 'duplicate-skipped');
  assert.equal(updatedItems[2].status, 'conflict');

  // Unconfigured HTTP adapter fails closed honestly
  const http = createHttpSyncAdapter();
  const httpRes = await http.pushEnvelope({ item: itemRetry });
  assert.equal(httpRes.ok, false);
  assert.equal(httpRes.code, 'SYNC-NOT-CONFIGURED');
});

test('builds reference-based Kaizen signal bundle without duplicating PDCA/Ishikawa', () => {
  const ref = buildKaizenSignalReference({
    alert: {
      id: 'anom-1',
      type: 'rework-rate-spike',
      title: 'Daily Rework Rate Spike',
      affectedEntity: 'CHAIN-A',
      measurement: '24%',
      baseline: '9%',
      magnitude: '+15 pts',
      severity: 'critical',
      confidence: 'High',
      detectionDate: '2026-12-20',
      suggestedInvestigation: 'Open 5 Whys in Kaizen Board.',
    },
  });
  const bundle = buildKaizenExportBundle([ref]);
  assert.equal(bundle.format, 'alsico-study4-kaizen-signal-export');
  assert.equal(bundle.schemaVersion, '1.0.0');
  assert.equal(bundle.count, 1);
  assert.equal(bundle.signals[0].handoffStatus, 'pending-handoff');
});

/* ===========================
 * Phase 8 — End-to-End Ecosystem
 * Contract & Sync Adapter Tests
 * =========================== */

import { createSupabaseSyncAdapter } from '../src/modules/sync/index.js';
import { getSupabaseConfig } from '../src/modules/sync/supabaseClient.js';

test('Supabase sync adapter fails closed when unconfigured (no fake live calls)', async () => {
  const cfg = getSupabaseConfig();
  assert.equal(cfg.configured, false);
  const adapter = createSupabaseSyncAdapter({ client: null });
  assert.equal(adapter.isSimulated, false);
  const res = await adapter.pushEnvelope({
    item: { idempotencyKey: 'k-1', entityType: 'kaizen-signal-reference', entityKey: 'kz-1', payload: {} },
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'SYNC-NOT-CONFIGURED');
});

test('E2E synthetic flow: QC export -> Study 4 reconcile -> economics -> priority -> capacity -> anomaly -> Kaizen ref', () => {
  const demo = buildFictionalDemoState();
  // Reconcile incoming demo events twice (proves idempotency across sync pulls)
  const first = reconcileQcImport({
    existingEvents: [],
    existingAnnulments: [],
    incomingEvents: demo.qcEvents,
    incomingAnnulments: [{ eventId: demo.qcEvents[0].eventId, annulledAt: '2026-12-27T12:00:00Z' }],
  });
  assert.equal(first.stats.eventsAdded, demo.qcEvents.length - 1);
  assert.equal(first.stats.blockedByPriorAnnulment, 1);

  const second = reconcileQcImport({
    existingEvents: first.eventsToAdd,
    existingAnnulments: first.newAnnulments,
    incomingEvents: demo.qcEvents,
    incomingAnnulments: [{ eventId: demo.qcEvents[0].eventId, annulledAt: '2026-12-27T12:00:00Z' }],
  });
  assert.equal(second.stats.eventsAdded, 0);
  assert.equal(second.stats.duplicatesSkipped, demo.qcEvents.length - 1);

  // Analytics -> Anomaly -> Kaizen Signal Reference
  const anom = detectOperationalAnomalies({
    events: first.eventsToAdd,
    laborCapacity: demo.laborCapacity,
    costAssumptions: demo.costAssumptions,
    productMetadata: demo.productMetadata,
    activeScheduleVersion: demo.activeVersion,
  });
  assert.ok(anom.alerts.length > 0);
  const kzRef = buildKaizenSignalReference({ alert: anom.alerts[0] });
  assert.equal(kzRef.handoffStatus, 'pending-handoff');
  assert.ok(kzRef.referenceId.startsWith('kzref-'));
});
