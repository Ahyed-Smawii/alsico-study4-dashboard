import React, { useMemo, useState } from 'react';
import { Icons } from '../components/Icons.jsx';
import { ProvenanceTag } from '../components/DataProvenance.jsx';
import { BarChart, HorizontalBarList } from '../components/Charts.jsx';
import {
  computeCapacityIntelligence,
  summarizeCostConfigReadiness,
} from '../modules/analytics/index.js';

export function ReworkCapacityScreen({
  qcEvents = [],
  laborCapacity = [],
  costAssumptions = [],
  productMetadata = [],
  activeVersion = null,
  isDemoMode = false,
  onSaveLaborCapacity,
  onDeleteLaborCapacity,
  notify,
}) {
  const [capForm, setCapForm] = useState({
    period: new Date().toISOString().slice(0, 7),
    productionLine: 'ALL',
    availableDirectLaborHours: '',
    source: '',
    isActual: false,
  });

  const cap = useMemo(
    () =>
      computeCapacityIntelligence({
        events: qcEvents,
        laborCapacity,
        costAssumptions,
        productMetadata,
        activeScheduleVersion: activeVersion,
      }),
    [qcEvents, laborCapacity, costAssumptions, productMetadata, activeVersion],
  );

  const handleSaveCap = async (e) => {
    e.preventDefault();
    if (isDemoMode) {
      notify?.('Quittez le mode démo pour enregistrer la capacité réelle.', 'warn');
      return;
    }
    const hrs = Number(capForm.availableDirectLaborHours);
    if (!Number.isFinite(hrs) || hrs <= 0) {
      notify?.('Saisissez un nombre positif d’heures de MO directe disponibles.', 'warn');
      return;
    }
    await onSaveLaborCapacity({
      period: capForm.period,
      productionLine: capForm.productionLine.trim() || 'ALL',
      availableDirectLaborHours: hrs,
      source: capForm.source.trim() || 'Saisie manuelle',
      isActual: capForm.isActual,
    });
    setCapForm((p) => ({ ...p, availableDirectLaborHours: '', source: '' }));
    notify?.('Capacité de main-d’œuvre enregistrée.', 'ok');
  };

  const s = cap.summary;
  const uf = cap.upcomingForecast;
  const currency = useMemo(
    () => summarizeCostConfigReadiness(costAssumptions).currency,
    [costAssumptions],
  );

  return (
    <div className="stack-20">
      <div className="page-header">
        <div>
          <h1 className="page-title">Retouches &amp; capacité</h1>
          <p className="page-subtitle">
            Mesurez la part de main-d’œuvre directe absorbée par les retouches, suivez les encours proxy avec transparence et anticipez la charge du prochain planning.
          </p>
        </div>
        <ProvenanceTag kind={isDemoMode ? 'demo' : 'estimation'} />
      </div>

      <div className="grid-2">
        <div className="banner banner-info">
          <Icons.Info width={18} height={18} style={{ color: '#60a5fa', flexShrink: 0, marginTop: 2 }} />
          <div>
            <div className="banner-title">Limite sur le statut de l’encours</div>
            <div className="banner-body">
              L’export QC v1.0.0 ne contient pas d’horodatage d’ouverture/clôture des retouches. L’« encours estimé » est un proxy événementiel (retouches 1er passage − réinspections) et non un comptage physique vérifié.
            </div>
          </div>
        </div>
        <div className="banner banner-warn">
          <Icons.AlertTriangle width={18} height={18} style={{ color: '#fbbf24', flexShrink: 0, marginTop: 2 }} />
          <div>
            <div className="banner-title">Capacité consommée ≠ production perdue</div>
            <div className="banner-body">
              La capacité mobilisée par les retouches n’équivaut pas automatiquement à des pièces finies perdues, sauf preuve opérationnelle de déplacement de production planifiée.
            </div>
          </div>
        </div>
      </div>

      <div className="grid-4">
        <div className="metric-card">
          <div className="metric-top">
            <span className="metric-label">% capacité en retouche</span>
            <span className="metric-icon"><Icons.Gauge width={16} height={16} /></span>
          </div>
          <div className="metric-value">
            {s.reworkCapacityPct !== null ? `${s.reworkCapacityPct.toFixed(1)}%` : '—'}
          </div>
          <div className="metric-foot">Heures retouche ÷ heures MO directe × 100</div>
        </div>
        <div className="metric-card">
          <div className="metric-top">
            <span className="metric-label">Charge totale retouche</span>
            <span className="metric-icon"><Icons.History width={16} height={16} /></span>
          </div>
          <div className="metric-value">{s.totalReworkHours !== null ? `${s.totalReworkHours.toFixed(1)} h` : '—'}</div>
          <div className="metric-foot">
            {s.avgReworkMinutes !== null ? `Moy. ${s.avgReworkMinutes} min/pièce` : 'Configurer durée retouche'}
          </div>
        </div>
        <div className="metric-card">
          <div className="metric-top">
            <span className="metric-label">Minutes standard équiv.</span>
            <span className="metric-icon"><Icons.Activity width={16} height={16} /></span>
          </div>
          <div className="metric-value">
            {s.equivalentStandardMinutes !== null ? `${Math.round(s.equivalentStandardMinutes)} min` : '—'}
          </div>
          <div className="metric-foot">
            {s.equivalentGarmentsAtSmv !== null ? `≈ ${s.equivalentGarmentsAtSmv} pièces std (SMV réf.)` : 'Ajoutez un SMV réf.'}
          </div>
        </div>
        <div className="metric-card">
          <div className="metric-top">
            <span className="metric-label">Encours estimé (proxy)</span>
            <span className="metric-icon"><Icons.AlertTriangle width={16} height={16} /></span>
          </div>
          <div className="metric-value">{s.estimatedPendingProxy} pcs</div>
          <div className="metric-foot">
            {s.pendingHoursProxy !== null ? `≈ ${s.pendingHoursProxy} h proxy · ` : ''}
            {s.completedReworkAccepted} réinsp. conforme(s)
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div className="card-title-group">
              <span className="section-chip">Historique</span>
              <div>
                <div className="card-title">Évolution mensuelle des heures de retouche</div>
                <div className="card-desc">Charge horaire estimée d’après les événements retouche et durées configurées.</div>
              </div>
            </div>
          </div>
          <BarChart
            data={cap.byMonth}
            labelKey="period"
            unit=" h"
            yAxisLabel="Heures"
            xAxisLabel="Période"
            series={[{ key: 'reworkHours', name: 'Heures de retouche', color: '#3b82f6' }]}
            emptyText="Importez des événements QC et configurez la durée de retouche."
          />
        </div>

        <div className="card">
          <div className="card-header">
            <div className="card-title-group">
              <span className="section-chip">Capacité %</span>
              <div>
                <div className="card-title">Part de capacité consommée par période (%)</div>
                <div className="card-desc">Heures de retouche ÷ heures de MO directe disponibles × 100.</div>
              </div>
            </div>
          </div>
          <BarChart
            data={cap.byMonth.filter((m) => m.capacityConsumedPct !== null)}
            labelKey="period"
            unit="%"
            yAxisLabel="%"
            xAxisLabel="Période"
            series={[{ key: 'capacityConsumedPct', name: '% MO directe', color: '#14b8a6' }]}
            emptyText="Renseignez les heures de MO directe disponibles ci-dessous pour calculer le %."
          />
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-title" style={{ marginBottom: 12 }}>Heures de retouche par chaîne</div>
          <HorizontalBarList
            items={cap.byLine.map((l) => ({
              key: l.productionLine,
              label: l.productionLine,
              value: l.reworkHours ?? l.reworkEvents,
            }))}
            color="#14b8a6"
            formatValue={(v) => (s.totalReworkHours !== null ? `${v.toFixed(1)} h` : `${v} évt`)}
          />
        </div>
        <div className="card">
          <div className="card-title" style={{ marginBottom: 12 }}>Heures de retouche par référence produit</div>
          <HorizontalBarList
            items={cap.byProduct.slice(0, 8).map((p) => ({
              key: p.productReference,
              label: p.productReference,
              value: p.reworkHours ?? p.reworkEvents,
            }))}
            color="#3b82f6"
            formatValue={(v) => (s.totalReworkHours !== null ? `${v.toFixed(1)} h` : `${v} évt`)}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="card-title-group">
            <span className="section-chip">Prévision</span>
            <div>
              <div className="card-title">
                Charge de retouche prévue sur le planning {uf.activeScheduleLabel ? `(${uf.activeScheduleLabel})` : ''}
              </div>
              <div className="card-desc">
                Baseline empirique transparente avec intervalle d’incertitude binomial à 90%.
              </div>
            </div>
          </div>
          <ProvenanceTag kind="simulation" />
        </div>

        {!uf.hasActiveSchedule ? (
          <div className="chart-empty">Aucun planning actif publié. Importez un fichier CSV/Excel dans Gestion du planning.</div>
        ) : !uf.hasHistory ? (
          <div className="chart-empty">Importez des données QC historiques pour calculer les taux de retouche de référence.</div>
        ) : (
          <div className="stack-16">
            <div className="kv-grid">
              <div className="kv-item">
                <div className="kv-label">Unités planifiées</div>
                <div className="kv-value mono">{uf.totals.plannedQty}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Retouches attendues</div>
                <div className="kv-value mono">
                  {uf.totals.expectedReworkQty} pcs ({uf.totals.lowReworkQty}–{uf.totals.highReworkQty} à 90%)
                </div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Heures attendues</div>
                <div className="kv-value mono">{uf.totals.expectedHours !== null ? `${uf.totals.expectedHours.toFixed(1)} h` : '—'}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Coût MO attendu</div>
                <div className="kv-value mono">{uf.totals.expectedCost !== null ? `${uf.totals.expectedCost.toFixed(1)} ${currency}` : '—'}</div>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Chaîne</th>
                    <th>OF</th>
                    <th>Produit</th>
                    <th>Qté planifiée</th>
                    <th>Base taux</th>
                    <th>Retouches att. (90%)</th>
                    <th>Heures est.</th>
                  </tr>
                </thead>
                <tbody>
                  {uf.rows.map((r) => (
                    <tr key={r.scheduleEntryId}>
                      <td className="mono">{r.businessDate}</td>
                      <td>{r.productionLine}</td>
                      <td className="mono">{r.orderNumber}</td>
                      <td className="mono">{r.productReference}</td>
                      <td className="mono">{r.plannedQty}</td>
                      <td className="text-secondary" style={{ fontSize: 11.5 }}>{r.rateBasis}</td>
                      <td className="mono">
                        {r.expectedReworkQty !== null ? `${r.expectedReworkQty} (${r.lowReworkQty}–${r.highReworkQty})` : '—'}
                      </td>
                      <td className="mono">{r.expectedHours !== null ? `${r.expectedHours.toFixed(1)} h` : '—'}</td>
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
            <span className="section-chip">Capacités</span>
            <div className="card-title">Heures de main-d’œuvre directe disponibles ({laborCapacity.length})</div>
          </div>
        </div>
        <form onSubmit={handleSaveCap} className="row-wrap" style={{ marginBottom: 14 }}>
          <input className="input input-sm" style={{ maxWidth: 160 }} type="month" value={capForm.period} onChange={(e) => setCapForm((p) => ({ ...p, period: e.target.value }))} />
          <input className="input input-sm" style={{ maxWidth: 160 }} placeholder="Chaîne (ou ALL)" value={capForm.productionLine} onChange={(e) => setCapForm((p) => ({ ...p, productionLine: e.target.value }))} />
          <input className="input input-sm" style={{ maxWidth: 180 }} type="number" step="1" min="1" placeholder="Heures MO directe" value={capForm.availableDirectLaborHours} onChange={(e) => setCapForm((p) => ({ ...p, availableDirectLaborHours: e.target.value }))} />
          <input className="input input-sm" style={{ maxWidth: 200 }} placeholder="Source / note équipe" value={capForm.source} onChange={(e) => setCapForm((p) => ({ ...p, source: e.target.value }))} />
          <button type="submit" className="btn btn-primary btn-sm" disabled={isDemoMode}>Ajouter capacité</button>
        </form>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Période</th><th>Chaîne</th><th>Heures disponibles</th><th>Source</th><th>Action</th></tr>
            </thead>
            <tbody>
              {laborCapacity.length === 0 ? (
                <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-subtle)', padding: 18 }}>Aucune capacité horaire configurée.</td></tr>
              ) : (
                laborCapacity.map((c) => (
                  <tr key={c.id}>
                    <td className="mono">{c.period}</td>
                    <td>{c.productionLine === 'ALL' ? 'Site entier (ALL)' : c.productionLine}</td>
                    <td className="mono">{c.availableDirectLaborHours} h</td>
                    <td className="text-secondary">{c.source}</td>
                    <td>
                      {!isDemoMode && (
                        <button type="button" className="btn btn-sm btn-danger" onClick={() => onDeleteLaborCapacity(c.id)}>
                          <Icons.Trash width={13} height={13} />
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
    </div>
  );
}
