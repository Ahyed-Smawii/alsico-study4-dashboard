import React, { useMemo, useState } from 'react';
import { Icons } from '../components/Icons.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { ProvenanceTag } from '../components/DataProvenance.jsx';
import { LineChart } from '../components/Charts.jsx';
import {
  ML_READINESS_THRESHOLDS,
  detectOperationalAnomalies,
  runPredictiveForecasting,
} from '../modules/analytics/index.js';
import { buildKaizenSignalReference } from '../modules/kaizen-bridge/index.js';

export function PredictiveIntelligenceScreen({
  qcEvents = [],
  laborCapacity = [],
  costAssumptions = [],
  productMetadata = [],
  activeVersion = null,
  kaizenReferences = [],
  isDemoMode = false,
  onCreateKaizenReference,
  notify,
}) {
  const [tab, setTab] = useState('anomalies');
  const [sevFilter, setSevFilter] = useState('all');

  const forecast = useMemo(
    () =>
      runPredictiveForecasting({
        events: qcEvents,
        costAssumptions,
        productMetadata,
        activeScheduleVersion: activeVersion,
      }),
    [qcEvents, costAssumptions, productMetadata, activeVersion],
  );

  const anomalies = useMemo(
    () =>
      detectOperationalAnomalies({
        events: qcEvents,
        laborCapacity,
        costAssumptions,
        productMetadata,
        activeScheduleVersion: activeVersion,
      }),
    [qcEvents, laborCapacity, costAssumptions, productMetadata, activeVersion],
  );

  const filteredAlerts =
    sevFilter === 'all'
      ? anomalies.alerts
      : anomalies.alerts.filter((a) => a.severity === sevFilter);

  const ss = forecast.sampleSummary;
  const evtPct = Math.min(100, Math.round((ss.firstPassEvents / ML_READINESS_THRESHOLDS.minFirstPassEvents) * 100));
  const dayPct = Math.min(100, Math.round((ss.productionDays / ML_READINESS_THRESHOLDS.minProductionDays) * 100));

  const sevLabel = (sv) => (sv === 'critical' ? 'CRITIQUE' : sv === 'warning' ? 'ALERTE' : 'INFO');

  return (
    <div className="stack-20">
      <div className="page-header">
        <div>
          <h1 className="page-title">Intelligence prédictive &amp; anomalies</h1>
          <p className="page-subtitle">
            Modèles statistiques de référence, validation chronologique sans fuite de données, seuil de maturité ML et alertes opérationnelles interprétables.
          </p>
        </div>
        <ProvenanceTag kind={isDemoMode ? 'demo' : 'simulation'} />
      </div>

      <div className="tab-bar">
        <button type="button" className={`tab-btn ${tab === 'anomalies' ? 'active' : ''}`} onClick={() => setTab('anomalies')}>
          <Icons.AlertTriangle width={15} height={15} />
          Alertes d’anomalies ({anomalies.summary.total})
        </button>
        <button type="button" className={`tab-btn ${tab === 'forecast' ? 'active' : ''}`} onClick={() => setTab('forecast')}>
          <Icons.Sparkles width={15} height={15} />
          Prévision &amp; évaluation
        </button>
      </div>

      {tab === 'anomalies' && (
        <div className="stack-20">
          <div className="banner banner-info">
            <Icons.Info width={18} height={18} style={{ color: '#60a5fa', flexShrink: 0, marginTop: 2 }} />
            <div>
              <div className="banner-title">Détection statistique interprétable — aucune causalité affirmée</div>
              <div className="banner-body">
                Les seuils (médiane/MAD, z-score, erreur binomiale, ratio de capacité) signalent des écarts à examiner. L’analyse des causes racines (SPC, 5 Pourquoi, Ishikawa, PDCA) relève exclusivement de Digital Kaizen Board.
              </div>
            </div>
          </div>

          <div className="row-wrap">
            {['all', 'critical', 'warning', 'info'].map((sv) => (
              <button
                key={sv}
                type="button"
                className={`btn btn-sm ${sevFilter === sv ? 'btn-primary' : ''}`}
                onClick={() => setSevFilter(sv)}
              >
                {sv === 'all' ? `Toutes (${anomalies.summary.total})` : `${sevLabel(sv)} (${anomalies.summary[sv]})`}
              </button>
            ))}
          </div>

          {filteredAlerts.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', padding: 36, color: 'var(--text-secondary)' }}>
              {anomalies.status === 'insufficient-data'
                ? 'Au moins 15 événements de contrôle 1er passage sont requis pour établir une base statistique fiable.'
                : 'Aucune anomalie ne correspond au niveau de sévérité sélectionné.'}
            </div>
          ) : (
            <div className="stack-12">
              {filteredAlerts.map((a) => (
                <div key={a.id} className={`alert-card ${a.severity}`}>
                  <div className="row-between">
                    <div className="row-wrap">
                      <StatusBadge tone={a.severity === 'critical' ? 'err' : a.severity === 'warning' ? 'warn' : 'cyan'}>
                        {sevLabel(a.severity)}
                      </StatusBadge>
                      <strong style={{ color: '#fff', fontSize: 14 }}>{a.title}</strong>
                    </div>
                    <div className="row-wrap">
                      <StatusBadge tone="neutral">Confiance : {a.confidence === 'High' ? 'Élevée' : 'Moyenne'}</StatusBadge>
                      <span className="mono text-subtle" style={{ fontSize: 11.5 }}>{a.detectionDate}</span>
                    </div>
                  </div>
                  <div className="alert-grid">
                    <div>
                      <div className="kv-label">Entité concernée</div>
                      <div>{a.affectedEntity}</div>
                    </div>
                    <div>
                      <div className="kv-label">Mesure</div>
                      <div className="mono" style={{ fontWeight: 700, color: '#fff' }}>{a.measurement}</div>
                    </div>
                    <div>
                      <div className="kv-label">Référence (baseline)</div>
                      <div className="mono">{a.baseline}</div>
                    </div>
                    <div>
                      <div className="kv-label">Ampleur de l’écart</div>
                      <div className="mono" style={{ color: a.severity === 'critical' ? '#f87171' : '#fbbf24' }}>{a.magnitude}</div>
                    </div>
                  </div>
                  <div className="row-between" style={{ paddingTop: 4, gap: 12, flexWrap: 'wrap' }}>
                    <div className="text-secondary" style={{ fontSize: 12.5, flex: 1 }}>
                      <strong style={{ color: 'var(--text-primary)' }}>Piste d’investigation :</strong> {a.suggestedInvestigation}
                    </div>
                    {(() => {
                      const alreadyLinked = kaizenReferences.some((r) => r.alertId === a.id);
                      return (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={alreadyLinked || isDemoMode || !onCreateKaizenReference}
                          onClick={() => {
                            const ref = buildKaizenSignalReference({ alert: a });
                            onCreateKaizenReference(ref).then(() =>
                              notify?.(`Référence Kaizen créée pour « ${a.title} » (mise en file hybride).`, 'ok'),
                            );
                          }}
                        >
                          {alreadyLinked ? 'Référencé Kaizen ✓' : 'Référencer vers Kaizen →'}
                        </button>
                      );
                    })()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'forecast' && (
        <div className="stack-20">
          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Seuil ML</span>
                <div className="card-title">Progression des modèles &amp; volume requis</div>
              </div>
              <StatusBadge tone={ss.mlUnlocked ? 'ok' : 'warn'}>
                {ss.mlUnlocked ? 'Benchmark ML autorisé' : 'ML verrouillé — baseline uniquement'}
              </StatusBadge>
            </div>
            <div className="grid-2" style={{ marginBottom: 16 }}>
              <div>
                <div className="row-between" style={{ fontSize: 12.5, marginBottom: 6 }}>
                  <span>Observations 1er passage</span>
                  <span className="mono">{ss.firstPassEvents} / {ML_READINESS_THRESHOLDS.minFirstPassEvents} ({evtPct}%)</span>
                </div>
                <div className="progress-track"><div className="progress-fill" style={{ width: `${evtPct}%` }} /></div>
              </div>
              <div>
                <div className="row-between" style={{ fontSize: 12.5, marginBottom: 6 }}>
                  <span>Jours de production distincts</span>
                  <span className="mono">{ss.productionDays} / {ML_READINESS_THRESHOLDS.minProductionDays} ({dayPct}%)</span>
                </div>
                <div className="progress-track"><div className="progress-fill" style={{ width: `${dayPct}%` }} /></div>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Famille de modèle</th><th>Statut</th><th>Notes</th></tr>
                </thead>
                <tbody>
                  {forecast.modelCatalog.map((m) => (
                    <tr key={m.name}>
                      <td style={{ fontWeight: 700, color: '#fff' }}>{m.name}</td>
                      <td>
                        <StatusBadge tone={m.status === 'available' || m.status === 'ready-for-benchmarking' ? 'ok' : 'warn'}>
                          {m.status === 'available'
                            ? 'Disponible'
                            : m.status === 'ready-for-benchmarking'
                              ? 'Prêt pour benchmark'
                              : m.status === 'locked-insufficient-data'
                                ? 'Verrouillé (données)'
                                : 'Données insuffisantes'}
                        </StatusBadge>
                      </td>
                      <td className="text-secondary" style={{ fontSize: 12 }}>{m.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Évaluation</span>
                <div className="card-title">Validation chronologique (70% apprentissage / 30% test)</div>
              </div>
            </div>
            {!forecast.backtest ? (
              <div className="chart-empty">
                Au moins {ML_READINESS_THRESHOLDS.minObservationsForBacktest} lots produit/chaîne/jour sur 4+ jours sont nécessaires pour une évaluation chronologique.
              </div>
            ) : (
              <div className="stack-16">
                <div className="kv-grid">
                  <div className="kv-item">
                    <div className="kv-label">Stratégie de découpage</div>
                    <div className="kv-value">Chronologique 70% / 30%</div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-label">Apprentissage ({forecast.backtest.trainBuckets} lots)</div>
                    <div className="kv-value mono">{forecast.backtest.trainDateRange.from} → {forecast.backtest.trainDateRange.to}</div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-label">Test ({forecast.backtest.testBuckets} lots)</div>
                    <div className="kv-value mono">{forecast.backtest.testDateRange.from} → {forecast.backtest.testDateRange.to}</div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-label">Gain MAE vs. baseline</div>
                    <div className="kv-value mono" style={{ color: forecast.backtest.improvementVsBaselinePct > 0 ? '#4ade80' : '#fbbf24' }}>
                      {forecast.backtest.improvementVsBaselinePct > 0 ? `+${forecast.backtest.improvementVsBaselinePct}% meilleur` : `${forecast.backtest.improvementVsBaselinePct}%`}
                    </div>
                  </div>
                </div>

                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr><th>Modèle</th><th>Type</th><th>MAE (pièces)</th><th>RMSE (pièces)</th><th>MAE taux</th><th>Échantillon</th><th>Choix</th></tr>
                    </thead>
                    <tbody>
                      {forecast.backtest.models.map((m) => (
                        <tr key={m.id}>
                          <td style={{ fontWeight: 700, color: '#fff' }}>{m.name}</td>
                          <td className="text-secondary">{m.type}</td>
                          <td className="mono">{m.maePieces}</td>
                          <td className="mono">{m.rmsePieces}</td>
                          <td className="mono">{(m.rateMae * 100).toFixed(2)}%</td>
                          <td className="mono">{m.sampleSize}</td>
                          <td>{m.selected ? <StatusBadge tone="ok">Retenu</StatusBadge> : <StatusBadge tone="neutral">Référence</StatusBadge>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Tendance</span>
                <div>
                  <div className="card-title">Retouches mensuelles observées vs. baseline attendue</div>
                  <div className="card-desc">Comparaison chronologique du volume de retouche contre la moyenne historique.</div>
                </div>
              </div>
            </div>
            <LineChart
              data={forecast.monthlyComparison}
              labelKey="period"
              unit=" pcs"
              yAxisLabel="Pièces"
              xAxisLabel="Période"
              series={[
                { key: 'actualRetouche', name: 'Événements retouche observés', color: '#3b82f6' },
                { key: 'expectedRetouche', name: 'Attendu (baseline glissante)', color: '#14b8a6', dashed: true },
              ]}
            />
          </div>

          <div className="card">
            <div className="card-title" style={{ marginBottom: 10 }}>Limites du modèle</div>
            <ul style={{ paddingLeft: 18, color: 'var(--text-secondary)', fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <li>Granularité événementielle : absence d’identifiant unique par pièce physique dans l’export QC v1.0.0.</li>
              <li>Aucune variable contextuelle externe (âge machine, compétence opérateur, lot matière, humidité) n’est intégrée.</li>
              <li>Les modèles ML (arbres, Random Forest, Gradient Boosting) restent verrouillés tant que le volume historique validé est insuffisant.</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
