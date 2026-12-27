import React, { useMemo, useState } from 'react';
import { Icons } from '../components/Icons.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { ProvenanceTag } from '../components/DataProvenance.jsx';
import { ParetoChart, SplitDistributionBar } from '../components/Charts.jsx';
import {
  COST_PARAMETER_DEFS,
  EXTERNAL_COST_CATEGORIES,
  computeQualityEconomics,
  extractFilterOptions,
} from '../modules/analytics/index.js';

const money = (v, cur) => (typeof v === 'number' ? `${v.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} ${cur}` : '—');
const pct = (v) => (typeof v === 'number' ? `${(v * 100).toFixed(1)}%` : '—');

const PARAM_LABELS_FR = {
  loadedLaborRatePerHour: 'Taux horaire MO directe chargé',
  defaultReworkMinutes: 'Durée moyenne de retouche par défaut',
  scrapMaterialLossPerPiece: 'Perte matière validée par pièce rebutée',
  extraInspectionCostPerEvent: 'Coût contrôle supplémentaire / réinspection',
  internalHandlingCostPerRetouch: 'Manutention interne / retouche',
  standardMinuteValue: 'Temps standard de référence (SMV)',
};

const EXT_LABELS_FR = {
  returns: 'Retours clients (défaillance externe)',
  claims: 'Réclamations / pénalités clients',
  warranty: 'Garantie et avoirs',
  prevention: 'Coûts de prévention (exclus du COPQ)',
  appraisal: 'Coûts d’évaluation / QC courant (exclus du COPQ)',
};

const GROUP_LABELS_FR = {
  product: 'Par produit',
  line: 'Par chaîne',
  order: 'Par OF',
  month: 'Par mois',
};

