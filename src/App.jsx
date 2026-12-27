import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from './components/AppShell.jsx';
import { ToastList } from './components/Toast.jsx';
import { DemoWatermarkBanner } from './components/DataProvenance.jsx';
import { OverviewScreen } from './screens/OverviewScreen.jsx';
import { QualityEconomicsScreen } from './screens/QualityEconomicsScreen.jsx';
import { ReworkCapacityScreen } from './screens/ReworkCapacityScreen.jsx';
import { PredictiveIntelligenceScreen } from './screens/PredictiveIntelligenceScreen.jsx';
import { PriorisationRetoucheScreen } from './screens/PriorisationRetoucheScreen.jsx';
import { OptimisationCapaciteScreen } from './screens/OptimisationCapaciteScreen.jsx';
import { SyncKaizenScreen } from './screens/SyncKaizenScreen.jsx';
import { ScheduleManagementScreen } from './screens/ScheduleManagementScreen.jsx';
import { QcDataIntakeScreen } from './screens/QcDataIntakeScreen.jsx';
import { DataReadinessScreen } from './screens/DataReadinessScreen.jsx';
import { SettingsScreen } from './screens/SettingsScreen.jsx';
import { createDefaultFieldConfig } from './config/scheduleFields.js';
import { buildFictionalDemoState } from './modules/analytics/index.js';
import {
  fetchCurrentUserRole,
  pushScheduleVersionToSupabase,
  subscribeToEcosystemRealtime,
} from './modules/sync/index.js';
import {
  clearAllQcData,
  deleteCostAssumption,
  deleteExternalCostEntry,
  deleteLaborCapacity,
  deleteMappingProfile,
  deleteProductMetadata,
  enqueueSyncItem,
  importValidatedQcExport,
  loadStudy4State,
  markKaizenReferencesExported,
  publishScheduleVersion,
  pullAndReconcileSupabaseQc,
  recordExportAuditEvent,
  resolveSyncConflictKeepLocal,
  revokeScheduleVersion,
  rollbackToVersion,
  runSimulatedSyncNow,
  runSupabaseSyncNow,
  saveCostAssumption,
  saveExternalCostEntry,
  saveFieldConfig,
  saveKaizenReference,
  saveLaborCapacity,
  saveLineAliases,
  saveMappingProfile,
  saveOptimizationDecision,
  saveProductMetadata,
} from './storage/study4Repository.js';

