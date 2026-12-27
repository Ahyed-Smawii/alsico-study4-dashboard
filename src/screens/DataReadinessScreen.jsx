import React, { useMemo } from 'react';
import { StatusBadge } from '../components/StatusBadge.jsx';
import {
  DATA_SOURCES_READINESS,
  evaluateDataReadiness,
} from '../modules/analytics/index.js';

const SOURCE_LABELS_FR = {
  'production-schedule': {
    name: 'Planning de production (CSV / Excel)',
    owner: 'Planification / Étude 4',
    requiredFor: 'Couverture plan vs contrôlé · Prévision charge retouche · Rapprochement OF',
    notes: 'Assistant d’import actif. En attente d’un modèle réel approuvé par ALSICO.',
  },
  'qc-quality-events': {
    name: 'Événements d’inspection qualité (alsico-qc-quality-export v1.0.0)',
    owner: 'Application ALSICO QC (séparée)',
    requiredFor: 'FPY · Retouches & rejets · Pertes économiques & anomalies',
    notes: 'Import JSON en lecture seule prêt. Aucun accès direct à IndexedDB QC.',
  },
  'cost-assumptions': {
    name: 'Paramètres de coût & registre d’hypothèses',
    owner: 'Finance / Méthodes',
    requiredFor: 'Coût MO retouche · Perte matière rebut · COPQ estimé',
    notes: 'Chaque paramètre trace valeur, unité, date d’effet, source, responsable et caractère réel/estimé.',
  },
  'labor-capacity': {
    name: 'Heures de main-d’œuvre directe disponibles (Capacité)',
    owner: 'Direction de production',
    requiredFor: '% capacité en retouche · Alertes de surcharge',
    notes: 'Nécessaire pour calculer Heures retouche ÷ Heures MO directe × 100.',
  },
  'actual-production-output': {
    name: 'Production réelle / rendement (ex. DIVA)',
    owner: 'Méthodes / Production',
    requiredFor: 'Taux de défaut sur sortie totale · Preuve de perte de production',
    notes: 'Aucun export approuvé disponible. Ne pas connecter à Divatex sans autorisation explicite.',
  },
  'garment-serialization': {
    name: 'Identifiants uniques par pièce & horodatages retouche',
    owner: 'ALSICO QC / Méthodes',
    requiredFor: 'Disposition finale exacte · Encours retouche réel',
    notes: 'L’export QC v1.0.0 suit des événements sans numéro de série physique par vêtement.',
  },
  'methods-smv': {
    name: 'Équilibrage & temps standard (EQ*.xlsx)',
    owner: 'Bureau des Méthodes',
    requiredFor: 'Analyse ajustée à la complexité · Équivalent pièces std',
    notes: 'Fichiers d’ingénierie externes à l’Étude 4 ; non traités comme plannings quotidiens.',
  },
};

const FEATURE_LABELS_FR = {
  'first-pass-metrics': 'Rendement 1er passage, retouche et rejet (niveau événement)',
  'piece-disposition': 'Disposition finale unique par vêtement & encours exact',
  'rework-hours': 'Heures de retouche estimées',
  'copq-engine': 'Coût de non-qualité (COPQ) & coût retouche',
  'capacity-pct': '% de capacité consommée par les retouches',
  'schedule-forecast': 'Prévision de charge retouche sur planning futur',
  'anomaly-detection': 'Détection statistique d’anomalies',
  'ml-forecasting': 'Prévision Machine Learning (arbres / RF / GBoost)',
  'product-profitability': 'Analyse de rentabilité produit',
};

