import { STORES } from './schema.js';
import { requestAsPromise, withTransaction } from './database.js';
import { createDefaultFieldConfig, normalizeFieldConfig } from '../config/scheduleFields.js';
import {
  buildImmutableScheduleVersion,
  createAuditEvent,
} from '../modules/schedule-versioning/index.js';
import { reconcileQcImport } from '../modules/qc-data-intake/index.js';
import {
  buildSyncQueueItem,
  createSimulatedTestAdapter,
  createSupabaseSyncAdapter,
  pullEcosystemUpdatesFromSupabase,
  runHybridSyncBatch,
} from '../modules/sync/index.js';

export async function loadStudy4State() {
  return withTransaction(
    [
      STORES.META,
      STORES.VERSIONS,
      STORES.AUDIT_LOG,
      STORES.MAPPING_PROFILES,
      STORES.QC_IMPORTS,
      STORES.QC_EVENTS,
      STORES.QC_ANNULMENTS,
      STORES.COST_ASSUMPTIONS,
      STORES.LABOR_CAPACITY,
      STORES.PRODUCT_METADATA,
      STORES.EXTERNAL_COSTS,
      STORES.SYNC_QUEUE,
      STORES.SYNC_RUNS,
      STORES.OPTIMIZATION_DECISIONS,
      STORES.KAIZEN_REFERENCES,
    ],
    'readonly',
    async (tx) => {
      const [
        versionsRaw,
        auditRaw,
        profilesRaw,
        activePtr,
        fieldCfgRec,
        lineAliasRec,
        qcImportsRaw,
        qcEventsRaw,
        qcAnnulmentsRaw,
        costAssumptionsRaw,
        laborCapacityRaw,
        productMetadataRaw,
        externalCostsRaw,
        syncQueueRaw,
        syncRunsRaw,
        optimizationDecisionsRaw,
        kaizenReferencesRaw,
      ] = await Promise.all([
        requestAsPromise(tx.objectStore(STORES.VERSIONS).getAll()),
        requestAsPromise(tx.objectStore(STORES.AUDIT_LOG).getAll()),
        requestAsPromise(tx.objectStore(STORES.MAPPING_PROFILES).getAll()),
        requestAsPromise(tx.objectStore(STORES.META).get('activeVersionId')),
        requestAsPromise(tx.objectStore(STORES.META).get('fieldConfig')),
        requestAsPromise(tx.objectStore(STORES.META).get('lineAliases')),
        requestAsPromise(tx.objectStore(STORES.QC_IMPORTS).getAll()),
        requestAsPromise(tx.objectStore(STORES.QC_EVENTS).getAll()),
        requestAsPromise(tx.objectStore(STORES.QC_ANNULMENTS).getAll()),
        requestAsPromise(tx.objectStore(STORES.COST_ASSUMPTIONS).getAll()),
        requestAsPromise(tx.objectStore(STORES.LABOR_CAPACITY).getAll()),
        requestAsPromise(tx.objectStore(STORES.PRODUCT_METADATA).getAll()),
        requestAsPromise(tx.objectStore(STORES.EXTERNAL_COSTS).getAll()),
        requestAsPromise(tx.objectStore(STORES.SYNC_QUEUE).getAll()),
        requestAsPromise(tx.objectStore(STORES.SYNC_RUNS).getAll()),
        requestAsPromise(tx.objectStore(STORES.OPTIMIZATION_DECISIONS).getAll()),
        requestAsPromise(tx.objectStore(STORES.KAIZEN_REFERENCES).getAll()),
      ]);

      return {
        versions: (versionsRaw || []).sort((a, b) => b.sequenceNumber - a.sequenceNumber),
        auditLog: (auditRaw || []).sort((a, b) => (a.at < b.at ? 1 : -1)),
        mappingProfiles: (profilesRaw || []).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
        activeVersionId: activePtr?.value || null,
        fieldConfig: fieldCfgRec?.value
          ? normalizeFieldConfig(fieldCfgRec.value)
          : createDefaultFieldConfig(),
        lineAliases:
          lineAliasRec?.value && typeof lineAliasRec.value === 'object' ? lineAliasRec.value : {},
        qcImports: (qcImportsRaw || []).sort((a, b) => (a.importedAt < b.importedAt ? 1 : -1)),
        qcEvents: (qcEventsRaw || []).sort((a, b) => (a.recordedAt < b.recordedAt ? -1 : 1)),
        qcAnnulments: (qcAnnulmentsRaw || []).sort((a, b) =>
          String(a.annulledAt || '') < String(b.annulledAt || '') ? 1 : -1,
        ),
        costAssumptions: (costAssumptionsRaw || []).sort((a, b) =>
          String(a.effectiveDate || '') < String(b.effectiveDate || '') ? 1 : -1,
        ),
        laborCapacity: (laborCapacityRaw || []).sort((a, b) =>
          String(a.period || '') < String(b.period || '') ? 1 : -1,
        ),
        productMetadata: productMetadataRaw || [],
        externalCosts: (externalCostsRaw || []).sort((a, b) =>
          String(a.period || '') < String(b.period || '') ? 1 : -1,
        ),
        syncQueue: (syncQueueRaw || []).sort((a, b) =>
          String(a.createdAt || '') < String(b.createdAt || '') ? 1 : -1,
        ),
        syncRuns: (syncRunsRaw || []).sort((a, b) =>
          String(a.startedAt || '') < String(b.startedAt || '') ? 1 : -1,
        ),
        optimizationDecisions: (optimizationDecisionsRaw || []).sort((a, b) =>
          String(a.createdAt || '') < String(b.createdAt || '') ? 1 : -1,
        ),
        kaizenReferences: (kaizenReferencesRaw || []).sort((a, b) =>
          String(a.createdAt || '') < String(b.createdAt || '') ? 1 : -1,
        ),
      };
    },
  );
}