export function App() {
  const [route, setRoute] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [storageError, setStorageError] = useState(null);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [supabaseUser, setSupabaseUser] = useState(null);
  const [state, setState] = useState({
    versions: [],
    auditLog: [],
    mappingProfiles: [],
    activeVersionId: null,
    fieldConfig: createDefaultFieldConfig(),
    lineAliases: {},
    qcImports: [],
    qcEvents: [],
    qcAnnulments: [],
    costAssumptions: [],
    laborCapacity: [],
    productMetadata: [],
    externalCosts: [],
    syncQueue: [],
    syncRuns: [],
    optimizationDecisions: [],
    kaizenReferences: [],
  });
  const [toasts, setToasts] = useState([]);

  const notify = useCallback((message, tone = 'ok') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshState = useCallback(async () => {
    try {
      const next = await loadStudy4State();
      setState(next);
      setStorageError(null);
    } catch (err) {
      setStorageError(err.message || 'Impossible d’accéder au stockage local IndexedDB de l’Étude 4.');
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const profile = await fetchCurrentUserRole();
      setSupabaseUser(profile);
    } catch {
      setSupabaseUser(null);
    }
  }, []);

  useEffect(() => {
    refreshState();
    refreshAuth();
  }, [refreshState, refreshAuth]);

  useEffect(() => {
    if (!supabaseUser || isDemoMode) return undefined;
    pullAndReconcileSupabaseQc()
      .then(() => refreshState())
      .catch(() => {});
    const unsub = subscribeToEcosystemRealtime({
      onChange: () => {
        pullAndReconcileSupabaseQc()
          .then(() => refreshState())
          .catch(() => {});
      },
    });
    return unsub;
  }, [supabaseUser, isDemoMode, refreshState]);

  const demoState = useMemo(() => (isDemoMode ? buildFictionalDemoState() : null), [isDemoMode]);

  const realActiveVersion = useMemo(
    () => state.versions.find((v) => v.versionId === state.activeVersionId) || null,
    [state.versions, state.activeVersionId],
  );

  // Use strictly isolated in-memory demo data when user explicitly toggles Demo Mode
  const view = isDemoMode
    ? {
        activeVersion: demoState.activeVersion,
        qcImports: demoState.qcImports,
        qcEvents: demoState.qcEvents,
        qcAnnulments: demoState.qcAnnulments,
        costAssumptions: demoState.costAssumptions,
        laborCapacity: demoState.laborCapacity,
        productMetadata: demoState.productMetadata,
        externalCosts: demoState.externalCosts,
      }
    : {
        activeVersion: realActiveVersion,
        qcImports: state.qcImports,
        qcEvents: state.qcEvents,
        qcAnnulments: state.qcAnnulments,
        costAssumptions: state.costAssumptions,
        laborCapacity: state.laborCapacity,
        productMetadata: state.productMetadata,
        externalCosts: state.externalCosts,
      };

  const handleToggleDemo = () => {
    setIsDemoMode((prev) => {
      const next = !prev;
      notify(
        next
          ? 'Mode DONNÉES DE DÉMONSTRATION — FICTIVES activé (en mémoire uniquement, IndexedDB intact).'
          : 'Mode démo fermé. Retour à l’espace local réel de l’Étude 4.',
        next ? 'warn' : 'ok',
      );
      return next;
    });
  };

  // Repository mutations (real IndexedDB)
  const wrapMutation = (fn) => async (...args) => {
    const res = await fn(...args);
    await refreshState();
    return res;
  };

  const handlePublishSchedule = async (...args) => {
    const newVersion = await publishScheduleVersion(...args);
    await refreshState();
    if (supabaseUser && !isDemoMode && newVersion?.versionId) {
      const pushRes = await pushScheduleVersionToSupabase(newVersion);
      notify(pushRes.message, pushRes.ok ? 'ok' : 'warn');
    }
    return newVersion;
  };

  const handlePushActiveSchedule = async () => {
    if (!realActiveVersion || isDemoMode) return;
    if (!supabaseUser) {
      notify('Connectez-vous à Supabase (superviseur ou admin) pour diffuser le planning.', 'warn');
      return;
    }
    const pushRes = await pushScheduleVersionToSupabase(realActiveVersion);
    notify(pushRes.message, pushRes.ok ? 'ok' : 'err');
  };

  return (
    <AppShell
      activeRoute={route}
      onNavigate={setRoute}
      activeVersion={view.activeVersion}
      qcEventsCount={view.qcEvents.length}
      isDemoMode={isDemoMode}
      supabaseUser={supabaseUser}
      onToggleDemo={handleToggleDemo}
    >
      {isDemoMode && <DemoWatermarkBanner onExitDemo={handleToggleDemo} />}

      {storageError && (
        <div className="banner banner-err" style={{ marginBottom: 18 }}>
          <div>
            <div className="banner-title">Erreur de stockage local</div>
            <div className="banner-body">{storageError}</div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="card" style={{ textAlign: 'center', padding: 48 }}>
          <div className="text-secondary">Initialisation de l’espace local isolé Étude 4…</div>
        </div>
      ) : (
        <>
          {route === 'overview' && (
            <OverviewScreen
              activeVersion={view.activeVersion}
              qcEvents={view.qcEvents}
              costAssumptions={view.costAssumptions}
              laborCapacity={view.laborCapacity}
              productMetadata={view.productMetadata}
              externalCosts={view.externalCosts}
              isDemoMode={isDemoMode}
              onEnterDemo={handleToggleDemo}
              onNavigate={setRoute}
            />
          )}

          {route === 'economics' && (
            <QualityEconomicsScreen
              qcEvents={view.qcEvents}
              costAssumptions={view.costAssumptions}
              productMetadata={view.productMetadata}
              externalCosts={view.externalCosts}
              isDemoMode={isDemoMode}
              onSaveCostAssumption={wrapMutation(saveCostAssumption)}
              onDeleteCostAssumption={wrapMutation(deleteCostAssumption)}
              onSaveProductMetadata={wrapMutation(saveProductMetadata)}
              onDeleteProductMetadata={wrapMutation(deleteProductMetadata)}
              onSaveExternalCost={wrapMutation(saveExternalCostEntry)}
              onDeleteExternalCost={wrapMutation(deleteExternalCostEntry)}
              notify={notify}
            />
          )}

          {route === 'capacity' && (
            <ReworkCapacityScreen
              qcEvents={view.qcEvents}
              laborCapacity={view.laborCapacity}
              costAssumptions={view.costAssumptions}
              productMetadata={view.productMetadata}
              activeVersion={view.activeVersion}
              isDemoMode={isDemoMode}
              onSaveLaborCapacity={wrapMutation(saveLaborCapacity)}
              onDeleteLaborCapacity={wrapMutation(deleteLaborCapacity)}
              notify={notify}
            />
          )}

          {route === 'predictive' && (
            <PredictiveIntelligenceScreen
              qcEvents={view.qcEvents}
              laborCapacity={view.laborCapacity}
              costAssumptions={view.costAssumptions}
              productMetadata={view.productMetadata}
              activeVersion={view.activeVersion}
              kaizenReferences={state.kaizenReferences}
              isDemoMode={isDemoMode}
              onCreateKaizenReference={wrapMutation(saveKaizenReference)}
              notify={notify}
            />
          )}

          {route === 'priorisation' && (
            <PriorisationRetoucheScreen
              qcEvents={view.qcEvents}
              activeVersion={view.activeVersion}
              costAssumptions={view.costAssumptions}
              productMetadata={view.productMetadata}
              isDemoMode={isDemoMode}
              onNavigate={setRoute}
            />
          )}

          {route === 'optimisation' && (
            <OptimisationCapaciteScreen
              qcEvents={view.qcEvents}
              activeVersion={view.activeVersion}
              costAssumptions={view.costAssumptions}
              productMetadata={view.productMetadata}
              laborCapacity={view.laborCapacity}
              optimizationDecisions={state.optimizationDecisions}
              isDemoMode={isDemoMode}
              onSaveDecision={wrapMutation(saveOptimizationDecision)}
              notify={notify}
            />
          )}

          {route === 'sync-kaizen' && (
            <SyncKaizenScreen
              syncQueue={state.syncQueue}
              syncRuns={state.syncRuns}
              kaizenReferences={state.kaizenReferences}
              supabaseUser={supabaseUser}
              isDemoMode={isDemoMode}
              onEnqueueTestItem={wrapMutation(enqueueSyncItem)}
              onRunSimulatedSync={wrapMutation(runSimulatedSyncNow)}
              onRunSupabaseSync={wrapMutation(runSupabaseSyncNow)}
              onPullSupabaseQc={wrapMutation(pullAndReconcileSupabaseQc)}
              onRefreshAuth={refreshAuth}
              onResolveConflict={wrapMutation(resolveSyncConflictKeepLocal)}
              onMarkKaizenExported={wrapMutation(markKaizenReferencesExported)}
              notify={notify}
            />
          )}

          {route === 'qc-intake' && (
            <QcDataIntakeScreen
              qcImports={view.qcImports}
              qcEvents={view.qcEvents}
              qcAnnulments={view.qcAnnulments}
              isDemoMode={isDemoMode}
              onImportQcExport={wrapMutation(importValidatedQcExport)}
              onClearQcData={wrapMutation(clearAllQcData)}
              notify={notify}
            />
          )}

          {route === 'schedule' && (
            <ScheduleManagementScreen
              fieldConfig={state.fieldConfig}
              lineAliases={state.lineAliases}
              mappingProfiles={state.mappingProfiles}
              versions={state.versions}
              auditLog={state.auditLog}
              activeVersion={realActiveVersion}
              activeVersionId={state.activeVersionId}
              supabaseUser={supabaseUser}
              onSaveProfile={wrapMutation(saveMappingProfile)}
              onPublishVersion={handlePublishSchedule}
              onPushActiveSchedule={handlePushActiveSchedule}
              onRevokeVersion={wrapMutation(revokeScheduleVersion)}
              onRollbackVersion={wrapMutation(rollbackToVersion)}
              onRecordExport={wrapMutation(recordExportAuditEvent)}
              notify={notify}
            />
          )}

          {route === 'readiness' && (
            <DataReadinessScreen
              activeVersion={view.activeVersion}
              qcEvents={view.qcEvents}
              qcImports={view.qcImports}
              costAssumptions={view.costAssumptions}
              laborCapacity={view.laborCapacity}
              productMetadata={view.productMetadata}
            />
          )}

          {route === 'settings' && (
            <SettingsScreen
              fieldConfig={state.fieldConfig}
              lineAliases={state.lineAliases}
              mappingProfiles={state.mappingProfiles}
              onSaveFieldConfig={wrapMutation(saveFieldConfig)}
              onSaveLineAliases={wrapMutation(saveLineAliases)}
              onDeleteProfile={wrapMutation(deleteMappingProfile)}
              notify={notify}
            />
          )}
        </>
      )}

      <ToastList toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </AppShell>
  );
}

export default App;
