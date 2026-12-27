import React, { useMemo, useState } from 'react';
import { Icons } from '../components/Icons.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import {
  PRIORITY_CRITERIA,
  buildRetouchOrderCandidates,
  createNeutralEqualWeights,
  prioritizeRetouchOrders,
  validatePriorityWeights,
} from '../modules/optimization/index.js';
import { summarizeCostConfigReadiness } from '../modules/analytics/index.js';

export function PriorisationRetoucheScreen({
  qcEvents = [],
  activeVersion = null,
  costAssumptions = [],
  productMetadata = [],
  isDemoMode = false,
  onNavigate,
}) {
  const [weights, setWeights] = useState(createNeutralEqualWeights);
  const [severityMap, setSeverityMap] = useState({});
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [horizonDays, setHorizonDays] = useState(30);

  const currency = useMemo(
    () => summarizeCostConfigReadiness(costAssumptions).currency,
    [costAssumptions],
  );

  const weightCheck = useMemo(() => validatePriorityWeights(weights), [weights]);

  const { candidates, referenceDate } = useMemo(
    () =>
      buildRetouchOrderCandidates({
        events: qcEvents,
        activeScheduleVersion: activeVersion,
        costAssumptions,
        productMetadata,
        defectSeverityMap: severityMap,
      }),
    [qcEvents, activeVersion, costAssumptions, productMetadata, severityMap],
  );

  const result = useMemo(
    () =>
      prioritizeRetouchOrders({
        orders: candidates,
        weights,
        maxUrgencyHorizonDays: horizonDays,
        currency,
      }),
    [candidates, weights, horizonDays, currency],
  );

  const observedDefects = useMemo(() => {
    const s = new Set();
    for (const c of candidates) {
      for (const d of c.uniqueDefects || []) s.add(d);
    }
    return [...s].sort();
  }, [candidates]);

  const updateWeight = (key, raw) => {
    const num = raw === '' ? 0 : Number(raw);
    setWeights((prev) => ({ ...prev, [key]: Number.isFinite(num) ? num : prev[key] }));
  };

  const tierTone = (tier) => {
    if (tier === 'critique') return 'err';
    if (tier === 'elevee') return 'warn';
    if (tier === 'moderee') return 'cyan';
    return 'neutral';
  };

  const inspected =
    result.rankedOrders.find((o) => o.orderNumber === selectedOrder) ||
    result.rankedOrders[0] ||
    null;

  return (
    <div className="stack-20">
      <div className="page-header">
        <div>
          <h1 className="page-title">Priorisation des ordres de retouche</h1>
          <p className="page-subtitle">
            Classement multicritère transparent et explicable des ordres présentant des retouches ou rejets.
            Aucun poids n’est imposé comme validé par ALSICO : chaque critère reste configurable.
          </p>
        </div>
        <div className="row-wrap">
          <StatusBadge tone="warn">Pondérations non approuvées</StatusBadge>
          {candidates.length > 0 && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate?.('optimisation')}>
              Ouvrir l’optimisation capacité →
            </button>
          )}
        </div>
      </div>

      {/* Pondérations configurables */}
      <div className="card">
        <div className="card-header">
          <div className="card-title-group">
            <span className="section-chip">Pondérations</span>
            <div>
              <div className="card-title">Critères du score de priorité (somme exigée = 1,000)</div>
              <div className="card-desc">
                Modèle initial neutre (poids égaux). Ajustez selon vos priorités atelier ; les critères manquants sont exclus et signalés plutôt que simulés.
              </div>
            </div>
          </div>
          <div className="row-wrap">
            <StatusBadge tone={weightCheck.valid ? 'ok' : 'err'}>
              Σ = {weightCheck.sum.toFixed(4)}
            </StatusBadge>
            <button type="button" className="btn btn-sm" onClick={() => setWeights(createNeutralEqualWeights())}>
              Réinitialiser (poids égaux)
            </button>
          </div>
        </div>

        <div className="grid-3" style={{ marginBottom: 14 }}>
          {PRIORITY_CRITERIA.map((crit) => (
            <div key={crit.key} className="kv-item">
              <div className="row-between" style={{ marginBottom: 4 }}>
                <label className="field-label" style={{ marginBottom: 0 }}>{crit.label}</label>
                <span className="mono text-subtle" style={{ fontSize: 11 }}>
                  {Math.round((Number(weights[crit.key]) || 0) * 100)}%
                </span>
              </div>
              <input
                type="number"
                step="0.05"
                min="0"
                max="1"
                className="input input-sm mono"
                value={weights[crit.key]}
                onChange={(e) => updateWeight(crit.key, e.target.value)}
              />
              <div className="text-subtle" style={{ fontSize: 11, marginTop: 4 }}>{crit.description}</div>
            </div>
          ))}
        </div>

        <div className="row-between">
          <div className="row-wrap">
            <label className="field-label" style={{ marginBottom: 0 }}>Horizon d’urgence (jours) :</label>
            <input
              type="number"
              min="1"
              max="180"
              className="input input-sm mono"
              style={{ width: 90 }}
              value={horizonDays}
              onChange={(e) => setHorizonDays(Math.max(1, Number(e.target.value) || 30))}
            />
            <span className="text-subtle" style={{ fontSize: 12 }}>
              Date de référence : <span className="mono">{referenceDate}</span>
            </span>
          </div>
        </div>

        {!weightCheck.valid && (
          <div className="banner banner-err" style={{ marginTop: 14 }}>
            <Icons.AlertTriangle width={18} height={18} style={{ color: '#f87171', flexShrink: 0 }} />
            <div>
              <div className="banner-title">Pondérations invalides — calcul suspendu</div>
              <div className="banner-body">{weightCheck.errors.join(' ')}</div>
            </div>
          </div>
        )}
      </div>

      {/* Catalogue optionnel de sévérité des défauts */}
      {observedDefects.length > 0 && (
        <div className="card">
          <div className="card-header">
            <div className="card-title-group">
              <span className="section-chip">Sévérité</span>
              <div>
                <div className="card-title">Sévérité métier des défauts observés (optionnel, échelle 1–5)</div>
                <div className="card-desc">Sans saisie, Study 4 utilise explicitement un proxy fondé sur les taux de rejet/retouche observés.</div>
              </div>
            </div>
          </div>
          <div className="row-wrap">
            {observedDefects.map((defId) => (
              <div key={defId} className="row-wrap" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: 8, padding: '5px 10px' }}>
                <span className="mono" style={{ fontSize: 12 }}>{defId}</span>
                <select
                  className="select select-sm"
                  style={{ width: 85 }}
                  value={severityMap[defId] || ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    setSeverityMap((p) => {
                      const next = { ...p };
                      if (!v) delete next[defId];
                      else next[defId] = Number(v);
                      return next;
                    });
                  }}
                >
                  <option value="">Proxy</option>
                  <option value="1">1 (min.)</option>
                  <option value="2">2</option>
                  <option value="3">3 (moy.)</option>
                  <option value="4">4</option>
                  <option value="5">5 (crit.)</option>
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tableau de classement */}
      {candidates.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 36, color: 'var(--text-secondary)' }}>
          Aucun ordre de retouche ou de rejet détecté dans les données QC actuelles.
          Importez un export QC autorisé ou activez l’aperçu fictif pour tester le moteur de priorisation.
        </div>
      ) : (
        <div className="grid-2" style={{ gridTemplateColumns: '1.45fr 1fr', alignItems: 'start' }}>
          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Classement</span>
                <div className="card-title">Ordres classés ({result.rankedOrders.length})</div>
              </div>
              {isDemoMode && <StatusBadge tone="warn">Données fictives</StatusBadge>}
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Rang</th>
                    <th>OF / Produit</th>
                    <th>Chaîne</th>
                    <th>Échéance</th>
                    <th>Charge est.</th>
                    <th>Score</th>
                    <th>Complétude</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rankedOrders.map((o) => {
                    const active = inspected?.orderNumber === o.orderNumber;
                    return (
                      <tr
                        key={o.orderNumber}
                        onClick={() => setSelectedOrder(o.orderNumber)}
                        style={{
                          cursor: 'pointer',
                          background: active ? 'rgba(14, 165, 232, 0.09)' : undefined,
                        }}
                      >
                        <td className="mono" style={{ fontWeight: 800, color: '#fff' }}>#{o.rank}</td>
                        <td>
                          <div className="mono" style={{ fontWeight: 700, color: '#fff' }}>{o.orderNumber}</div>
                          <div className="text-subtle" style={{ fontSize: 11 }}>{o.productReference}</div>
                        </td>
                        <td>{o.productionLine}</td>
                        <td className="mono">
                          {o.dueDate ? `${o.dueDate} (J${o.daysToDue >= 0 ? `+${o.daysToDue}` : o.daysToDue})` : '—'}
                        </td>
                        <td className="mono">{o.estimatedRetouchHours !== null ? `${o.estimatedRetouchHours.toFixed(1)} h` : '—'}</td>
                        <td>
                          <StatusBadge tone={tierTone(o.tier)}>
                            {o.priorityScore.toFixed(1)} · {o.tier}
                          </StatusBadge>
                        </td>
                        <td className="mono">{o.dataCompletenessPct}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Panneau d’explicabilité */}
          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Explicabilité</span>
                <div className="card-title">
                  {inspected ? `Détail : ${inspected.orderNumber}` : 'Sélectionnez un ordre'}
                </div>
              </div>
            </div>

            {inspected && (
              <div className="stack-16">
                <div className="banner banner-info">
                  <Icons.Info width={16} height={16} style={{ color: '#60a5fa', flexShrink: 0, marginTop: 2 }} />
                  <div className="banner-body" style={{ color: 'var(--text-primary)' }}>
                    {inspected.explanation}
                  </div>
                </div>

                <div className="table-wrap">
                  <table className="data-table" style={{ minWidth: 0 }}>
                    <thead>
                      <tr>
                        <th>Critère</th>
                        <th>Valeur</th>
                        <th>Poids</th>
                        <th>Points</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inspected.criteriaBreakdown.map((c) => (
                        <tr key={c.key}>
                          <td>
                            <div style={{ fontWeight: 600, color: '#fff' }}>{c.label}</div>
                            {c.excludedMissing && (
                              <span className="text-subtle" style={{ fontSize: 10.5 }}>Exclu (manquant)</span>
                            )}
                          </td>
                          <td className="mono" style={{ fontSize: 11.5 }}>{c.rawDisplay}</td>
                          <td className="mono">{Math.round(c.weight * 100)}%</td>
                          <td className="mono" style={{ fontWeight: 700, color: c.excludedMissing ? 'var(--text-muted)' : '#93c5fd' }}>
                            {c.excludedMissing ? '—' : c.contributionPoints.toFixed(1)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="kv-grid">
                  <div className="kv-item">
                    <div className="kv-label">Taux retouche (1er pass)</div>
                    <div className="kv-value mono">{inspected.reworkRate}%</div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-label">Quantité planifiée</div>
                    <div className="kv-value mono">
                      {inspected.quantityReliable ? `${inspected.affectedQuantity} pcs (fiable)` : 'Non fiable / exclue'}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