/* ===========================
 * Schedule Versions & Profiles
 * =========================== */

export async function publishScheduleVersion(payload) {
  return withTransaction(
    [STORES.META, STORES.VERSIONS, STORES.AUDIT_LOG],
    'readwrite',
    async (tx) => {
      const versionsStore = tx.objectStore(STORES.VERSIONS);
      const auditStore = tx.objectStore(STORES.AUDIT_LOG);
      const metaStore = tx.objectStore(STORES.META);

      const allVersions = await requestAsPromise(versionsStore.getAll());
      const activePtr = await requestAsPromise(metaStore.get('activeVersionId'));
      const currentActive = allVersions.find((v) => v.versionId === activePtr?.value) || null;
      const maxSeq = allVersions.reduce((m, v) => Math.max(m, v.sequenceNumber || 0), 0);
      const now = new Date().toISOString();

      const newVersion = buildImmutableScheduleVersion({
        ...payload,
        sequenceNumber: maxSeq + 1,
        previousVersion: currentActive,
        createdAt: now,
      });

      if (currentActive && currentActive.status === 'published') {
        await requestAsPromise(
          versionsStore.put({
            ...currentActive,
            status: 'superseded',
            statusChangedAt: now,
          }),
        );
        await requestAsPromise(
          auditStore.put(
            createAuditEvent({
              type: 'version-superseded',
              versionId: currentActive.versionId,
              revisionLabel: currentActive.revisionLabel,
              relatedVersionId: newVersion.versionId,
              reason: `Superseded by ${newVersion.revisionLabel}`,
              at: now,
            }),
          ),
        );
      }

      await requestAsPromise(versionsStore.put(newVersion));
      await requestAsPromise(
        auditStore.put(
          createAuditEvent({
            type: payload.actionType === 'rollback' ? 'version-rolled-back' : 'version-published',
            versionId: newVersion.versionId,
            revisionLabel: newVersion.revisionLabel,
            relatedVersionId: payload.restoredFromVersionId || currentActive?.versionId || null,
            reason:
              newVersion.revisionReason ||
              (currentActive ? 'Updated schedule published' : 'Initial schedule published'),
            details: {
              entries: newVersion.recordCounts.entries,
              warnings: newVersion.validationSummary?.warnings || 0,
              fileName: newVersion.sourceProvenance.fileName,
              sha256: newVersion.sourceProvenance.fileSha256,
            },
            at: now,
          }),
        ),
      );
      await requestAsPromise(
        metaStore.put({ key: 'activeVersionId', value: newVersion.versionId }),
      );

      return newVersion;
    },
  );
}