export function DataReadinessScreen({
  activeVersion = null,
  qcEvents = [],
  qcImports = [],
  costAssumptions = [],
  laborCapacity = [],
  productMetadata = [],
}) {
  const report = useMemo(
    () =>
      evaluateDataReadiness({
        activeVersion,
        qcEvents,
        qcImports,
        costAssumptions,
        laborCapacity,
        productMetadata,
      }),
    [activeVersion, qcEvents, qcImports, costAssumptions, laborCapacity, productMetadata],
  );

  const resolveSourceStatus = (statusKey) => {
    if (statusKey === 'schedule') {
      return activeVersion
        ? { tone: 'ok', label: `Actif (${activeVersion.revisionLabel})` }
        : { tone: 'warn', label: 'En attente de fichier réel' };
    }
    if (statusKey === 'qc') {
      return qcEvents.length > 0
        ? { tone: 'ok', label: `${qcEvents.length} évt (${qcImports.length} import)` }
        : { tone: 'cyan', label: 'Prêt · aucun fichier' };
    }
    if (statusKey === 'costs') {
      return report.costStatus.canCalculateReworkCost
        ? { tone: report.costStatus.hasAnyEstimated ? 'cyan' : 'ok', label: report.costStatus.hasAnyEstimated ? 'Configuré (estimé)' : 'Configuré (réel)' }
        : { tone: 'warn', label: 'Paramètres manquants' };
    }
    if (statusKey === 'capacity') {
      return laborCapacity.length > 0
        ? { tone: 'ok', label: `${laborCapacity.length} période(s)` }
        : { tone: 'warn', label: 'Non configuré' };
    }
    if (statusKey === 'unverified') return { tone: 'lavender', label: 'Référence non vérifiée' };
    return { tone: 'err', label: 'Manquant / indisponible' };
  };

  const featureBadge = (st) => {
    if (st === 'available') return <StatusBadge tone="ok">Disponible</StatusBadge>;
    if (st === 'partial') return <StatusBadge tone="warn">Partiellement disponible</StatusBadge>;
    if (st === 'assumptions') return <StatusBadge tone="cyan">Fondé sur hypothèses</StatusBadge>;
    if (st === 'simulation') return <StatusBadge tone="lavender">Simulation uniquement</StatusBadge>;
    return <StatusBadge tone="err">Bloqué</StatusBadge>;
  };

  return (
    <div className="stack-20">
      <div className="page-header">
        <div>
          <h1 className="page-title">Tableau de maturation des données</h1>
          <p className="page-subtitle">
            Audit en temps réel indiquant quelles fonctionnalités analytiques sont disponibles, fondées sur des hypothèses, simulées ou bloquées par manque de données.
          </p>
        </div>
        <StatusBadge tone={report.completenessPct >= 75 ? 'ok' : report.completenessPct >= 40 ? 'warn' : 'err'}>
          Complétude : {report.completenessPct}%
        </StatusBadge>
      </div>

      <div className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <strong style={{ color: '#fff' }}>Maturité globale de l’Étude 4</strong>
          <span className="mono">{report.completenessPct}%</span>
        </div>
        <div className="progress-track" style={{ marginBottom: 16 }}>
          <div className="progress-fill" style={{ width: `${report.completenessPct}%` }} />
        </div>
        <div className="kv-grid">
          <div className="kv-item">
            <div className="kv-label">Événements QC importés</div>
            <div className="kv-value mono">{report.qcEventsCount} ({report.uniqueDays} j)</div>
          </div>
          <div className="kv-item">
            <div className="kv-label">Planning actif</div>
            <div className="kv-value">{report.activeScheduleLabel || 'Aucun'}</div>
          </div>
          <div className="kv-item">
            <div className="kv-label">Réf. produits manquantes</div>
            <div className="kv-value mono">{report.missingProductRef}</div>
          </div>
          <div className="kv-item">
            <div className="kv-label">OF non rapprochés</div>
            <div className="kv-value mono">{report.unmatchedOrders}</div>
          </div>
          <div className="kv-item">
            <div className="kv-label">Paramètres coût manquants</div>
            <div className="kv-value">
              {[!report.costStatus.hasLaborRate && 'Taux horaire', !report.costStatus.hasReworkMinutes && 'Durée retouche', !report.costStatus.hasMaterialLoss && 'Perte rebut']
                .filter(Boolean)
                .join(', ') || 'Aucun'}
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="card-title-group">
            <span className="section-chip">Capacités</span>
            <div className="card-title">Matrice de disponibilité des analyses</div>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Fonctionnalité analytique</th><th>Statut</th><th>Détails &amp; contraintes</th></tr>
            </thead>
            <tbody>
              {report.features.map((f) => (
                <tr key={f.id}>
                  <td style={{ fontWeight: 700, color: '#fff' }}>{FEATURE_LABELS_FR[f.id] || f.name}</td>
                  <td>{featureBadge(f.status)}</td>
                  <td className="text-secondary" style={{ fontSize: 12.5 }}>{f.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="card-title-group">
            <span className="section-chip">Sources</span>
            <div className="card-title">Registre des sources de données opérationnelles</div>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Source de données</th><th>Propriétaire</th><th>Statut</th><th>Requis pour</th><th>Notes</th></tr>
            </thead>
            <tbody>
              {DATA_SOURCES_READINESS.map((src) => {
                const st = resolveSourceStatus(src.statusKey);
                const fr = SOURCE_LABELS_FR[src.id];
                return (
                  <tr key={src.id}>
                    <td style={{ fontWeight: 700, color: '#fff' }}>{fr?.name || src.name}</td>
                    <td className="text-secondary">{fr?.owner || src.owner}</td>
                    <td><StatusBadge tone={st.tone}>{st.label}</StatusBadge></td>
                    <td className="text-secondary" style={{ fontSize: 12 }}>{fr?.requiredFor || src.requiredFor.join(' · ')}</td>
                    <td className="text-subtle" style={{ fontSize: 12 }}>{fr?.notes || src.notes}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