export function QualityEconomicsScreen({
  qcEvents = [],
  costAssumptions = [],
  productMetadata = [],
  externalCosts = [],
  isDemoMode = false,
  onSaveCostAssumption,
  onDeleteCostAssumption,
  onSaveProductMetadata,
  onDeleteProductMetadata,
  onSaveExternalCost,
  onDeleteExternalCost,
  notify,
}) {
  const [tab, setTab] = useState('analysis'); // 'analysis' | 'assumptions' | 'external'
  const [groupBy, setGroupBy] = useState('product');
  const [period, setPeriod] = useState('all');

  const [costForm, setCostForm] = useState({
    parameterKey: 'loadedLaborRatePerHour',
    value: '',
    unit: 'TND/h',
    effectiveDate: new Date().toISOString().slice(0, 10),
    source: '',
    responsible: '',
    scopeValue: '',
    isActual: false,
  });

  const [prodForm, setProdForm] = useState({
    productReference: '',
    productFamily: '',
    avgReworkMinutes: '',
    scrapMaterialLoss: '',
    isActual: false,
  });

  const [extForm, setExtForm] = useState({
    period: new Date().toISOString().slice(0, 7),
    category: 'returns',
    label: '',
    amount: '',
    source: '',
    isActual: false,
  });

  const filterOpts = useMemo(
    () => extractFilterOptions(qcEvents, productMetadata),
    [qcEvents, productMetadata],
  );

  const econ = useMemo(
    () =>
      computeQualityEconomics({
        events: qcEvents,
        costAssumptions,
        productMetadata,
        externalCosts,
        filters: { period },
      }),
    [qcEvents, costAssumptions, productMetadata, externalCosts, period],
  );

  const handleParamChange = (key) => {
    const def = COST_PARAMETER_DEFS.find((d) => d.key === key);
    setCostForm((p) => ({ ...p, parameterKey: key, unit: def?.unit || '' }));
  };

  const handleAddCost = async (e) => {
    e.preventDefault();
    if (isDemoMode) {
      notify?.('Quittez le mode démo pour enregistrer des hypothèses réelles dans IndexedDB.', 'warn');
      return;
    }
    const num = Number(costForm.value);
    if (!Number.isFinite(num) || num < 0) {
      notify?.('Saisissez une valeur numérique positive ou nulle.', 'warn');
      return;
    }
    if (!costForm.source.trim() || !costForm.responsible.trim()) {
      notify?.('La source et le responsable sont obligatoires pour la traçabilité.', 'warn');
      return;
    }
    await onSaveCostAssumption({
      ...costForm,
      label: PARAM_LABELS_FR[costForm.parameterKey] || costForm.parameterKey,
      value: num,
      scopeValue: costForm.scopeValue.trim(),
    });
    setCostForm((p) => ({ ...p, value: '', source: '', scopeValue: '' }));
    notify?.('Paramètre de coût enregistré dans le registre local.', 'ok');
  };

  const handleAddProductMeta = async (e) => {
    e.preventDefault();
    if (isDemoMode) {
      notify?.('Quittez le mode démo pour enregistrer des surcharges produit réelles.', 'warn');
      return;
    }
    if (!prodForm.productReference.trim()) {
      notify?.('La référence produit est obligatoire.', 'warn');
      return;
    }
    await onSaveProductMetadata({
      productReference: prodForm.productReference.trim(),
      productFamily: prodForm.productFamily.trim() || 'Non classée',
      avgReworkMinutes: prodForm.avgReworkMinutes !== '' ? Number(prodForm.avgReworkMinutes) : null,
      scrapMaterialLoss: prodForm.scrapMaterialLoss !== '' ? Number(prodForm.scrapMaterialLoss) : null,
      isActual: prodForm.isActual,
    });
    setProdForm({ productReference: '', productFamily: '', avgReworkMinutes: '', scrapMaterialLoss: '', isActual: false });
    notify?.('Métadonnées produit enregistrées.', 'ok');
  };

  const handleAddExternal = async (e) => {
    e.preventDefault();
    if (isDemoMode) {
      notify?.('Quittez le mode démo pour enregistrer des coûts externes réels.', 'warn');
      return;
    }
    const amount = Number(extForm.amount);
    if (!Number.isFinite(amount) || amount < 0 || !extForm.label.trim()) {
      notify?.('Indiquez une description et un montant valide.', 'warn');
      return;
    }
    await onSaveExternalCost({
      ...extForm,
      amount,
      currency: econ.currency,
    });
    setExtForm((p) => ({ ...p, label: '', amount: '', source: '' }));
    notify?.('Ligne financière enregistrée.', 'ok');
  };

  const rows =
    groupBy === 'product'
      ? econ.byProduct
      : groupBy === 'line'
        ? econ.byLine
        : groupBy === 'order'
          ? econ.byOrder
          : econ.byMonth;

  const s = econ.summary;
  const d = econ.disposition;
  const cur = econ.currency;

  return (
    <div className="stack-20">
      <div className="page-header">
        <div>
          <h1 className="page-title">Économie de la qualité &amp; COPQ</h1>
          <p className="page-subtitle">
            Suivez la disposition qualité de manière rigoureuse, valorisez les défaillances internes/externes, isolez prévention et évaluation, et auditez chaque hypothèse financière.
          </p>
        </div>
        <div className="row-wrap">
          <ProvenanceTag kind={isDemoMode ? 'demo' : econ.usedAnyEstimatedParam ? 'estimation' : 'actual'} />
          <select className="select select-sm" style={{ width: 165 }} value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value="all">Toutes périodes</option>
            {filterOpts.periods.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </div>
      </div>

      <div className="tab-bar">
        <button type="button" className={`tab-btn ${tab === 'analysis' ? 'active' : ''}`} onClick={() => setTab('analysis')}>
          <Icons.Dollar width={15} height={15} />
          COPQ &amp; disposition
        </button>
        <button type="button" className={`tab-btn ${tab === 'assumptions' ? 'active' : ''}`} onClick={() => setTab('assumptions')}>
          <Icons.Settings width={15} height={15} />
          Registre des hypothèses ({costAssumptions.length})
        </button>
        <button type="button" className={`tab-btn ${tab === 'external' ? 'active' : ''}`} onClick={() => setTab('external')}>
          <Icons.ShieldCheck width={15} height={15} />
          Externes, prévention &amp; évaluation ({externalCosts.length})
        </button>
      </div>

      {tab === 'analysis' && (
        <div className="stack-20">
          <div className="banner banner-info">
            <Icons.Info width={18} height={18} style={{ color: '#60a5fa', flexShrink: 0, marginTop: 2 }} />
            <div>
              <div className="banner-title">Limite de granularité : niveau événement (sans identifiant unique par pièce)</div>
              <div className="banner-body">
                Le contrat <code>alsico-qc-quality-export v1.0.0</code> ne contient pas de numéro de série physique par vêtement. Les contrôles de 1er passage et de réinspection sont donc comptés séparément afin d’éviter tout double comptage.
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Disposition</span>
                <div className="card-title">Flux d’événements d’inspection (1er passage vs. réinspection)</div>
              </div>
              <StatusBadge tone="neutral">{d.totalInspectionEvents} événements · {d.totalDefectOccurrences} occurrences défauts</StatusBadge>
            </div>
            <div className="disposition-strip">
              <div className="disp-box ok">
                <div className="disp-label">Conformes 1er passage</div>
                <div className="disp-val">{d.acceptedFirstPass}</div>
                <div className="disp-sub">firstPass · conforme</div>
              </div>
              <div className="disp-box warn">
                <div className="disp-label">Envoyés en retouche</div>
                <div className="disp-val">{d.sentForRework}</div>
                <div className="disp-sub">firstPass · retouche</div>
              </div>
              <div className="disp-box cyan">
                <div className="disp-label">Conformes après retouche</div>
                <div className="disp-val">{d.acceptedAfterRework}</div>
                <div className="disp-sub">reinspection · conforme ({d.totalReinspectionEvents} réinsp.)</div>
              </div>
              <div className="disp-box err">
                <div className="disp-label">Événements rejetés</div>
                <div className="disp-val">{d.rejectedFirstPass + d.rejectedAtReinspection}</div>
                <div className="disp-sub">{d.rejectedFirstPass} 1er pass. · {d.rejectedAtReinspection} réinsp.</div>
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <div className="card-title-group">
                  <span className="section-chip">COPQ</span>
                  <div className="card-title">Décomposition du coût de non-qualité</div>
                </div>
                <StatusBadge tone="cyan">{money(s.copqTotal, cur)}</StatusBadge>
              </div>
              <SplitDistributionBar
                unit={cur}
                segments={[
                  { key: 'rw', label: 'Interne · MO retouche', value: s.reworkLaborCost || 0, color: '#3b82f6' },
                  { key: 'sc', label: 'Interne · Rebuts / matière', value: s.scrapCost || 0, color: '#f43f5e' },
                  { key: 'in', label: 'Interne · Contrôle suppl.', value: s.extraInspectionCost || 0, color: '#818cf8' },
                  { key: 'hd', label: 'Interne · Manutention', value: s.handlingCost || 0, color: '#14b8a6' },
                  { key: 'ex', label: 'Externe · Retours/réclamations', value: s.externalFailureCost || 0, color: '#f59e0b' },
                ]}
              />
            </div>

            <div className="card">
              <div className="card-header">
                <div className="card-title-group">
                  <span className="section-chip">Économie</span>
                  <div className="card-title">Coûts unitaires &amp; coûts hors COPQ</div>
                </div>
              </div>
              <div className="kv-grid">
                <div className="kv-item">
                  <div className="kv-label">Défaillances internes</div>
                  <div className="kv-value mono">{money(s.internalFailureCost, cur)}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-label">Défaillances externes</div>
                  <div className="kv-value mono">{money(s.externalFailureCost, cur)}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-label">COPQ / contrôle 1er pass.</div>
                  <div className="kv-value mono">{money(s.copqPerEvent, cur)}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-label">COPQ / 1 000 contrôles</div>
                  <div className="kv-value mono">{money(s.copqPer1000, cur)}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-label">Prévention (exclue)</div>
                  <div className="kv-value mono" style={{ color: '#4ade80' }}>{money(s.preventionCost, cur)}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-label">Évaluation (exclue)</div>
                  <div className="kv-value mono" style={{ color: '#c4b5fd' }}>{money(s.appraisalCost, cur)}</div>
                </div>
              </div>
              <div className="text-subtle" style={{ fontSize: 11.5, marginTop: 12 }}>
                La rentabilité produit n’est volontairement pas calculée : aucun prix de cession ni coût complet autorisé n’est disponible.
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Pareto défauts</span>
                <div className="card-title">Concentration des occurrences de défauts (80/20)</div>
              </div>
              <StatusBadge tone="neutral">{econ.byDefect.length} code(s) défaut</StatusBadge>
            </div>
            <ParetoChart data={econ.byDefect} />
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Détail</span>
                <div className="card-title">Impact économique détaillé</div>
              </div>
              <div className="row-wrap">
                {['product', 'line', 'order', 'month'].map((g) => (
                  <button
                    key={g}
                    type="button"
                    className={`btn btn-sm ${groupBy === g ? 'btn-primary' : ''}`}
                    onClick={() => setGroupBy(g)}
                  >
                    {GROUP_LABELS_FR[g]}
                  </button>
                ))}
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{groupBy === 'product' ? 'Produit' : groupBy === 'line' ? 'Chaîne' : groupBy === 'order' ? 'OF' : 'Mois'}</th>
                    <th>Contr. 1er pass.</th>
                    <th>FPY</th>
                    <th>Retouche</th>
                    <th>Rejets</th>
                    <th>Heures ret.</th>
                    <th>Coût ret.</th>
                    <th>Coût rebut</th>
                    <th>COPQ est.</th>
                    <th>COPQ / 1k</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={10} style={{ textAlign: 'center', color: 'var(--text-subtle)', padding: 24 }}>
                        Aucun événement QC disponible. Importez un export ou activez l’aperçu démo.
                      </td>
                    </tr>
                  ) : (
                    rows.map((r) => (
                      <tr key={r.key}>
                        <td style={{ fontWeight: 700, color: '#fff' }}>{r.label}</td>
                        <td className="mono">{r.firstPassInspected}</td>
                        <td className="mono">{pct(r.firstPassYield)}</td>
                        <td className="mono">{r.firstPassRetouche}</td>
                        <td className="mono">{r.totalRejete}</td>
                        <td className="mono">{r.reworkHours !== null ? `${r.reworkHours.toFixed(1)} h` : '—'}</td>
                        <td className="mono">{money(r.reworkLaborCost, cur)}</td>
                        <td className="mono">{money(r.scrapCost, cur)}</td>
                        <td className="mono" style={{ fontWeight: 700, color: '#93c5fd' }}>{money(r.copqTotal, cur)}</td>
                        <td className="mono">{money(r.copqPer1000, cur)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'assumptions' && (
        <div className="stack-20">
          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Nouveau paramètre</span>
                <div className="card-title">Registre configurable des hypothèses de coût</div>
              </div>
              <StatusBadge tone="warn">Aucune valeur inventée</StatusBadge>
            </div>
            <form onSubmit={handleAddCost} className="stack-16">
              <div className="grid-3">
                <div>
                  <label className="field-label">Paramètre</label>
                  <select className="select" value={costForm.parameterKey} onChange={(e) => handleParamChange(e.target.value)}>
                    {COST_PARAMETER_DEFS.map((d) => <option key={d.key} value={d.key}>{PARAM_LABELS_FR[d.key] || d.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="field-label">Valeur ({costForm.unit})</label>
                  <input className="input" type="number" step="0.01" min="0" value={costForm.value} onChange={(e) => setCostForm((p) => ({ ...p, value: e.target.value }))} placeholder="ex. 14.50" />
                </div>
                <div>
                  <label className="field-label">Date d’effet</label>
                  <input className="input" type="date" value={costForm.effectiveDate} onChange={(e) => setCostForm((p) => ({ ...p, effectiveDate: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Source / document</label>
                  <input className="input" type="text" value={costForm.source} onChange={(e) => setCostForm((p) => ({ ...p, source: e.target.value }))} placeholder="ex. Note finance T4 2026" />
                </div>
                <div>
                  <label className="field-label">Responsable</label>
                  <input className="input" type="text" value={costForm.responsible} onChange={(e) => setCostForm((p) => ({ ...p, responsible: e.target.value }))} placeholder="ex. Contrôleur de gestion" />
                </div>
                <div>
                  <label className="field-label">Portée optionnelle (réf. produit ou défaut)</label>
                  <input className="input" type="text" value={costForm.scopeValue} onChange={(e) => setCostForm((p) => ({ ...p, scopeValue: e.target.value }))} placeholder="Laisser vide = global" />
                </div>
              </div>
              <div className="row-between">
                <label className="checkbox-row">
                  <input type="checkbox" checked={costForm.isActual} onChange={(e) => setCostForm((p) => ({ ...p, isActual: e.target.checked }))} />
                  <span>Marquer comme <strong>valeur réelle validée</strong> (décoché = estimation)</span>
                </label>
                <button type="submit" className="btn btn-primary" disabled={isDemoMode}>
                  <Icons.Plus width={15} height={15} />
                  Enregistrer
                </button>
              </div>
            </form>
          </div>

          <div className="card">
            <div className="card-title" style={{ marginBottom: 12 }}>Hypothèses enregistrées ({costAssumptions.length})</div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Paramètre</th>
                    <th>Portée</th>
                    <th>Valeur</th>
                    <th>Date d’effet</th>
                    <th>Source &amp; responsable</th>
                    <th>Type</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {costAssumptions.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-subtle)', padding: 20 }}>Aucun paramètre de coût configuré.</td></tr>
                  ) : (
                    costAssumptions.map((c) => (
                      <tr key={c.id}>
                        <td style={{ fontWeight: 700, color: '#fff' }}>{PARAM_LABELS_FR[c.parameterKey] || c.label || c.parameterKey}</td>
                        <td className="mono">{c.scopeValue || 'Global'}</td>
                        <td className="mono">{c.value} {c.unit}</td>
                        <td className="mono">{c.effectiveDate}</td>
                        <td className="text-secondary" style={{ fontSize: 12 }}>{c.source} · {c.responsible}</td>
                        <td><StatusBadge tone={c.isActual ? 'ok' : 'cyan'}>{c.isActual ? 'Réel' : 'Estimé'}</StatusBadge></td>
                        <td>
                          {!isDemoMode && (
                            <button type="button" className="btn btn-sm btn-danger" onClick={() => onDeleteCostAssumption(c.id)}>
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

          <div className="card">
            <div className="card-title" style={{ marginBottom: 12 }}>Familles produits &amp; surcharges unitaires ({productMetadata.length})</div>
            <form onSubmit={handleAddProductMeta} className="row-wrap" style={{ marginBottom: 14 }}>
              <input className="input input-sm" style={{ maxWidth: 160 }} placeholder="Réf. produit" value={prodForm.productReference} onChange={(e) => setProdForm((p) => ({ ...p, productReference: e.target.value }))} />
              <input className="input input-sm" style={{ maxWidth: 160 }} placeholder="Famille produit" value={prodForm.productFamily} onChange={(e) => setProdForm((p) => ({ ...p, productFamily: e.target.value }))} />
              <input className="input input-sm" style={{ maxWidth: 150 }} type="number" step="0.5" placeholder="Min retouche" value={prodForm.avgReworkMinutes} onChange={(e) => setProdForm((p) => ({ ...p, avgReworkMinutes: e.target.value }))} />
              <input className="input input-sm" style={{ maxWidth: 155 }} type="number" step="0.1" placeholder={`Perte rebut (${cur})`} value={prodForm.scrapMaterialLoss} onChange={(e) => setProdForm((p) => ({ ...p, scrapMaterialLoss: e.target.value }))} />
              <button type="submit" className="btn btn-sm" disabled={isDemoMode}>Enregistrer produit</button>
            </form>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Réf. produit</th><th>Famille</th><th>Min retouche</th><th>Perte rebut</th><th>Type</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {productMetadata.map((m) => (
                    <tr key={m.productReference}>
                      <td className="mono" style={{ fontWeight: 700, color: '#fff' }}>{m.productReference}</td>
                      <td>{m.productFamily}</td>
                      <td className="mono">{m.avgReworkMinutes ?? '—'}</td>
                      <td className="mono">{m.scrapMaterialLoss !== null && m.scrapMaterialLoss !== undefined ? `${m.scrapMaterialLoss} ${cur}` : '—'}</td>
                      <td><StatusBadge tone={m.isActual ? 'ok' : 'cyan'}>{m.isActual ? 'Réel' : 'Estimé'}</StatusBadge></td>
                      <td>{!isDemoMode && <button type="button" className="btn btn-sm btn-danger" onClick={() => onDeleteProductMetadata(m.productReference)}><Icons.Trash width={13} height={13} /></button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'external' && (
        <div className="stack-20">
          <div className="card">
            <div className="card-title" style={{ marginBottom: 12 }}>Enregistrer un coût externe, de prévention ou d’évaluation</div>
            <form onSubmit={handleAddExternal} className="grid-3">
              <div>
                <label className="field-label">Période (AAAA-MM)</label>
                <input className="input" type="month" value={extForm.period} onChange={(e) => setExtForm((p) => ({ ...p, period: e.target.value }))} />
              </div>
              <div>
                <label className="field-label">Catégorie</label>
                <select className="select" value={extForm.category} onChange={(e) => setExtForm((p) => ({ ...p, category: e.target.value }))}>
                  {EXTERNAL_COST_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{EXT_LABELS_FR[c.value] || c.label}</option>)}
                </select>
              </div>
              <div>
                <label className="field-label">Montant ({cur})</label>
                <input className="input" type="number" step="0.01" min="0" value={extForm.amount} onChange={(e) => setExtForm((p) => ({ ...p, amount: e.target.value }))} />
              </div>
              <div style={{ gridColumn: 'span 2' }}>
                <label className="field-label">Description</label>
                <input className="input" type="text" value={extForm.label} onChange={(e) => setExtForm((p) => ({ ...p, label: e.target.value }))} placeholder="ex. Fret retour réclamation client #123" />
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={isDemoMode}>Ajouter la ligne</button>
              </div>
            </form>
          </div>

          <div className="card">
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Période</th><th>Catégorie</th><th>Inclus dans COPQ ?</th><th>Description</th><th>Montant</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {externalCosts.length === 0 ? (
                    <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-subtle)', padding: 20 }}>Aucune ligne externe, prévention ou évaluation enregistrée.</td></tr>
                  ) : (
                    externalCosts.map((ex) => {
                      const excluded = ex.category === 'prevention' || ex.category === 'appraisal';
                      return (
                        <tr key={ex.id}>
                          <td className="mono">{ex.period}</td>
                          <td>{EXT_LABELS_FR[ex.category] || ex.category}</td>
                          <td><StatusBadge tone={excluded ? 'neutral' : 'warn'}>{excluded ? 'Exclu (séparé)' : 'Inclus COPQ'}</StatusBadge></td>
                          <td>{ex.label}</td>
                          <td className="mono">{money(ex.amount, cur)}</td>
                          <td>{!isDemoMode && <button type="button" className="btn btn-sm btn-danger" onClick={() => onDeleteExternalCost(ex.id)}><Icons.Trash width={13} height={13} /></button>}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
