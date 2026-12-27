import React, { useState } from 'react';
import { Icons } from '../components/Icons.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import {
  SYNC_API_CONTRACT,
  getSupabaseClient,
  getSupabaseConfig,
} from '../modules/sync/index.js';
import { buildKaizenExportBundle } from '../modules/kaizen-bridge/index.js';

function downloadJson(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function SyncKaizenScreen({
  syncQueue = [],
  syncRuns = [],
  kaizenReferences = [],
  supabaseUser = null,
  isDemoMode = false,
  onEnqueueTestItem,
  onRunSimulatedSync,
  onRunSupabaseSync,
  onPullSupabaseQc,
  onRefreshAuth,
  onResolveConflict,
  onMarkKaizenExported,
  notify,
}) {
  const [tab, setTab] = useState('sync');
  const [running, setRunning] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const supaCfg = getSupabaseConfig();

  const pendingCount = syncQueue.filter((i) => i.status === 'pending' || i.status === 'failed').length;
  const conflictCount = syncQueue.filter((i) => i.status === 'conflict').length;
  const canPublishAlerts =
    supabaseUser?.role === 'quality_manager' || supabaseUser?.role === 'admin';

  const handleLogin = async (e) => {
    e.preventDefault();
    const client = getSupabaseClient();
    if (!client) return;
    setAuthBusy(true);
    const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
    setAuthBusy(false);
    if (error) notify?.(`Échec connexion : ${error.message}`, 'err');
    else {
      setPassword('');
      await onRefreshAuth?.();
      notify?.('Connecté à Supabase (alsico-internship-demo).', 'ok');
    }
  };

  const handleLogout = async () => {
    await getSupabaseClient()?.auth.signOut();
    await onRefreshAuth?.();
    notify?.('Déconnecté — retour au mode local hors ligne.', 'ok');
  };

  const handleRunSim = async (opts) => {
    if (isDemoMode) {
      notify?.('Quittez le mode démonstration pour exécuter la file réelle locale.', 'warn');
      return;
    }
    setRunning(true);
    try {
      const run = await onRunSimulatedSync(opts);
      notify?.(
        `Exécution simulée terminée (${run.status}) : ${run.stats.synced} synchro, ${run.stats.conflicts} conflits, ${run.stats.retriesExecuted} relances.`,
        run.status === 'succeeded' ? 'ok' : 'warn',
      );
    } finally {
      setRunning(false);
    }
  };

  const handleSupabasePush = async () => {
    if (isDemoMode || !supabaseUser) return;
    setRunning(true);
    try {
      const run = await onRunSupabaseSync();
      notify?.(
        `Supabase (${run.status}) : ${run.stats.synced} envoyés, ${run.stats.duplicatesSkipped} doublons, ${run.stats.conflicts} conflits, ${run.stats.failed} échecs.`,
        run.status === 'succeeded' ? 'ok' : 'warn',
      );
    } catch (err) {
      notify?.(err.message || 'Erreur Supabase.', 'err');
    } finally {
      setRunning(false);
    }
  };

  const handleSupabasePull = async () => {
    if (isDemoMode || !supabaseUser) return;
    setRunning(true);
    try {
      const stats = await onPullSupabaseQc();
      notify?.(
        `Récupéré : +${stats.eventsAdded} événements QC, +${stats.newAnnulmentsAdded} annulations, ${stats.kaizenUpdated} statuts Kaizen.`,
        'ok',
      );
    } catch (err) {
      notify?.(err.message || 'Erreur récupération Supabase.', 'err');
    } finally {
      setRunning(false);
    }
  };

  const handleExportKaizen = async () => {
    if (kaizenReferences.length === 0) return;
    const bundle = buildKaizenExportBundle(kaizenReferences);
    downloadJson(bundle, `alsico-study4-kaizen-signals-${new Date().toISOString().slice(0, 10)}.json`);
    if (!isDemoMode) {
      await onMarkKaizenExported(kaizenReferences.map((r) => r.referenceId));
    }
    notify?.(`Export JSON généré (${kaizenReferences.length} signal/signaux référencé(s)).`, 'ok');
  };

  const statusTone = (st) => {
    if (st === 'synced' || st === 'succeeded') return 'ok';
    if (st === 'duplicate-skipped') return 'cyan';
    if (st === 'conflict' || st === 'failed') return 'err';
    return 'warn';
  };

  return (
    <div className="stack-20">
      <div className="page-header">
        <div>
          <h1 className="page-title">Synchronisation hybride &amp; Kaizen</h1>
          <p className="page-subtitle">
            File hors-ligne idempotente, connexion Supabase (lorsque configurée), adaptateur de test simulé et passerelle de références vers Digital Kaizen Board.
          </p>
        </div>
        <StatusBadge tone={supaCfg.configured && supabaseUser ? 'ok' : 'warn'}>
          {supaCfg.configured && supabaseUser
            ? `Supabase · ${supabaseUser.role}`
            : supaCfg.configured
              ? 'Supabase configuré · Déconnecté'
              : 'Hors ligne · Adaptateur simulé'}
        </StatusBadge>
      </div>

      {/* Bloc Auth Supabase */}
      <div className="card">
        <div className="card-header">
          <div className="card-title-group">
            <span className="section-chip">Supabase</span>
            <div>
              <div className="card-title">Connexion au backend partagé (alsico-internship-demo)</div>
              <div className="card-desc">
                {supaCfg.configured
                  ? 'Clé publique anon uniquement — les droits d’écriture sont appliqués par PostgreSQL RLS.'
                  : 'Variables VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY non définies : la synchronisation distante reste désactivée.'}
              </div>
            </div>
          </div>
          {supabaseUser && (
            <div className="row-wrap">
              <button type="button" className="btn btn-sm" disabled={running || isDemoMode} onClick={handleSupabasePull}>
                Tirer QC + statuts Kaizen
              </button>
              <button type="button" className="btn btn-primary btn-sm" disabled={running || isDemoMode || pendingCount === 0} onClick={handleSupabasePush}>
                Pousser file vers Supabase
              </button>
              <button type="button" className="btn btn-sm" onClick={handleLogout}>
                Déconnexion
              </button>
            </div>
          )}
        </div>

        {supaCfg.configured && !supabaseUser && (
          <form onSubmit={handleLogin} className="row-wrap">
            <input className="input input-sm" style={{ maxWidth: 240 }} type="email" required placeholder="Email compte démo…" value={email} onChange={(e) => setEmail(e.target.value)} />
            <input className="input input-sm" style={{ maxWidth: 200 }} type="password" required placeholder="Mot de passe…" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="submit" className="btn btn-primary btn-sm" disabled={authBusy}>
              {authBusy ? 'Connexion…' : 'Se connecter'}
            </button>
          </form>
        )}

        {supabaseUser && (
          <div className="kv-grid" style={{ marginTop: 8 }}>
            <div className="kv-item">
              <div className="kv-label">Compte</div>
              <div className="kv-value">{supabaseUser.email}</div>
            </div>
            <div className="kv-item">
              <div className="kv-label">Rôle RLS actif</div>
              <div className="kv-value mono">{supabaseUser.role}</div>
            </div>
            <div className="kv-item">
              <div className="kv-label">Publication alertes</div>
              <div className="kv-value">{canPublishAlerts ? 'Autorisée (quality_manager / admin)' : 'Lecture seule (RLS)'}</div>
            </div>
          </div>
        )}
      </div>

      <div className="tab-bar">
        <button type="button" className={`tab-btn ${tab === 'sync' ? 'active' : ''}`} onClick={() => setTab('sync')}>
          <Icons.Activity width={15} height={15} />
          File &amp; Exécutions ({syncQueue.length})
        </button>
        <button type="button" className={`tab-btn ${tab === 'kaizen' ? 'active' : ''}`} onClick={() => setTab('kaizen')}>
          <Icons.ShieldCheck width={15} height={15} />
          Références Kaizen ({kaizenReferences.length})
        </button>
        <button type="button" className={`tab-btn ${tab === 'contract' ? 'active' : ''}`} onClick={() => setTab('contract')}>
          <Icons.Lock width={15} height={15} />
          Contrat API v1.0.0
        </button>
      </div>

      {tab === 'sync' && (
        <div className="stack-20">
          <div className="card">
            <div className="row-between" style={{ marginBottom: 14 }}>
              <div className="row-wrap">
                <StatusBadge tone="neutral">En attente / échec : {pendingCount}</StatusBadge>
                <StatusBadge tone={conflictCount > 0 ? 'err' : 'neutral'}>Conflits : {conflictCount}</StatusBadge>
              </div>
              <div className="row-wrap">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={isDemoMode}
                  onClick={() =>
                    onEnqueueTestItem({
                      entityType: 'cost-assumption',
                      entityKey: `TEST-ITEM-${Date.now().toString().slice(-4)}`,
                      localRevision: 1,
                      payload: { label: 'Test idempotence local', value: 12.5, unit: 'TND/h', isActual: false },
                    }).then((r) =>
                      notify?.(
                        r.duplicateBlocked ? 'Doublon bloqué par clé d’idempotence.' : 'Élément de test ajouté en file.',
                        r.duplicateBlocked ? 'warn' : 'ok',
                      ),
                    )
                  }
                >
                  + Élément de test
                </button>
                <button type="button" className="btn btn-sm" disabled={isDemoMode || running || pendingCount === 0} onClick={() => handleRunSim({ simulateTransientFail: true })}>
                  Tester relance (503)
                </button>
                <button type="button" className="btn btn-sm" disabled={isDemoMode || running || pendingCount === 0} onClick={() => handleRunSim({ simulateConflict: true })}>
                  Tester conflit (409)
                </button>
                <button type="button" className="btn btn-sm" disabled={isDemoMode || running || pendingCount === 0} onClick={() => handleRunSim({})}>
                  Exécuter synchro simulée
                </button>
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Type</th><th>Entité</th><th>Rév.</th><th>Statut</th><th>Essais</th><th>Clé d’idempotence</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {syncQueue.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-subtle)', padding: 20 }}>File vide. Validez une recommandation ou créez une référence Kaizen pour alimenter la file.</td></tr>
                  ) : (
                    syncQueue.map((item) => (
                      <tr key={item.queueId}>
                        <td className="mono">{item.entityType}</td>
                        <td className="mono" style={{ fontWeight: 700, color: '#fff' }}>{item.entityKey}</td>
                        <td className="mono">r{item.localRevision}</td>
                        <td><StatusBadge tone={statusTone(item.status)}>{item.status}</StatusBadge></td>
                        <td className="mono">{item.attempts}/{item.maxAttempts}</td>
                        <td className="mono text-subtle" style={{ fontSize: 11 }}>{item.idempotencyKey}</td>
                        <td>
                          {item.status === 'conflict' && !isDemoMode && (
                            <button type="button" className="btn btn-sm" onClick={() => onResolveConflict(item.queueId).then(() => notify?.('Conflit résolu (révision incrémentée).', 'ok'))}>
                              Résoudre (+rév)
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-title" style={{ marginBottom: 12 }}>Historique des exécutions ({syncRuns.length})</div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Date</th><th>Mode</th><th>Statut</th><th>Synchro</th><th>Doublons</th><th>Conflits</th><th>Relances</th><th>Échecs</th></tr>
                </thead>
                <tbody>
                  {syncRuns.length === 0 ? (
                    <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-subtle)', padding: 18 }}>Aucune exécution enregistrée.</td></tr>
                  ) : (
                    syncRuns.map((r) => (
                      <tr key={r.runId}>
                        <td className="mono text-secondary" style={{ fontSize: 11.5 }}>{new Date(r.startedAt).toLocaleString('fr-FR')}</td>
                        <td><StatusBadge tone={r.isSimulated ? 'warn' : 'ok'}>{r.isSimulated ? 'SIMULÉ' : 'SUPABASE'}</StatusBadge></td>
                        <td><StatusBadge tone={statusTone(r.status)}>{r.status}</StatusBadge></td>
                        <td className="mono">{r.stats.synced}</td>
                        <td className="mono">{r.stats.duplicatesSkipped}</td>
                        <td className="mono">{r.stats.conflicts}</td>
                        <td className="mono">{r.stats.retriesExecuted}</td>
                        <td className="mono">{r.stats.failed}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'kaizen' && (
        <div className="card">
          <div className="card-header">
            <div className="card-title-group">
              <span className="section-chip">Passerelle</span>
              <div>
                <div className="card-title">Références de signaux pour Digital Kaizen Board</div>
                <div className="card-desc">
                  Study 4 détecte et explique ; Kaizen gère les 5 Pourquoi, Ishikawa, actions correctives et PDCA.
                </div>
              </div>
            </div>
            <button type="button" className="btn btn-primary btn-sm" disabled={kaizenReferences.length === 0} onClick={handleExportKaizen}>
              <Icons.Download width={14} height={14} />
              Exporter JSON Kaizen
            </button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Référence</th><th>Alerte</th><th>Entité</th><th>Écart</th><th>Sévérité</th><th>Statut Kaizen</th></tr>
              </thead>
              <tbody>
                {kaizenReferences.length === 0 ? (
                  <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-subtle)', padding: 20 }}>Aucune référence créée. Transférez une alerte depuis « Intelligence prédictive ».</td></tr>
                ) : (
                  kaizenReferences.map((ref) => (
                    <tr key={ref.referenceId}>
                      <td className="mono" style={{ fontSize: 11.5 }}>{ref.referenceId}</td>
                      <td style={{ fontWeight: 700, color: '#fff' }}>{ref.title}</td>
                      <td>{ref.affectedEntity}</td>
                      <td className="mono">{ref.magnitude}</td>
                      <td><StatusBadge tone={ref.severity === 'critical' ? 'err' : 'warn'}>{ref.severity}</StatusBadge></td>
                      <td>
                        <StatusBadge tone={ref.handoffStatus === 'acknowledged-kaizen' || ref.handoffStatus === 'exported-json' ? 'ok' : 'cyan'}>
                          {ref.kaizenSummary || ref.handoffStatus}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'contract' && (
        <div className="card">
          <div className="card-title" style={{ marginBottom: 12 }}>Spécification versionnée ({SYNC_API_CONTRACT.format} v{SYNC_API_CONTRACT.contractVersion})</div>
          <div className="stack-12" style={{ marginBottom: 14 }}>
            {Object.entries(SYNC_API_CONTRACT.endpointsSpec).map(([k, v]) => (
              <div key={k} className="kv-item">
                <div className="kv-label">{k}</div>
                <div className="mono" style={{ fontSize: 12 }}>{v}</div>
              </div>
            ))}
          </div>
          <ul style={{ paddingLeft: 18, color: 'var(--text-secondary)', fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {SYNC_API_CONTRACT.guarantees.map((g) => <li key={g}>{g}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
