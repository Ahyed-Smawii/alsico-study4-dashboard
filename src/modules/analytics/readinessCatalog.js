import { summarizeCostConfigReadiness } from './costConfig.js';
import { ML_READINESS_THRESHOLDS } from './predictiveEngine.js';

/**
 * Dynamic Data Readiness Evaluator & Static Source Definitions.
 * Evaluates live Study 4 state — zero fabricated statuses.
 */
export const DATA_SOURCES_READINESS = Object.freeze([
  {
    id: 'production-schedule',
    name: 'Production Schedule (CSV / Excel)',
    owner: 'Planning / Study 4',
    statusKey: 'schedule',
    requiredFor: ['Plan vs. Inspected coverage', 'Upcoming rework workload forecast', 'OF matching'],
    notes: 'Manual upload wizard active. Awaiting real approved ALSICO planning template.',
  },
  {
    id: 'qc-quality-events',
    name: 'Quality Inspection Events (alsico-qc-quality-export v1.0.0)',
    owner: 'ALSICO QC App (separate)',
    statusKey: 'qc',
    requiredFor: ['First-pass yield', 'Rework & reject counts', 'Economic losses & anomaly detection'],
    notes: 'Read-only JSON file import ready. Never accesses QC IndexedDB directly.',
  },
  {
    id: 'cost-assumptions',
    name: 'Cost Parameters & Assumptions Register',
    owner: 'Finance / Industrial Engineering',
    statusKey: 'costs',
    requiredFor: ['Rework labor cost', 'Scrap material cost', 'Estimated COPQ'],
    notes: 'Every parameter records value, unit, date, source, owner, and actual vs. estimated flag.',
  },
  {
    id: 'labor-capacity',
    name: 'Available Direct Labor Hours (Capacity)',
    owner: 'Production Management',
    statusKey: 'capacity',
    requiredFor: ['Rework capacity %', 'Capacity pressure alerts'],
    notes: 'Required to compute Rework Hours ÷ Available Direct Labor Hours × 100.',
  },
  {
    id: 'actual-production-output',
    name: 'Actual Production Output / Yield (e.g., DIVA)',
    owner: 'Methods / Production',
    statusKey: 'missing',
    requiredFor: ['Confirmed total-output defect rate', 'Displaced-output verification'],
    notes: 'No approved export exists. Do NOT connect to Divatex without explicit authorization.',
  },
  {
    id: 'garment-serialization',
    name: 'Unique Physical Garment IDs & Rework Timestamps',
    owner: 'ALSICO QC / Methods',
    statusKey: 'missing',
    requiredFor: ['Exact piece-level final disposition', 'Exact open/closed retouch backlog'],
    notes: 'QC export v1.0.0 tracks inspection events without individual garment serial IDs.',
  },
  {
    id: 'methods-smv',
    name: 'Line Balancing & Standard Times (EQ*.xlsx)',
    owner: 'Methods Office',
    statusKey: 'unverified',
    requiredFor: ['Complexity-adjusted analysis', 'Standard garment equivalent'],
    notes: 'Engineering workbooks outside Study 4; not approved daily schedules.',
  },
]);