export async function revokeScheduleVersion(versionId, reason) {
  const trimmedReason = String(reason || '').trim();
  if (!trimmedReason) {
    throw new Error('A revocation reason is required for audit traceability.');
  }

  return withTransaction(
    [STORES.META, STORES.VERSIONS, STORES.AUDIT_LOG],
    'readwrite',
    async (tx) => {
      const versionsStore = tx.objectStore(STORES.VERSIONS);
      const auditStore = tx.objectStore(STORES.AUDIT_LOG);
      const metaStore = tx.objectStore(STORES.META);

      const target = await requestAsPromise(versionsStore.get(versionId));
      if (!target) throw new Error('Schedule version not found.');
      if (target.status === 'revoked') throw new Error('This version is already revoked.');

      const now = new Date().toISOString();
      const updated = {
        ...target,
        status: 'revoked',
        statusChangedAt: now,
        revokedReason: trimmedReason,
      };
      await requestAsPromise(versionsStore.put(updated));

      const activePtr = await requestAsPromise(metaStore.get('activeVersionId'));
      if (activePtr?.value === versionId) {
        await requestAsPromise(metaStore.put({ key: 'activeVersionId', value: null }));
      }

      await requestAsPromise(
        auditStore.put(
          createAuditEvent({
            type: 'version-revoked',
            versionId: target.versionId,
            revisionLabel: target.revisionLabel,
            reason: trimmedReason,
            at: now,
          }),
        ),
      );

      return updated;
    },
  );
}

export async function rollbackToVersion(targetVersionId, reason) {
  const trimmedReason = String(reason || '').trim();
  if (!trimmedReason) {
    throw new Error('A rollback reason is required for audit traceability.');
  }

  const state = await loadStudy4State();
  const target = state.versions.find((v) => v.versionId === targetVersionId);
  if (!target) {
    throw new Error('Target schedule version not found.');
  }

  const maxSeq = state.versions.reduce((m, v) => Math.max(m, v.sequenceNumber || 0), 0);
  return publishScheduleVersion({
    revisionLabel: `${target.revisionLabel}-RB${maxSeq + 1}`,
    revisionReason: trimmedReason,
    sourceProvenance: {
      ...target.sourceProvenance,
      sourceSystemLabel: `${target.sourceProvenance.sourceSystemLabel} (rollback copy)`,
    },
    mappingSnapshot: target.mappingSnapshot,
    validationSummary: target.validationSummary,
    validationIssues: target.validationIssues || [],
    entries: target.entries.map(({ scheduleEntryId: _omit, ...rest }) => rest),
    warningsAcknowledged: true,
    actionType: 'rollback',
    restoredFromVersionId: target.versionId,
  });
}

export async function recordExportAuditEvent(version, scopeNote = 'full-version') {
  return withTransaction([STORES.AUDIT_LOG], 'readwrite', async (tx) => {
    const evt = createAuditEvent({
      type: 'export-downloaded',
      versionId: version.versionId,
      revisionLabel: version.revisionLabel,
      reason: `Normalized JSON export downloaded (${scopeNote}).`,
      details: { entries: version.recordCounts?.entries || version.entries.length },
    });
    await requestAsPromise(tx.objectStore(STORES.AUDIT_LOG).put(evt));
    return evt;
  });
}

