import React, { useMemo, useState } from 'react';
import { Icons } from '../components/Icons.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ProvenanceTag } from '../components/DataProvenance.jsx';
import {
  BarChart,
  HorizontalBarList,
  LineChart,
  SplitDistributionBar,
} from '../components/Charts.jsx';
import {
  computeCapacityIntelligence,
  computeQualityEconomics,
  detectOperationalAnomalies,
  extractFilterOptions,
  filterQcEvents,
  runPredictiveForecasting,
} from '../modules/analytics/index.js';
import { APP_SUBTITLE_FR } from '../config/appMetadata.js';

const pct = (v) => (typeof v === 'number' ? `${(v * 100).toFixed(1)}%` : '—');
const money = (v, cur) => (typeof v === 'number' ? `${v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ${cur}` : '—');
const hrs = (v) => (typeof v === 'number' ? `${v.toFixed(1)} h` : '—');

export function OverviewScreen({
  activeVersion,
  qcEvents = [],
  costAssumptions = [],
  laborCapacity = [],
  productMetadata = [],
  externalCosts = [],
  isDemoMode = false,
  onEnterDemo,
  onNavigate,
}) {
  const [audience, setAudience] = useState('management'); // 'management' | 'operations'
  const [filters, setFilters] = useState({
    period: 'all',
    productReference: 'all',
    productFamily: 'all',
    orderNumber: 'all',
    productionLine: 'all',
    defectCategory: 'all',
  });

  const filterOpts = useMemo(
    () => extractFilterOptions(qcEvents, productMetadata),
    [qcEvents, productMetadata],
  );

  const filteredEvents = useMemo(
    () => filterQcEvents(qcEvents, filters, productMetadata),
    [qcEvents, filters, productMetadata],
  );

  const econ = useMemo(
    () =>
      computeQualityEconomics({
        events: qcEvents,
        costAssumptions,
        productMetadata,
        externalCosts,
        filters,
      }),
    [qcEvents, costAssumptions, productMetadata, externalCosts, filters],
  );

  const capacity = useMemo(
    () =>
      computeCapacityIntelligence({
        events: filteredEvents,
        laborCapacity,
        costAssumptions,
        productMetadata,
        activeScheduleVersion: activeVersion,
      }),
    [filteredEvents, laborCapacity, costAssumptions, productMetadata, activeVersion],
  );

  const forecast = useMemo(
    () =>
      runPredictiveForecasting({
        events: filteredEvents,
        costAssumptions,
        productMetadata,
        activeScheduleVersion: activeVersion,
      }),
    [filteredEvents, costAssumptions, productMetadata, activeVersion],
  );

  const anomalies = useMemo(
    () =>
      detectOperationalAnomalies({
        events: filteredEvents,
        laborCapacity,
        costAssumptions,
        productMetadata,
        activeScheduleVersion: activeVersion,
      }),
    [filteredEvents, laborCapacity, costAssumptions, productMetadata, activeVersion],
  );

  const resetFilters = () =>
    setFilters({
      period: 'all',
      productReference: 'all',
      productFamily: 'all',
      orderNumber: 'all',
      productionLine: 'all',
      defectCategory: 'all',
    });

  const hasData = qcEvents.length > 0;
  const s = econ.summary;
  const cur = econ.currency;

  return (
    <div className="stack-20">
      <div className="page-header">
        <div>
          <h1 className="page-title">Économie de la qualité &amp; intelligence des retouches</h1>
          <p className="page-subtitle">{APP_SUBTITLE_FR}</p>
        </div>
        <div className="row-wrap">
          <div className="audience-switch" role="group" aria-label="Vue utilisateur">
            <button
              type="button"
              className={`audience-btn ${audience === 'management' ? 'active' : ''}`}
              onClick={() => setAudience('management')}
            >
              Vue Direction
            </button>
            <button
              type="button"
              className={`audience-btn ${audience === 'operations' ? 'active' : ''}`}
              onClick={() => setAudience('operations')}
            >
              Vue Production / Atelier
            </button>
          </div>
          {!hasData && (
            <button type="button" className="btn btn-primary" onClick={() => onNavigate('qc-intake')}>
              <Icons.Upload width={15} height={15} />
              Importer un export QC
            </button>
          )}
        </div>
      </div>

      {!hasData ? (
        <div className="stack-20">
          <EmptyState
            icon={Icons.Database}
            title="Aucune donnée d’inspection qualité importée"
            description="L’Étude 4 n’affiche jamais de KPI fictifs présentés comme réels. Importez un fichier JSON autorisé alsico-qc-quality-export v1.x.x pour calculer le COPQ réel, la charge de retouche, la capacité consommée et les anomalies — ou testez l’interface avec un jeu de données de démonstration clairement marqué."
            meta={
              <>
                <StatusBadge tone="cyan">Import JSON en lecture seule prêt</StatusBadge>
                <StatusBadge tone="neutral">Aucun accès direct à IndexedDB QC</StatusBadge>
                <StatusBadge tone="neutral">Divatex non connecté</StatusBadge>
              </>
            }
            action={
              <div className="row-wrap" style={{ justifyContent: 'center' }}>
                <button type="button" className="btn btn-primary" onClick={() => onNavigate('qc-intake')}>
                  <Icons.Upload width={15} height={15} />
                  Importer un export QC JSON
                </button>
                <button type="button" className="btn" onClick={() => onNavigate('schedule')}>
                  <Icons.Calendar width={15} height={15} />
                  Importer un planning
                </button>
                <button type="button" className="btn" onClick={onEnterDemo}>
                  <Icons.Eye width={15} height={15} />
                  Aperçu démo fictive
                </button>
              </div>
            }
          />

          <div className="grid-3">
            <div className="hero-question-card">
              <div className="hero-q-label">Question 1 · Impact économique</div>
              <div className="card-title">Combien nous coûte la non-qualité ?</div>
              <div className="text-subtle" style={{ fontSize: 12.5 }}>
                Configurez le taux horaire, la durée de retouche et la perte matière par rebut dans Économie de la qualité pour calculer un COPQ transparent sans valeur inventée.
              </div>
            </div>
            <div className="hero-question-card">
              <div className="hero-q-label">Question 2 · Capacité</div>
              <div className="card-title">Quelle part de capacité part en retouche ?</div>
              <div className="text-subtle" style={{ fontSize: 12.5 }}>
                Mesure les heures de retouche rapportées aux heures de main-d’œuvre directe disponibles et estime la charge future du planning.
              </div>
            </div>
            <div className="hero-question-card">
              <div className="hero-q-label">Question 3 · Anticipation</div>
              <div className="card-title">Quels risques la direction doit-elle examiner ?</div>
              <div className="text-subtle" style={{ fontSize: 12.5 }}>
                La détection statistique signale les pics, dérives produit/chaîne, tensions capacitaires et OF non rapprochés.
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Filtres globaux */}
          <div className="filter-bar">
            <div>
              <label className="field-label">Période</label>
              <select className="select select-sm" value={filters.period} onChange={(e) => setFilters((p) => ({ ...p, period: e.target.value }))}>
                <option value="all">Toutes périodes</option>
                {filterOpts.periods.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="field-label">Réf. produit</label>
              <select className="select select-sm" value={filters.productReference} onChange={(e) => setFilters((p) => ({ ...p, productReference: e.target.value }))}>
                <option value="all">Tous produits</option>
                {filterOpts.products.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="field-label">Famille produit</label>
              <select className="select select-sm" value={filters.productFamily} onChange={(e) => setFilters((p) => ({ ...p, productFamily: e.target.value }))}>
                <option value="all">Toutes familles</option>
                {filterOpts.families.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="field-label">Ordre (OF)</label>
              <select className="select select-sm" value={filters.orderNumber} onChange={(e) => setFilters((p) => ({ ...p, orderNumber: e.target.value }))}>
                <option value="all">Tous ordres</option>
                {filterOpts.orders.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="field-label">Chaîne / Ligne</label>
              <select className="select select-sm" value={filters.productionLine} onChange={(e) => setFilters((p) => ({ ...p, productionLine: e.target.value }))}>
                <option value="all">Toutes chaînes</option>
                {filterOpts.lines.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="field-label">Catégorie de défaut</label>
              <select className="select select-sm" value={filters.defectCategory} onChange={(e) => setFilters((p) => ({ ...p, defectCategory: e.target.value }))}>
                <option value="all">Tous défauts</option>
                {filterOpts.defects.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end' }}>
              <button type="button" className="btn btn-sm" style={{ width: '100%' }} onClick={resetFilters}>
                Réinitialiser ({econ.filteredEventCount})
              </button>
            </div>
          </div>

          {/* Bandeau 3 questions clés */}
          <div className="hero-summary-strip">
            <div className="hero-question-card">
              <div className="row-between">
                <span className="hero-q-label">1 · Coût estimé de non-qualité (COPQ)</span>
                <ProvenanceTag kind={isDemoMode ? 'demo' : econ.usedAnyEstimatedParam ? 'estimation' : 'actual'} />
              </div>
              <div>
                <div className="hero-big-val">{money(s.copqTotal, cur)}</div>
                <div className="text-secondary" style={{ fontSize: 12, marginTop: 4 }}>
                  {s.copqTotal !== null
                    ? `${money(s.copqPerEvent, cur)} / contrôle 1er passage · ${money(s.copqPer1000, cur)} / 1 000`
                    : 'Configurez les paramètres de coût dans Économie de la qualité'}
                </div>
              </div>
            </div>

            <div className="hero-question-card">
              <div className="hero-q-label">2 · Capacité consommée par retouches</div>
              <div>
                <div className="hero-big-val">
                  {capacity.summary.reworkCapacityPct !== null ? `${capacity.summary.reworkCapacityPct.toFixed(1)}%` : hrs(s.reworkHours)}
                </div>
                <div className="text-secondary" style={{ fontSize: 12, marginTop: 4 }}>
                  {hrs(s.reworkHours)} de retouche {capacity.summary.availableDirectLaborHours ? `sur ${capacity.summary.availableDirectLaborHours} h dispo.` : '(renseignez la capacité)'}
                </div>
              </div>
            </div>

            <div className="hero-question-card">
              <div className="hero-q-label">3 · Risques opérationnels émergents</div>
              <div>
                <div className="hero-big-val" style={{ color: anomalies.summary.critical > 0 ? '#f87171' : '#fff' }}>
                  {anomalies.summary.total} alerte(s)
                </div>
                <div className="text-secondary" style={{ fontSize: 12, marginTop: 4 }}>
                  {anomalies.summary.critical} critique(s) · {anomalies.summary.warning} alerte(s) · {anomalies.summary.info} info
                </div>
              </div>
            </div>
          </div>

          {/* KPI opérationnels */}
          <div className="grid-4">
            <div className="metric-card">
              <div className="metric-top">
                <span className="metric-label">Rendement 1er passage (FPY)</span>
                <span className="metric-icon"><Icons.CheckCircle width={16} height={16} /></span>
              </div>
              <div className="metric-value">{pct(s.firstPassYield)}</div>
              <div className="metric-foot">{s.firstPassConforme} / {s.firstPassInspected} événements 1er passage</div>
            </div>
            <div className="metric-card">
              <div className="metric-top">
                <span className="metric-label">Taux de retouche (1er pass.)</span>
                <span className="metric-icon"><Icons.Rollback width={16} height={16} /></span>
              </div>
              <div className="metric-value">{pct(s.firstPassReworkRate)}</div>
              <div className="metric-foot">{s.firstPassRetouche} retouches · {s.reinspectionInspected} réinspections</div>
            </div>
            <div className="metric-card">
              <div className="metric-top">
                <span className="metric-label">Taux de rejet (proxy évén.)</span>
                <span className="metric-icon"><Icons.AlertTriangle width={16} height={16} /></span>
              </div>
              <div className="metric-value">{pct(s.finalRejectRateProxy)}</div>
              <div className="metric-foot">{s.firstPassRejete} 1er pass. + {s.reinspectionRejete} réinsp.</div>
            </div>
            <div className="metric-card">
              <div className="metric-top">
                <span className="metric-label">Coût estimé de retouche</span>
                <span className="metric-icon"><Icons.Dollar width={16} height={16} /></span>
              </div>
              <div className="metric-value">{money(s.reworkLaborCost, cur)}</div>
              <div className="metric-foot">{hrs(s.reworkHours)} MO · rebuts : {money(s.scrapCost, cur)}</div>
            </div>
          </div>

          {audience === 'management' ? (
            <>
              <div className="grid-2">
                <div className="card">
                  <div className="card-header">
                    <div className="card-title-group">
                      <span className="section-chip">Tendance COPQ</span>
                      <div>
                        <div className="card-title">Évolution mensuelle du COPQ ({cur})</div>
                        <div className="card-desc">Coûts de défaillances internes et externes hors prévention/évaluation.</div>
                      </div>
                    </div>
                  </div>
                  <BarChart
                    data={econ.byMonth}
                    labelKey="key"
                    stacked
                    unit={` ${cur}`}
                    yAxisLabel={cur}
                    xAxisLabel="Période"
                    series={[
                      { key: 'reworkLaborCost', name: 'MO Retouche', color: '#3b82f6' },
                      { key: 'scrapCost', name: 'Rebuts / Matière', color: '#f43f5e' },
                      { key: 'extraInspectionCost', name: 'Contrôle suppl.', color: '#818cf8' },
                      { key: 'externalFailureCost', name: 'Défaillance externe', color: '#f59e0b' },
                    ]}
                    emptyText="Configurez les hypothèses de coût pour afficher l’évolution mensuelle du COPQ."
                  />
                </div>

                <div className="card">
                  <div className="card-header">
                    <div className="card-title-group">
                      <span className="section-chip">Prévision</span>
                      <div>
                        <div className="card-title">Coût retouche observé vs. attendu ({cur})</div>
                        <div className="card-desc">Comparaison entre coût estimé et baseline statistique glissante.</div>
                      </div>
                    </div>
                    <ProvenanceTag kind="simulation" />
                  </div>
                  <LineChart
                    data={forecast.monthlyComparison}
                    labelKey="period"
                    unit={` ${cur}`}
                    yAxisLabel={cur}
                    xAxisLabel="Période"
                    series={[
                      { key: 'actualCost', name: 'Coût retouche estimé', color: '#3b82f6' },
                      { key: 'expectedCost', name: 'Attendu (baseline glissante)', color: '#14b8a6', dashed: true },
                    ]}
                    emptyText="Configurez le taux horaire et la durée de retouche pour comparer les coûts."
                  />
                </div>
              </div>

              <div className="grid-3">
                <div className="card">
                  <div className="card-header">
                    <div className="card-title-group">
                      <span className="section-chip">Répartition</span>
                      <div className="card-title">Retouches vs. rebuts</div>
                    </div>
                  </div>
                  <SplitDistributionBar
                    unit={cur}
                    segments={[
                      { key: 'rework', label: 'MO Retouche', value: s.reworkLaborCost || 0, color: '#3b82f6' },
                      { key: 'scrap', label: 'Matière rebutée', value: s.scrapCost || 0, color: '#f43f5e' },
                      { key: 'extra', label: 'Contrôle suppl. + manut.', value: (s.extraInspectionCost || 0) + (s.handlingCost || 0), color: '#818cf8' },
                      { key: 'ext', label: 'Défaillances externes', value: s.externalFailureCost || 0, color: '#f59e0b' },
                    ]}
                  />
                  <div className="text-subtle" style={{ fontSize: 11.5, marginTop: 12 }}>
                    Prévention ({money(s.preventionCost, cur)}) et évaluation ({money(s.appraisalCost, cur)}) sont présentées séparément et exclues du COPQ.
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <div className="card-title-group">
                      <span className="section-chip">Produits</span>
                      <div className="card-title">Pertes qualité par référence</div>
                    </div>
                  </div>
                  <HorizontalBarList
                    items={econ.byProduct.slice(0, 6).map((p) => ({
                      key: p.key,
                      label: p.key,
                      value: p.copqTotal ?? p.reworkHours ?? p.totalRetoucheEvents,
                    }))}
                    color="#3b82f6"
                    formatValue={(v) => (s.copqTotal !== null ? money(v, cur) : s.reworkHours !== null ? hrs(v) : `${v} évt`)}
                  />
                </div>

                <div className="card">
                  <div className="card-header">
                    <div className="card-title-group">
                      <span className="section-chip">Chaînes</span>
                      <div className="card-title">Pertes qualité par chaîne</div>
                    </div>
                  </div>
                  <HorizontalBarList
                    items={econ.byLine.slice(0, 6).map((l) => ({
                      key: l.key,
                      label: l.key,
                      value: l.copqTotal ?? l.reworkHours ?? l.totalRetoucheEvents,
                    }))}
                    color="#14b8a6"
                    formatValue={(v) => (s.copqTotal !== null ? money(v, cur) : s.reworkHours !== null ? hrs(v) : `${v} évt`)}
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="stack-20">
              <div className="grid-2">
                <div className="card">
                  <div className="card-header">
                    <div className="card-title-group">
                      <span className="section-chip">Charge</span>
                      <div>
                        <div className="card-title">Évolution des heures de retouche</div>
                        <div className="card-desc">Volume horaire estimé d’après les durées moyennes configurées.</div>
                      </div>
                    </div>
                  </div>
                  <BarChart
                    data={capacity.byMonth}
                    labelKey="period"
                    unit=" h"
                    yAxisLabel="Heures"
                    xAxisLabel="Période"
                    series={[{ key: 'reworkHours', name: 'Heures de retouche', color: '#3b82f6' }]}
                    emptyText="Configurez la durée moyenne de retouche pour visualiser les heures."
                  />
                </div>

                <div className="card">
                  <div className="card-header">
                    <div className="card-title-group">
                      <span className="section-chip">À venir</span>
                      <div className="card-title">Charge estimée sur le prochain planning</div>
                    </div>
                    <button type="button" className="btn btn-sm" onClick={() => onNavigate('capacity')}>
                      Voir capacité →
                    </button>
                  </div>
                  {capacity.upcomingForecast.totals.hasForecast ? (
                    <div className="stack-12">
                      <div className="kv-grid">
                        <div className="kv-item">
                          <div className="kv-label">Unités planifiées</div>
                          <div className="kv-value mono">{capacity.upcomingForecast.totals.plannedQty}</div>
                        </div>
                        <div className="kv-item">
                          <div className="kv-label">Retouches attendues</div>
                          <div className="kv-value mono">
                            {capacity.upcomingForecast.totals.expectedReworkQty} pcs ({capacity.upcomingForecast.totals.lowReworkQty}–{capacity.upcomingForecast.totals.highReworkQty})
                          </div>
                        </div>
                        <div className="kv-item">
                          <div className="kv-label">Heures est.</div>
                          <div className="kv-value mono">{hrs(capacity.upcomingForecast.totals.expectedHours)}</div>
                        </div>
                      </div>
                      <div className="text-subtle" style={{ fontSize: 12 }}>
                        La capacité consommée par les retouches n’équivaut pas automatiquement à une perte de production finie.
                      </div>
                    </div>
                  ) : (
                    <div className="chart-empty">
                      Publiez un planning actif pour estimer la charge de retouche à venir.
                    </div>
                  )}
                </div>
              </div>

              <div className="card">
                <div className="card-header">
                  <div className="card-title-group">
                    <span className="section-chip">Alertes</span>
                    <div className="card-title">Principales anomalies à examiner</div>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={() => onNavigate('predictive')}>
                    Tout voir ({anomalies.summary.total}) →
                  </button>
                </div>
                {anomalies.alerts.length === 0 ? (
                  <div className="text-secondary" style={{ fontSize: 13 }}>
                    Aucune anomalie statistique détectée pour les filtres actifs.
                  </div>
                ) : (
                  <div className="stack-12">
                    {anomalies.alerts.slice(0, 4).map((a) => (
                      <div key={a.id} className={`alert-card ${a.severity}`}>
                        <div className="row-between">
                          <strong style={{ color: '#fff' }}>{a.title}</strong>
                          <StatusBadge tone={a.severity === 'critical' ? 'err' : a.severity === 'warning' ? 'warn' : 'cyan'}>
                            {a.severity === 'critical' ? 'CRITIQUE' : a.severity === 'warning' ? 'ALERTE' : 'INFO'}
                          </StatusBadge>
                        </div>
                        <div className="text-secondary" style={{ fontSize: 12.5 }}>
                          {a.affectedEntity} — Mesuré {a.measurement} vs référence {a.baseline} ({a.magnitude})
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