export function evaluateDataReadiness({
  activeVersion = null,
  qcEvents = [],
  qcImports = [],
  costAssumptions = [],
  laborCapacity = [],
  productMetadata = [],
}) {
  const costStatus = summarizeCostConfigReadiness(costAssumptions);
  const fpCount = qcEvents.filter((e) => e.mode === 'firstPass').length;
  const uniqueDays = new Set(qcEvents.map((e) => e.businessDate).filter(Boolean)).size;
  const missingProductRef = qcEvents.filter((e) => !e.productReference).length;
  const missingLine = qcEvents.filter((e) => !e.productionLine).length;
  const missingOrder = qcEvents.filter((e) => !e.orderNumber).length;

  let unmatchedOrders = 0;
  let uninspectedScheduledOrders = 0;
  if (activeVersion?.entries?.length && qcEvents.length > 0) {
    const schedOrders = new Set(activeVersion.entries.map((e) => e.orderNumber).filter(Boolean));
    const qcOrders = new Set(qcEvents.map((e) => e.orderNumber).filter(Boolean));
    unmatchedOrders = [...qcOrders].filter((o) => !schedOrders.has(o)).length;
    uninspectedScheduledOrders = [...schedOrders].filter((o) => !qcOrders.has(o)).length;
  }

  // Feature readiness matrix
  const features = [
    {
      id: 'first-pass-metrics',
      name: 'First-Pass Yield, Rework & Rejection Rates (Event Level)',
      status: qcEvents.length > 0 ? 'available' : 'blocked',
      reason: qcEvents.length > 0 ? `${fpCount} first-pass event(s) available.` : 'Import an authorized QC JSON export first.',
    },
    {
      id: 'piece-disposition',
      name: 'Exact Unique-Garment Final Disposition & Backlog',
      status: qcEvents.length > 0 ? 'partial' : 'blocked',
      reason: qcEvents.length > 0
        ? 'Event-level proxy only — QC v1.0.0 lacks physical garment serial IDs and open/closed rework timestamps.'
        : 'Requires QC inspection data and garment-level traceability.',
    },
    {
      id: 'rework-hours',
      name: 'Estimated Rework Labor Hours',
      status: qcEvents.length > 0 && costStatus.canCalculateReworkHours
        ? (costStatus.active.defaultReworkMinutes?.isActual ? 'available' : 'assumptions')
        : 'blocked',
      reason: !qcEvents.length
        ? 'Missing QC events.'
        : !costStatus.canCalculateReworkHours
          ? 'Configure average retouch duration (min/piece) in Assumptions Register.'
          : 'Calculated using configured retouch durations.',
    },
    {
      id: 'copq-engine',
      name: 'Cost of Poor Quality (COPQ) & Rework Cost',
      status: qcEvents.length > 0 && (costStatus.canCalculateReworkCost || costStatus.canCalculateScrapCost)
        ? (costStatus.hasAnyEstimated ? 'assumptions' : 'available')
        : 'blocked',
      reason: !qcEvents.length
        ? 'Missing QC events.'
        : !(costStatus.canCalculateReworkCost || costStatus.canCalculateScrapCost)
          ? 'Configure labor rate, retouch duration, and/or material loss per scrap piece.'
          : costStatus.hasAnyEstimated
            ? 'Based on configurable assumptions (at least one estimated parameter).'
            : 'All active cost parameters marked actual.',
    },
    {
      id: 'capacity-pct',
      name: 'Rework Capacity Percentage (%)',
      status: qcEvents.length > 0 && costStatus.canCalculateReworkHours && laborCapacity.length > 0
        ? 'assumptions'
        : qcEvents.length > 0
          ? 'partial'
          : 'blocked',
      reason: laborCapacity.length === 0
        ? 'Add available direct labor hours by period in Capacity & Assumptions.'
        : !costStatus.canCalculateReworkHours
          ? 'Configure average retouch duration first.'
          : 'Computed as Rework Hours ÷ Available Direct Labor Hours × 100.',
    },
    {
      id: 'schedule-forecast',
      name: 'Upcoming Schedule Rework Workload Forecast',
      status: activeVersion && qcEvents.length > 0 ? 'simulation' : 'blocked',
      reason: !activeVersion
        ? 'Publish an active production schedule.'
        : qcEvents.length === 0
          ? 'Import historical QC events.'
          : 'Statistical baseline forecast with uncertainty band (not ML-validated).',
    },
    {
      id: 'anomaly-detection',
      name: 'Statistical Anomaly Detection',
      status: fpCount >= 15 ? 'available' : 'blocked',
      reason: fpCount >= 15
        ? `Running on ${fpCount} first-pass events across ${uniqueDays} day(s).`
        : `Need ≥15 first-pass events (currently ${fpCount}).`,
    },
    {
      id: 'ml-forecasting',
      name: 'Machine Learning Forecasting (Trees / RF / GBoost)',
      status: fpCount >= ML_READINESS_THRESHOLDS.minFirstPassEvents && uniqueDays >= ML_READINESS_THRESHOLDS.minProductionDays
        ? 'partial'
        : 'blocked',
      reason: `Gate: ≥${ML_READINESS_THRESHOLDS.minFirstPassEvents} first-pass events & ≥${ML_READINESS_THRESHOLDS.minProductionDays} days (currently ${fpCount} events / ${uniqueDays} days).`,
    },
    {
      id: 'product-profitability',
      name: 'Product Profitability Analysis',
      status: 'blocked',
      reason: 'Intentionally blocked — requires authorized revenue/transfer prices and full absorption costs.',
    },
  ];

  // Completeness score across key readiness pillars
  const checks = [
    qcEvents.length > 0,
    Boolean(activeVersion),
    costStatus.hasLaborRate,
    costStatus.hasReworkMinutes,
    costStatus.hasMaterialLoss,
    laborCapacity.length > 0,
    missingProductRef === 0 && qcEvents.length > 0,
    productMetadata.length > 0,
  ];
  const completenessPct = Math.round((checks.filter(Boolean).length / checks.length) * 100);

  return {
    qcImportsCount: qcImports.length,
    qcEventsCount: qcEvents.length,
    firstPassEventsCount: fpCount,
    uniqueDays,
    activeScheduleLabel: activeVersion?.revisionLabel || null,
    missingProductRef,
    missingLine,
    missingOrder,
    unmatchedOrders,
    uninspectedScheduledOrders,
    costStatus,
    laborCapacityEntries: laborCapacity.length,
    productMetadataCount: productMetadata.length,
    completenessPct,
    features,
  };
}

export const PROPOSED_ANALYSIS_MODULES = Object.freeze([
  {
    id: 'first-pass-quality',
    title: 'Quality Economics & COPQ',
    category: 'Module 2 · Active',
    status: 'available',
    dependencies: ['Authorized QC export', 'Configured cost assumptions'],
    description: 'Event-level disposition, rework labor hours/cost, scrap loss, external failures, and separate prevention/appraisal tracking.',
  },
  {
    id: 'rework-capacity',
    title: 'Rework & Capacity Intelligence',
    category: 'Module 3 · Active',
    status: 'available',
    dependencies: ['QC events', 'Retouch duration', 'Available direct labor hours'],
    description: 'Rework hours by line/product, capacity consumption %, proxy queue monitoring, and schedule-based workload baseline.',
  },
  {
    id: 'predictive-warning',
    title: 'Predictive Baseline & Anomaly Detection',
    category: 'Module 4 · Active (Gated ML)',
    status: 'available',
    dependencies: ['Historical QC events', 'Time-ordered validation split'],
    description: 'Empirical Bayes baseline forecast with backtest metrics and interpretable anomaly detection. ML models remain gated by sample size.',
  },
]);