export async function saveMappingProfile(profile) {
  return withTransaction([STORES.MAPPING_PROFILES], 'readwrite', async (tx) => {
    const updated = { ...profile, updatedAt: new Date().toISOString() };
    await requestAsPromise(tx.objectStore(STORES.MAPPING_PROFILES).put(updated));
    return updated;
  });
}

export async function deleteMappingProfile(profileId) {
  return withTransaction([STORES.MAPPING_PROFILES], 'readwrite', async (tx) => {
    await requestAsPromise(tx.objectStore(STORES.MAPPING_PROFILES).delete(profileId));
  });
}

export async function saveFieldConfig(config) {
  const normalized = normalizeFieldConfig({
    ...config,
    updatedAt: new Date().toISOString(),
  });
  return withTransaction([STORES.META], 'readwrite', async (tx) => {
    await requestAsPromise(
      tx.objectStore(STORES.META).put({ key: 'fieldConfig', value: normalized }),
    );
    return normalized;
  });
}

export async function saveLineAliases(aliases) {
  const clean = {};
  for (const [k, v] of Object.entries(aliases || {})) {
    const alias = String(k).trim();
    const canonical = String(v).trim();
    if (alias && canonical) clean[alias] = canonical;
  }
  return withTransaction([STORES.META], 'readwrite', async (tx) => {
    await requestAsPromise(
      tx.objectStore(STORES.META).put({ key: 'lineAliases', value: clean }),
    );
    return clean;
  });
}

/* ===========================
 * QC Read-Only Intake (v2)
 * =========================== */

export async function importValidatedQcExport({
  fileName,
  fileSha256,
  validationResult,
}) {
  return withTransaction(
    [STORES.QC_IMPORTS, STORES.QC_EVENTS, STORES.QC_ANNULMENTS, STORES.AUDIT_LOG],
    'readwrite',
    async (tx) => {
      const importsStore = tx.objectStore(STORES.QC_IMPORTS);
      const eventsStore = tx.objectStore(STORES.QC_EVENTS);
      const annulmentsStore = tx.objectStore(STORES.QC_ANNULMENTS);
      const auditStore = tx.objectStore(STORES.AUDIT_LOG);

      const [existingEvents, existingAnnulments] = await Promise.all([
        requestAsPromise(eventsStore.getAll()),
        requestAsPromise(annulmentsStore.getAll()),
      ]);

      const reconciled = reconcileQcImport({
        existingEvents: existingEvents || [],
        existingAnnulments: existingAnnulments || [],
        incomingEvents: validationResult.events || [],
        incomingAnnulments: validationResult.annulments || [],
      });

      const now = new Date().toISOString();
      const importId = `qcimp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      for (const id of reconciled.eventIdsToRemove) {
        await requestAsPromise(eventsStore.delete(id));
      }
      for (const ann of reconciled.newAnnulments) {
        await requestAsPromise(annulmentsStore.put({ ...ann, importedAt: now, importId }));
      }
      for (const ev of reconciled.eventsToAdd) {
        await requestAsPromise(eventsStore.put({ ...ev, importedAt: now, importId }));
      }

      const importRecord = {
        importId,
        fileName,
        fileSha256,
        importedAt: now,
        summary: validationResult.summary,
        reconciliation: reconciled.stats,
        warningsCount: validationResult.warnings?.length || 0,
        privacyAudit: validationResult.privacyAudit,
      };
      await requestAsPromise(importsStore.put(importRecord));

      await requestAsPromise(
        auditStore.put(
          createAuditEvent({
            type: 'qc-export-imported',
            versionId: importId,
            revisionLabel: fileName,
            reason: `Read-only QC export imported (+${reconciled.stats.eventsAdded} events, ${reconciled.stats.duplicatesSkipped} duplicates skipped, ${reconciled.stats.newAnnulmentsAdded} annulments).`,
            details: reconciled.stats,
            at: now,
          }),
        ),
      );

      return importRecord;
    },
  );
}

export async function clearAllQcData() {
  return withTransaction(
    [STORES.QC_IMPORTS, STORES.QC_EVENTS, STORES.QC_ANNULMENTS, STORES.AUDIT_LOG],
    'readwrite',
    async (tx) => {
      await Promise.all([
        requestAsPromise(tx.objectStore(STORES.QC_IMPORTS).clear()),
        requestAsPromise(tx.objectStore(STORES.QC_EVENTS).clear()),
        requestAsPromise(tx.objectStore(STORES.QC_ANNULMENTS).clear()),
      ]);
      await requestAsPromise(
        tx.objectStore(STORES.AUDIT_LOG).put(
          createAuditEvent({
            type: 'qc-data-cleared',
            versionId: 'qc-repository',
            revisionLabel: 'QC Store Reset',
            reason: 'User cleared locally imported QC export data in Study 4.',
          }),
        ),
      );
    },
  );
}

/* ===========================
 * Cost Assumptions, Capacity,
 * Product Metadata & External Costs
 * =========================== */

export async function saveCostAssumption(item) {
  return withTransaction([STORES.COST_ASSUMPTIONS, STORES.AUDIT_LOG], 'readwrite', async (tx) => {
    const now = new Date().toISOString();
    const record = {
      ...item,
      id: item.id || `cost-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      updatedAt: now,
    };
    await requestAsPromise(tx.objectStore(STORES.COST_ASSUMPTIONS).put(record));
    await requestAsPromise(
      tx.objectStore(STORES.AUDIT_LOG).put(
        createAuditEvent({
          type: 'cost-assumption-saved',
          versionId: record.id,
          revisionLabel: record.label || record.parameterKey,
          reason: `Cost parameter saved: ${record.value} ${record.unit} (${record.isActual ? 'actual' : 'estimated'}).`,
          at: now,
        }),
      ),
    );
    return record;
  });
}

