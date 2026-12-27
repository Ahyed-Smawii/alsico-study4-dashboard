import React, { useMemo, useState } from 'react';
import { Icons } from '../components/Icons.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import {
  buildRetouchOrderCandidates,
  compareAllocationScenarios,
  createNeutralEqualWeights,
  deriveTeamsFromCapacity,
  prioritizeRetouchOrders,
} from '../modules/optimization/index.js';
import { summarizeCostConfigReadiness } from '../modules/analytics/index.js';

export function OptimisationCapaciteScreen({
  qcEvents = [],
  activeVersion = null,
  costAssumptions = [],
  productMetadata = [],
  laborCapacity = [],
  optimizationDecisions = [],
  isDemoMode = false,
  onSaveDecision,
  notify,
}) {
  const [selectedScenarioId, setSelectedScenarioId] = useState('priorite-stricte');
  const [decisionNote, setDecisionNote] = useState('');
  const [teamOverrides, setTeamOverrides] = useState({});

  const currency = useMemo(
    () => summarizeCostConfigReadiness(costAssumptions).currency,
    [costAssumptions],
  );

  const prioritized = useMemo(() => {
    const { candidates } = buildRetouchOrderCandidates({
      events: qcEvents,
      activeScheduleVersion: activeVersion,
      costAssumptions,
      productMetadata,
    });
    return prioritizeRetouchOrders({
      orders: candidates,
      weights: createNeutralEqualWeights(),
      currency,
    }).rankedOrders;
  }, [qcEvents, activeVersion, costAssumptions, productMetadata, currency]);

  const baseTeams = useMemo(
    () => deriveTeamsFromCapacity({ laborCapacity, orders: prioritized }),
    [laborCapacity, prioritized],
  );

  const effectiveTeams = useMemo(
    () =>
      baseTeams.map((t) => ({
        ...t,
        availableHours:
          teamOverrides[t.id] !== undefined && Number.isFinite(Number(teamOverrides[t.id]))
            ? Math.max(0, Number(teamOverrides[t.id]))
            : t.availableHours,
      })),
    [baseTeams, teamOverrides],
  );

  const comparison = useMemo(
    () => compareAllocationScenarios({ orders: prioritized, teams: effectiveTeams }),
    [prioritized, effectiveTeams],
  );

  const activeResult =
    comparison.results.find((r) => r.scenario.id === selectedScenarioId) ||
    comparison.results[1] ||
    comparison.results[0] ||
    null;

  const handleDecision = async (status) => {
    if (!activeResult) return;
    if (isDemoMode) {
      notify?.('Quittez le mode démonstration pour enregistrer une décision réelle dans IndexedDB.', 'warn');
      return;
    }
    await onSaveDecision({
      scenarioId: activeResult.scenario.id,
      scenarioName: activeResult.scenario.name,
      status,
      summary: activeResult.summary,
      allocationsCount: activeResult.allocations.length,
      note: decisionNote.trim(),
      modifiesProductionPlanAutomatically: false,
    });
    setDecisionNote('');
    notify?.(
      status === 'validated'
        ? 'Recommandation validée et ajoutée à la file de synchronisation hybride (sans modification automatique du planning).'
        : 'Recommandation rejetée et tracée dans le journal d’audit.',
      status === 'validated' ? 'ok' : 'warn',
    );
  };

  return (
    <div className="stack-20">
      <div className="page-header">
        <div>
          <h1 className="page-title">Optimisation de la capacité</h1>
          <p className="page-subtitle">
            Propose une répartition réaliste de la charge de retouche entre chaînes/équipes selon la capacité disponible, la priorité et les échéances.
            Aucune recommandation ne modifie automatiquement le planning de production.
          </p>
        </div>
        <StatusBadge tone="cyan">Validation humaine requise</StatusBadge>
      </div>

      {prioritized.length === 0 || effectiveTeams.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 36, color: 'var(--text-secondary)' }}>
          {prioritized.length === 0
            ? 'Aucun ordre de retouche priorisé disponible. Importez un export QC et configurez les durées de retouche.'
            : 'Aucune capacité horaire disponible n’est configurée. Ajoutez les heures de main-d’œuvre directe dans « Rework & Capacity ».'}
        </div>
      ) : (
        <>
          {/* Comparaison des scénarios */}
          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Scénarios</span>
                <div className="card-title">Comparaison côte à côte (vs. référence actuelle)</div>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Scénario</th>
                    <th>Faisabilité</th>
                    <th>OF alloués</th>
                    <th>Non alloué (h)</th>
                    <th>Surcharge (h)</th>
                    <th>OF à risque</th>
                    <th>Util. max</th>
                    <th>Réaffectés</th>
                    <th>Δ surcharge</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.comparisons.map((c) => {
                    const selected = c.scenarioId === selectedScenarioId;
                    return (
                      <tr
                        key={c.scenarioId}
                        onClick={() => setSelectedScenarioId(c.scenarioId)}
                        style={{
                          cursor: 'pointer',
                          background: selected ? 'rgba(14, 165, 232, 0.09)' : undefined,
                        }}
                      >
                        <td style={{ fontWeight: 700, color: '#fff' }}>{c.scenarioName}</td>
                        <td>
                          <StatusBadge tone={c.feasible ? 'ok' : c.totalOverloadHours > 0 ? 'err' : 'warn'}>
                            {c.feasible ? 'Faisable' : 'Contraint'}
                          </StatusBadge>
                        </td>
                        <td className="mono">{c.allocatedOrders}</td>
                        <td className="mono">{c.unallocatedHours.toFixed(1)} h</td>
                        <td className="mono" style={{ color: c.totalOverloadHours > 0 ? '#f87171' : '#4ade80' }}>
                          {c.totalOverloadHours.toFixed(1)} h
                        </td>
                        <td className="mono">{c.atRiskOrdersCount}</td>
                        <td className="mono">{c.maxTeamUtilizationPct.toFixed(1)}%</td>
                        <td className="mono">{c.reallocatedOrdersCount}</td>
                        <td className="mono">
                          {c.deltaVsBaseline
                            ? `${c.deltaVsBaseline.overloadHoursDelta > 0 ? '+' : ''}${c.deltaVsBaseline.overloadHoursDelta.toFixed(1)} h`
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Capacité disponible par chaîne (ajustement de simulation locale) */}
          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Capacités</span>
                <div>
                  <div className="card-title">Allocation horaire par équipe / chaîne ({activeResult.scenario.name})</div>
                  <div className="card-desc">
                    Ajustez temporairement la capacité horaire ci-dessous pour tester la sensibilité (sans écraser vos données sauvegardées).
                  </div>
                </div>
              </div>
              {baseTeams.some((t) => t.source === 'derived-equal-split-from-site-total') && (
                <StatusBadge tone="warn">Répartition égale depuis total site</StatusBadge>
              )}
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Chaîne / Équipe</th>
                    <th>Capacité dispo (h)</th>
                    <th>Heures allouées</th>
                    <th>Capacité restante</th>
                    <th>Utilisation</th>
                    <th>Surcharge</th>
                    <th>OF affectés</th>
                  </tr>
                </thead>
                <tbody>
                  {activeResult.teams.map((t) => (
                    <tr key={t.id}>
                      <td style={{ fontWeight: 700, color: '#fff' }}>{t.label}</td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          className="input input-sm mono"
                          style={{ width: 92 }}
                          value={teamOverrides[t.id] ?? t.availableHours}
                          onChange={(e) => setTeamOverrides((p) => ({ ...p, [t.id]: e.target.value }))}
                        />
                      </td>
                      <td className="mono">{t.allocatedHours.toFixed(1)} h</td>
                      <td className="mono">{t.remainingHours.toFixed(1)} h</td>
                      <td className="mono">
                        <StatusBadge tone={t.overloadHours > 0 ? 'err' : t.utilizationPct >= 85 ? 'warn' : 'ok'}>
                          {t.utilizationPct.toFixed(1)}%
                        </StatusBadge>
                      </td>
                      <td className="mono" style={{ color: t.overloadHours > 0 ? '#f87171' : 'var(--text-subtle)' }}>
                        {t.overloadHours > 0 ? `+${t.overloadHours.toFixed(1)} h` : '0.0 h'}
                      </td>
                      <td className="mono text-secondary" style={{ fontSize: 11.5 }}>
                        {t.assignedOrders.length > 0 ? t.assignedOrders.join(', ') : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Allocation détaillée + non alloués / à risque */}
          <div className="grid-2" style={{ gridTemplateColumns: '1.35fr 1fr', alignItems: 'start' }}>
            <div className="card">
              <div className="card-title" style={{ marginBottom: 12 }}>
                Proposition d’affectation par ordre ({activeResult.allocations.length})
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>OF</th>
                      <th>Origine → Cible</th>
                      <th>Charge</th>
                      <th>Score</th>
                      <th>Justification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeResult.allocations.map((a) => (
                      <tr key={a.orderNumber}>
                        <td className="mono" style={{ fontWeight: 700, color: '#fff' }}>{a.orderNumber}</td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {a.homeLine} →{' '}
                          <strong style={{ color: a.reallocated ? '#93c5fd' : '#fff' }}>
                            {a.assignedLineLabel}
                          </strong>
                        </td>
                        <td className="mono">{a.workloadHours.toFixed(1)} h</td>
                        <td className="mono">{a.priorityScore?.toFixed(1) ?? '—'}</td>
                        <td className="text-secondary" style={{ fontSize: 12 }}>{a.justification}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="stack-16">
              <div className="card">
                <div className="card-title" style={{ marginBottom: 10 }}>
                  Charge non allouée ({activeResult.unallocatedOrders.length})
                </div>
                {activeResult.unallocatedOrders.length === 0 ? (
                  <div className="text-secondary" style={{ fontSize: 12.5 }}>
                    Tous les ordres avec charge estimée ont pu être affectés.
                  </div>
                ) : (
                  <div className="stack-12">
                    {activeResult.unallocatedOrders.map((u) => (
                      <div key={u.orderNumber} className="alert-card warning">
                        <div className="row-between">
                          <span className="mono" style={{ fontWeight: 700, color: '#fff' }}>{u.orderNumber}</span>
                          <span className="mono">{u.workloadHours !== null ? `${u.workloadHours.toFixed(1)} h` : '—'}</span>
                        </div>
                        <div className="text-secondary" style={{ fontSize: 12 }}>{u.reason}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="card">
                <div className="card-title" style={{ marginBottom: 10 }}>
                  Ordres à risque ({activeResult.atRiskOrders.length})
                </div>
                {activeResult.atRiskOrders.length === 0 ? (
                  <div className="text-secondary" style={{ fontSize: 12.5 }}>Aucun ordre à risque détecté sur ce scénario.</div>
                ) : (
                  <div className="stack-12">
                    {activeResult.atRiskOrders.map((r, i) => (
                      <div key={`${r.orderNumber}-${i}`} className="alert-card critical">
                        <div className="row-between">
                          <span className="mono" style={{ fontWeight: 700, color: '#fff' }}>{r.orderNumber}</span>
                          <span className="mono">{r.workloadHours} h</span>
                        </div>
                        <div className="text-secondary" style={{ fontSize: 12 }}>{r.reason}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Décision humaine */}
          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Décision</span>
                <div>
                  <div className="card-title">Valider ou rejeter la recommandation</div>
                  <div className="card-desc">
                    La décision est journalisée dans Study 4 et mise en file de synchronisation hybride. Le planning actif n’est jamais modifié automatiquement.
                  </div>
                </div>
              </div>
            </div>
            <div className="row-wrap" style={{ marginBottom: 14 }}>
              <input
                type="text"
                className="input"
                style={{ flex: 1, minWidth: 260 }}
                placeholder="Commentaire superviseur / justification (optionnel)…"
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
              />
              <button type="button" className="btn btn-primary" disabled={isDemoMode} onClick={() => handleDecision('validated')}>
                <Icons.CheckCircle width={15} height={15} />
                Valider la recommandation
              </button>
              <button type="button" className="btn btn-danger" disabled={isDemoMode} onClick={() => handleDecision('rejected')}>
                <Icons.X width={15} height={15} />
                Rejeter
              </button>
            </div>

            {optimizationDecisions.length > 0 && (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Date</th><th>Scénario</th><th>Statut</th><th>OF alloués</th><th>Note</th></tr>
                  </thead>
                  <tbody>
                    {optimizationDecisions.slice(0, 6).map((d) => (
                      <tr key={d.decisionId}>
                        <td className="mono text-secondary" style={{ fontSize: 11.5 }}>{new Date(d.createdAt).toLocaleString()}</td>
                        <td style={{ fontWeight: 600, color: '#fff' }}>{d.scenarioName}</td>
                        <td><StatusBadge tone={d.status === 'validated' ? 'ok' : 'err'}>{d.status === 'validated' ? 'Validée' : 'Rejetée'}</StatusBadge></td>
                        <td className="mono">{d.allocationsCount}</td>
                        <td className="text-secondary" style={{ fontSize: 12 }}>{d.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