export async function deleteCostAssumption(id) {
  return withTransaction([STORES.COST_ASSUMPTIONS], 'readwrite', async (tx) => {
    await requestAsPromise(tx.objectStore(STORES.COST_ASSUMPTIONS).delete(id));
  });
}

export async function saveLaborCapacity(item) {
  return withTransaction([STORES.LABOR_CAPACITY], 'readwrite', async (tx) => {
    const record = {
      ...item,
      id: item.id || `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      updatedAt: new Date().toISOString(),
    };
    await requestAsPromise(tx.objectStore(STORES.LABOR_CAPACITY).put(record));
    return record;
  });
}

export async function deleteLaborCapacity(id) {
  return withTransaction([STORES.LABOR_CAPACITY], 'readwrite', async (tx) => {
    await requestAsPromise(tx.objectStore(STORES.LABOR_CAPACITY).delete(id));
  });
}

export async function saveProductMetadata(item) {
  return withTransaction([STORES.PRODUCT_METADATA], 'readwrite', async (tx) => {
    const record = {
      ...item,
      productReference: String(item.productReference || '').trim(),
      updatedAt: new Date().toISOString(),
    };
    if (!record.productReference) throw new Error('Product reference is required.');
    await requestAsPromise(tx.objectStore(STORES.PRODUCT_METADATA).put(record));
    return record;
  });
}

export async function deleteProductMetadata(productReference) {
  return withTransaction([STORES.PRODUCT_METADATA], 'readwrite', async (tx) => {
    await requestAsPromise(tx.objectStore(STORES.PRODUCT_METADATA).delete(productReference));
  });
}

export async function saveExternalCostEntry(item) {
  return withTransaction([STORES.EXTERNAL_COSTS], 'readwrite', async (tx) => {
    const record = {
      ...item,
      id: item.id || `ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      updatedAt: new Date().toISOString(),
    };
    await requestAsPromise(tx.objectStore(STORES.EXTERNAL_COSTS).put(record));
    return record;
  });
}

export async function deleteExternalCostEntry(id) {
  return withTransaction([STORES.EXTERNAL_COSTS], 'readwrite', async (tx) => {
    await requestAsPromise(tx.objectStore(STORES.EXTERNAL_COSTS).delete(id));
  });
}

/* ===========================
 * Hybrid Sync, Optimization Decisions
 * & Kaizen Signal References (v3)
 * =========================== */

export async function enqueueSyncItem(itemPayload) {
  const item = buildSyncQueueItem(itemPayload);
  return withTransaction([STORES.SYNC_QUEUE], 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.SYNC_QUEUE);
    const byIdem = store.index('by_idempotency');
    const existing = await requestAsPromise(byIdem.get(item.idempotencyKey));
    if (existing) {
      return { item: existing, duplicateBlocked: true };
    }
    await requestAsPromise(store.put(item));
    return { item, duplicateBlocked: false };
  });
}

export async function runSimulatedSyncNow({ simulateConflict = false, simulateTransientFail = false } = {}) {
  const state = await loadStudy4State();
  const pending = state.syncQueue.filter((i) => i.status === 'pending' || i.status === 'failed');
  const firstPending = pending[0];

  const adapter = createSimulatedTestAdapter({
    initialRemoteRevisions:
      simulateConflict && firstPending
        ? { [firstPending.entityKey]: { revision: (firstPending.localRevision || 1) + 1, payloadHash: 'remote-newer' } }
        : {},
    failNextAttemptsByKey:
      simulateTransientFail && firstPending ? { [firstPending.idempotencyKey]: 1 } : {},
  });

  const { updatedItems, syncRun } = await runHybridSyncBatch({
    queueItems: state.syncQueue,
    adapter,
  });

  await withTransaction([STORES.SYNC_QUEUE, STORES.SYNC_RUNS, STORES.AUDIT_LOG], 'readwrite', async (tx) => {
    const qStore = tx.objectStore(STORES.SYNC_QUEUE);
    for (const item of updatedItems) {
      await requestAsPromise(qStore.put(item));
    }
    await requestAsPromise(tx.objectStore(STORES.SYNC_RUNS).put(syncRun));
    await requestAsPromise(
      tx.objectStore(STORES.AUDIT_LOG).put(
        createAuditEvent({
          type: 'sync-run-simulated',
          versionId: syncRun.runId,
          revisionLabel: `SIMULATION · ${syncRun.status}`,
          reason: `Synchronisation hybride simulée (${syncRun.stats.synced} synchro, ${syncRun.stats.duplicatesSkipped} doublons, ${syncRun.stats.conflicts} conflits, ${syncRun.stats.failed} échecs).`,
          details: syncRun.stats,
          at: syncRun.finishedAt,
        }),
      ),
    );
  });

  return syncRun;
}

export async function resolveSyncConflictKeepLocal(queueId) {
  return withTransaction([STORES.SYNC_QUEUE], 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.SYNC_QUEUE);
    const item = await requestAsPromise(store.get(queueId));
    if (!item) throw new Error('Élément de file introuvable.');
    const nextRev = Math.max(item.localRevision || 1, item.conflictDetails?.remoteState?.revision || 1) + 1;
    const updated = {
      ...item,
      localRevision: nextRev,
      idempotencyKey: `${item.entityType}::${item.entityKey}::r${nextRev}::${item.payloadHash}`,
      status: 'pending',
      attempts: 0,
      conflictDetails: null,
      lastError: null,
      updatedAt: new Date().toISOString(),
    };
    await requestAsPromise(store.put(updated));
    return updated;
  });
}

export async function saveOptimizationDecision(decision) {
  return withTransaction(
    [STORES.OPTIMIZATION_DECISIONS, STORES.SYNC_QUEUE, STORES.AUDIT_LOG],
    'readwrite',
    async (tx) => {
      const now = new Date().toISOString();
      const record = {
        ...decision,
        decisionId: decision.decisionId || `optdec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: decision.createdAt || now,
        updatedAt: now,
      };
      await requestAsPromise(tx.objectStore(STORES.OPTIMIZATION_DECISIONS).put(record));

      const sqItem = buildSyncQueueItem({
        entityType: 'optimization-decision',
        entityKey: record.decisionId,
        localRevision: 1,
        payload: {
          scenarioId: record.scenarioId,
          scenarioName: record.scenarioName,
          status: record.status,
          allocatedOrders: record.summary?.allocatedOrders ?? 0,
          unallocatedHours: record.summary?.unallocatedHours ?? 0,
          note: record.note || '',
        },
        createdAt: now,
      });
      await requestAsPromise(tx.objectStore(STORES.SYNC_QUEUE).put(sqItem));

      await requestAsPromise(
        tx.objectStore(STORES.AUDIT_LOG).put(
          createAuditEvent({
            type: `optimization-${record.status}`,
            versionId: record.decisionId,
            revisionLabel: record.scenarioName,
            reason: `Recommandation d’allocation ${record.status === 'validated' ? 'VALIDÉE' : 'REJETÉE'} par l’utilisateur (aucune modification automatique du planning).`,
            at: now,
          }),
        ),
      );
      return record;
    },
  );
}

export async function saveKaizenReference(ref) {
  return withTransaction(
    [STORES.KAIZEN_REFERENCES, STORES.SYNC_QUEUE, STORES.AUDIT_LOG],
    'readwrite',
    async (tx) => {
      const now = new Date().toISOString();
      await requestAsPromise(tx.objectStore(STORES.KAIZEN_REFERENCES).put(ref));

      const sqItem = buildSyncQueueItem({
        entityType: 'kaizen-signal-reference',
        entityKey: ref.referenceId,
        localRevision: 1,
        payload: {
          alertId: ref.alertId,
          title: ref.title,
          affectedEntity: ref.affectedEntity,
          severity: ref.severity,
          handoffStatus: ref.handoffStatus,
        },
        createdAt: now,
      });
      await requestAsPromise(tx.objectStore(STORES.SYNC_QUEUE).put(sqItem));

      await requestAsPromise(
        tx.objectStore(STORES.AUDIT_LOG).put(
          createAuditEvent({
            type: 'kaizen-reference-created',
            versionId: ref.referenceId,
            revisionLabel: ref.title,
            reason: `Signal référencé préparé pour Digital Kaizen Board (${ref.affectedEntity}).`,
            at: now,
          }),
        ),
      );
      return ref;
    },
  );
}

export async function markKaizenReferencesExported(referenceIds = []) {
  return withTransaction([STORES.KAIZEN_REFERENCES], 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.KAIZEN_REFERENCES);
    for (const id of referenceIds) {
      const item = await requestAsPromise(store.get(id));
      if (item) {
        await requestAsPromise(store.put({ ...item, handoffStatus: 'exported-json', exportedAt: new Date().toISOString() }));
      }
    }
  });
}

/* ===========================
 * Supabase Live Sync (Phase 5)
 * =========================== */

export async function runSupabaseSyncNow() {
  const state = await loadStudy4State();
  const adapter = createSupabaseSyncAdapter();

  const { updatedItems, syncRun } = await runHybridSyncBatch({
    queueItems: state.syncQueue,
    adapter,
    includeRetriesInSameRun: false,
  });

  await withTransaction([STORES.SYNC_QUEUE, STORES.SYNC_RUNS, STORES.AUDIT_LOG], 'readwrite', async (tx) => {
    const qStore = tx.objectStore(STORES.SYNC_QUEUE);
    for (const item of updatedItems) {
      await requestAsPromise(qStore.put(item));
    }
    await requestAsPromise(tx.objectStore(STORES.SYNC_RUNS).put(syncRun));
    await requestAsPromise(
      tx.objectStore(STORES.AUDIT_LOG).put(
        createAuditEvent({
          type: 'sync-run-supabase',
          versionId: syncRun.runId,
          revisionLabel: `SUPABASE · ${syncRun.status}`,
          reason: `Synchronisation Supabase (${syncRun.stats.synced} envoyés, ${syncRun.stats.duplicatesSkipped} doublons, ${syncRun.stats.conflicts} conflits, ${syncRun.stats.failed} échecs).`,
          details: syncRun.stats,
          at: syncRun.finishedAt,
        }),
      ),
    );
  });

  return syncRun;
}

export async function pullAndReconcileSupabaseQc() {
  const pulled = await pullEcosystemUpdatesFromSupabase();
  if (!pulled.ok) {
    throw new Error(pulled.message || 'Échec de récupération Supabase.');
  }

  const now = new Date().toISOString();
  return withTransaction(
    [STORES.QC_EVENTS, STORES.QC_ANNULMENTS, STORES.KAIZEN_REFERENCES, STORES.AUDIT_LOG],
    'readwrite',
    async (tx) => {
      const eventsStore = tx.objectStore(STORES.QC_EVENTS);
      const annStore = tx.objectStore(STORES.QC_ANNULMENTS);
      const kzStore = tx.objectStore(STORES.KAIZEN_REFERENCES);

      const [existingEvents, existingAnn, existingKz] = await Promise.all([
        requestAsPromise(eventsStore.getAll()),
        requestAsPromise(annStore.getAll()),
        requestAsPromise(kzStore.getAll()),
      ]);

      const reconciled = reconcileQcImport({
        existingEvents: existingEvents || [],
        existingAnnulments: existingAnn || [],
        incomingEvents: pulled.events,
        incomingAnnulments: pulled.annulments,
      });

      for (const id of reconciled.eventIdsToRemove) await requestAsPromise(eventsStore.delete(id));
      for (const a of reconciled.newAnnulments) await requestAsPromise(annStore.put({ ...a, importedAt: now }));
      for (const e of reconciled.eventsToAdd) await requestAsPromise(eventsStore.put({ ...e, importedAt: now }));

      // Merge Kaizen link status feedback back into local references
      let kaizenUpdated = 0;
      const kzMap = new Map((existingKz || []).map((r) => [r.referenceId, r]));
      for (const link of pulled.kaizenLinks || []) {
        const local = kzMap.get(link.reference_id);
        if (local) {
          await requestAsPromise(
            kzStore.put({
              ...local,
              handoffStatus: link.kaizen_problem_id ? 'acknowledged-kaizen' : local.handoffStatus,
              externalKaizenId: link.kaizen_reference || link.kaizen_problem_id || local.externalKaizenId,
              kaizenProblemStatus: link.problem_status || null,
              kaizenPdcaStage: link.pdca_stage || null,
              kaizenSummary: link.public_summary || null,
            }),
          );
          kaizenUpdated += 1;
        }
      }

      if (reconciled.stats.eventsAdded > 0 || reconciled.stats.newAnnulmentsAdded > 0) {
        await requestAsPromise(
          tx.objectStore(STORES.AUDIT_LOG).put(
            createAuditEvent({
              type: 'supabase-qc-pulled',
              versionId: `supa-pull-${Date.now()}`,
              revisionLabel: 'Supabase QC Pull',
              reason: `Récupération Supabase (+${reconciled.stats.eventsAdded} événements, ${reconciled.stats.newAnnulmentsAdded} annulations, ${kaizenUpdated} statuts Kaizen).`,
              details: reconciled.stats,
              at: now,
            }),
          ),
        );
      }

      return { ...reconciled.stats, kaizenUpdated };
    },
  );
}
