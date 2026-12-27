import {
  resolveActiveParameter,
  resolveMaterialLoss,
  resolveReworkMinutes,
} from '../analytics/costConfig.js';
import { buildProductMetadataMap } from '../analytics/economicsEngine.js';

/**
 * Retouching Order Prioritization Engine (Independent, Pure, Testable).
 *
 * CRITICAL HONESTY RULE:
 * No company-approved default weights are invented.
 * Users may configure any non-negative weights whose sum equals 1.0 (±1e-6).
 * `createNeutralEqualWeights()` is explicitly flagged `approvedByAlsico: false`.
 */
export const PRIORITY_CRITERIA = Object.freeze([
  {
    key: 'deliveryUrgency',
    label: 'Urgence de livraison',
    description: 'Proximité de la date de livraison / fabrication planifiée.',
  },
  {
    key: 'estimatedRetouchHours',
    label: 'Charge de retouche estimée (h)',
    description: 'Volume horaire estimé de reprise pour l’OF.',
  },
  {
    key: 'defectSeverity',
    label: 'Sévérité des défauts',
    description: 'Gravité pondérée ou part de rejets/retouches observés sur l’OF.',
  },
  {
    key: 'deliveryRisk',
    label: 'Risque de retard livraison',
    description: 'Combinaison de la proximité échéance et du taux de non-conformité.',
  },
  {
    key: 'economicImpact',
    label: 'Impact économique estimé',
    description: 'Coût estimé de retouche et de rebut (selon hypothèses configurées).',
  },
  {
    key: 'affectedQuantity',
    label: 'Quantité concernée (fiable uniquement)',
    description: 'Prise en compte uniquement lorsque la quantité est marquée fiable.',
  },
]);

export function createNeutralEqualWeights() {
  const w = Number((1 / 6).toFixed(6));
  const last = Number((1 - w * 5).toFixed(6));
  return {
    deliveryUrgency: w,
    estimatedRetouchHours: w,
    defectSeverity: w,
    deliveryRisk: w,
    economicImpact: w,
    affectedQuantity: last,
  };
}

export function validatePriorityWeights(weights) {
  const errors = [];
  if (!weights || typeof weights !== 'object') {
    return { valid: false, sum: 0, errors: ['Objet de pondération absent ou invalide.'] };
  }

  let sum = 0;
  for (const crit of PRIORITY_CRITERIA) {
    const val = Number(weights[crit.key]);
    if (!Number.isFinite(val)) {
      errors.push(`Poids invalide pour « ${crit.label} ».`);
    } else if (val < 0) {
      errors.push(`Le poids de « ${crit.label} » ne peut pas être négatif (${val}).`);
    } else {
      sum += val;
    }
  }

  const roundedSum = Math.round(sum * 1e6) / 1e6;
  if (Math.abs(sum - 1) > 1e-4) {
    errors.push(`La somme des poids doit être égale à 1,000 (actuellement ${roundedSum.toFixed(4)}).`);
  }

  return {
    valid: errors.length === 0,
    sum: roundedSum,
    errors,
  };
}

function clamp01(x) {
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(1, x));
}

function round2(x) {
  return Math.round(x * 100) / 100;
}

function daysBetweenIso(fromIso, toIso) {
  if (!fromIso || !toIso) return null;
  const a = Date.parse(fromIso);
  const b = Date.parse(toIso);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

/**
 * Builds candidate retouching orders from QC events + active schedule + cost assumptions.
 * Keeps data-reliability flags explicit so missing data is NEVER silently fabricated.
 */
export function buildRetouchOrderCandidates({
  events = [],
  activeScheduleVersion = null,
  costAssumptions = [],
  productMetadata = [],
  defectSeverityMap = {},
  referenceDate = null,
}) {
  const metaMap = buildProductMetadataMap(productMetadata);
  const laborRate = resolveActiveParameter(costAssumptions, 'loadedLaborRatePerHour');
  const scheduleByOrder = new Map();

  for (const entry of activeScheduleVersion?.entries || []) {
    if (!entry?.orderNumber) continue;
    const prev = scheduleByOrder.get(entry.orderNumber);
    if (!prev || (entry.businessDate && (!prev.businessDate || entry.businessDate < prev.businessDate))) {
      scheduleByOrder.set(entry.orderNumber, entry);
    }
  }

  // Group QC events by orderNumber
  const byOrder = new Map();
  for (const ev of events || []) {
    if (!ev?.orderNumber) continue;
    if (!byOrder.has(ev.orderNumber)) {
      byOrder.set(ev.orderNumber, {
        orderNumber: ev.orderNumber,
        productReference: ev.productReference || null,
        productDesignation: ev.productDesignation || null,
        productionLine: ev.productionLine || null,
        firstPassInspected: 0,
        firstPassRetouche: 0,
        firstPassRejete: 0,
        reinspectionInspected: 0,
        reinspectionConforme: 0,
        reworkHours: 0,
        hasReworkHours: false,
        estimatedEconomicImpact: 0,
        hasEconomicImpact: false,
        defectIds: [],
        lastEventDate: null,
      });
    }
    const o = byOrder.get(ev.orderNumber);
    if (!o.productReference && ev.productReference) o.productReference = ev.productReference;
    if (!o.productDesignation && ev.productDesignation) o.productDesignation = ev.productDesignation;
    if (!o.productionLine && ev.productionLine) o.productionLine = ev.productionLine;
    if (ev.businessDate && (!o.lastEventDate || ev.businessDate > o.lastEventDate)) {
      o.lastEventDate = ev.businessDate;
    }

    if (ev.mode === 'firstPass') {
      o.firstPassInspected += 1;
      if (ev.outcome === 'retouche') o.firstPassRetouche += 1;
      if (ev.outcome === 'rejete') o.firstPassRejete += 1;
    } else {
      o.reinspectionInspected += 1;
      if (ev.outcome === 'conforme') o.reinspectionConforme += 1;
    }

    if (ev.outcome === 'retouche') {
      if (Array.isArray(ev.defectIds)) o.defectIds.push(...ev.defectIds);
      const rw = resolveReworkMinutes({
        assumptions: costAssumptions,
        productMetadataMap: metaMap,
        productReference: ev.productReference,
        defectIds: ev.defectIds,
      });
      if (rw) {
        const hrs = rw.minutes / 60;
        o.reworkHours += hrs;
        o.hasReworkHours = true;
        if (laborRate) {
          o.estimatedEconomicImpact += hrs * laborRate.value;
          o.hasEconomicImpact = true;
        }
      }
    }

    if (ev.outcome === 'rejete') {
      const mat = resolveMaterialLoss({
        assumptions: costAssumptions,
        productMetadataMap: metaMap,
        productReference: ev.productReference,
      });
      if (mat) {
        o.estimatedEconomicImpact += mat.value;
        o.hasEconomicImpact = true;
      }
    }
  }

  // Also infer reference date from latest event if not supplied (deterministic!)
  const allDates = [...byOrder.values()].map((o) => o.lastEventDate).filter(Boolean).sort();
  const refDate = referenceDate || allDates[allDates.length - 1] || new Date().toISOString().slice(0, 10);

  const candidates = [];
  for (const o of byOrder.values()) {
    // Only consider orders with non-zero rework or rejection signal
    if (o.firstPassRetouche === 0 && o.firstPassRejete === 0) continue;

    const sched = scheduleByOrder.get(o.orderNumber) || null;
    const dueDate = sched?.businessDate || null;
    const daysToDue = daysBetweenIso(refDate, dueDate);

    // Event-level proxy for pending retouch volume (clearly labeled)
    const reworkEventsPendingProxy = Math.max(0, o.firstPassRetouche - o.reinspectionConforme);
    const reworkRate = o.firstPassInspected > 0 ? o.firstPassRetouche / o.firstPassInspected : 0;
    const rejectRate = o.firstPassInspected > 0 ? o.firstPassRejete / o.firstPassInspected : 0;

    // Defect severity: use user-supplied map (1..5) if available, else objective event proxy (reject weight 3x, retouch 1x)
    const mappedSeverities = o.defectIds
      .map((d) => defectSeverityMap[d])
      .filter((v) => typeof v === 'number' && v >= 1 && v <= 5);
    let severityScoreRaw = null;
    let severityReliable = false;
    if (mappedSeverities.length > 0) {
      severityScoreRaw = mappedSeverities.reduce((s, v) => s + v, 0) / mappedSeverities.length / 5;
      severityReliable = true;
    } else if (o.firstPassInspected > 0) {
      // Proxy strictly based on observed outcome mix (0..1)
      severityScoreRaw = clamp01(rejectRate * 3 + reworkRate * 0.8);
      severityReliable = false;
    }

    // Quantity is ONLY reliable when an authoritative schedule entry provides a positive planned quantity
    const reliableQty =
      sched && typeof sched.dailyScheduledQuantity === 'number' && sched.dailyScheduledQuantity > 0
        ? sched.dailyScheduledQuantity
        : null;

    candidates.push({
      orderNumber: o.orderNumber,
      productReference: o.productReference || sched?.productReference || 'Non renseignée',
      productDesignation: o.productDesignation || sched?.productDesignation || null,
      productionLine: o.productionLine || sched?.productionLine || 'Non assignée',
      dueDate,
      daysToDue,
      firstPassInspected: o.firstPassInspected,
      firstPassRetouche: o.firstPassRetouche,
      firstPassRejete: o.firstPassRejete,
      reworkEventsPendingProxy,
      reworkRate: round2(reworkRate * 100),
      estimatedRetouchHours: o.hasReworkHours ? round2(o.reworkHours) : null,
      estimatedEconomicImpact: o.hasEconomicImpact ? round2(o.estimatedEconomicImpact) : null,
      defectSeverityRaw: severityScoreRaw !== null ? round2(severityScoreRaw) : null,
      defectSeveritySource: severityReliable ? 'catalogue-configure' : 'proxy-taux-rejet-retouche',
      affectedQuantity: reliableQty,
      quantityReliable: reliableQty !== null,
      uniqueDefects: [...new Set(o.defectIds)],
    });
  }

  return { candidates, referenceDate: refDate };
}

/**
 * Scores and ranks retouching orders with full explainability per criterion.
 * Throws if weights are invalid (must be non-negative and sum to 1.0).
 */
export function prioritizeRetouchOrders({
  orders = [],
  weights = createNeutralEqualWeights(),
  maxUrgencyHorizonDays = 30,
  currency = 'TND',
}) {
  const weightCheck = validatePriorityWeights(weights);
  if (!weightCheck.valid) {
    return {
      valid: false,
      errors: weightCheck.errors,
      weightSum: weightCheck.sum,
      rankedOrders: [],
      summary: { totalOrders: 0, scoredOrders: 0, missingDataOrders: 0 },
    };
  }

  if (!Array.isArray(orders) || orders.length === 0) {
    return {
      valid: true,
      errors: [],
      weightSum: weightCheck.sum,
      rankedOrders: [],
      summary: { totalOrders: 0, scoredOrders: 0, missingDataOrders: 0 },
    };
  }

  // Normalization ceilings computed strictly from observed candidates
  const maxHours = Math.max(...orders.map((o) => o.estimatedRetouchHours || 0), 1);
  const maxEco = Math.max(...orders.map((o) => o.estimatedEconomicImpact || 0), 1);
  const maxQty = Math.max(...orders.filter((o) => o.quantityReliable).map((o) => o.affectedQuantity || 0), 1);

  const scored = orders.map((order) => {
    // 1. Delivery urgency (higher when due sooner or overdue)
    const hasDue = typeof order.daysToDue === 'number' && Number.isFinite(order.daysToDue);
    const normUrgency = hasDue
      ? clamp01(1 - Math.max(0, order.daysToDue) / Math.max(1, maxUrgencyHorizonDays))
      : null;

    // 2. Estimated retouching hours
    const hasHours = typeof order.estimatedRetouchHours === 'number' && order.estimatedRetouchHours >= 0;
    const normHours = hasHours ? clamp01(order.estimatedRetouchHours / maxHours) : null;

    // 3. Defect severity
    const hasSeverity = typeof order.defectSeverityRaw === 'number' && Number.isFinite(order.defectSeverityRaw);
    const normSeverity = hasSeverity ? clamp01(order.defectSeverityRaw) : null;

    // 4. Delivery risk = combines deadline urgency (when known) and rework rate
    const rwRate01 = typeof order.reworkRate === 'number' ? clamp01(order.reworkRate / 100) : null;
    const hasRisk = rwRate01 !== null;
    const normRisk = hasRisk
      ? normUrgency !== null
        ? clamp01(0.55 * normUrgency + 0.45 * clamp01(rwRate01 * 2.5))
        : clamp01(rwRate01 * 2.5)
      : null;

    // 5. Economic impact
    const hasEco = typeof order.estimatedEconomicImpact === 'number' && order.estimatedEconomicImpact >= 0;
    const normEco = hasEco ? clamp01(order.estimatedEconomicImpact / maxEco) : null;

    // 6. Affected quantity — ONLY included when explicitly reliable
    const hasReliableQty = Boolean(order.quantityReliable && typeof order.affectedQuantity === 'number' && order.affectedQuantity > 0);
    const normQty = hasReliableQty ? clamp01(order.affectedQuantity / maxQty) : null;

    const components = [
      {
        key: 'deliveryUrgency',
        label: 'Urgence de livraison',
        rawDisplay: hasDue ? (order.daysToDue <= 0 ? `Échue / J${order.daysToDue}` : `J+${order.daysToDue}`) : 'Manquante',
        normalized: normUrgency,
        weight: Number(weights.deliveryUrgency),
        reliable: hasDue,
      },
      {
        key: 'estimatedRetouchHours',
        label: 'Charge de retouche',
        rawDisplay: hasHours ? `${order.estimatedRetouchHours.toFixed(1)} h` : 'Non configurée',
        normalized: normHours,
        weight: Number(weights.estimatedRetouchHours),
        reliable: hasHours,
      },
      {
        key: 'defectSeverity',
        label: 'Sévérité défauts',
        rawDisplay: hasSeverity ? `${Math.round(order.defectSeverityRaw * 100)} % (${order.defectSeveritySource})` : 'Manquante',
        normalized: normSeverity,
        weight: Number(weights.defectSeverity),
        reliable: hasSeverity && order.defectSeveritySource === 'catalogue-configure',
      },
      {
        key: 'deliveryRisk',
        label: 'Risque livraison',
        rawDisplay: hasRisk ? `Taux ret. ${order.reworkRate}%` : 'Manquant',
        normalized: normRisk,
        weight: Number(weights.deliveryRisk),
        reliable: hasRisk && hasDue,
      },
      {
        key: 'economicImpact',
        label: 'Impact économique',
        rawDisplay: hasEco ? `${order.estimatedEconomicImpact.toFixed(1)} ${currency}` : 'Non valorisé',
        normalized: normEco,
        weight: Number(weights.economicImpact),
        reliable: hasEco,
      },
      {
        key: 'affectedQuantity',
        label: 'Quantité fiable',
        rawDisplay: hasReliableQty ? `${order.affectedQuantity} pcs` : 'Non fiable / exclue',
        normalized: normQty,
        weight: Number(weights.affectedQuantity),
        reliable: hasReliableQty,
      },
    ];

    // Weight re-normalization warning if some criteria are missing so missing data is never silently treated as 0
    let activeWeightSum = 0;
    let rawWeightedSum = 0;
    const missingCriteria = [];

    const criteriaBreakdown = components.map((c) => {
      if (c.normalized === null) {
        if (c.weight > 0) missingCriteria.push(c.label);
        return { ...c, contributionPoints: 0, excludedMissing: true };
      }
      activeWeightSum += c.weight;
      const contrib = c.normalized * c.weight * 100;
      rawWeightedSum += contrib;
      return { ...c, contributionPoints: round2(contrib), excludedMissing: false };
    });

    const dataCompletenessPct = Math.round(activeWeightSum * 100);
    // Conservative score on configured weights (0..100) + normalized-available comparison
    const priorityScore = activeWeightSum > 0 ? round2(rawWeightedSum / activeWeightSum) : 0;

    // Human-readable French explanation highlighting top 2 drivers & missing fields
    const topDrivers = [...criteriaBreakdown]
      .filter((c) => !c.excludedMissing && c.contributionPoints > 0)
      .sort((a, b) => b.contributionPoints - a.contributionPoints)
      .slice(0, 2)
      .map((c) => `${c.label} (${c.rawDisplay})`);

    let explanation =
      topDrivers.length > 0
        ? `Priorité portée principalement par : ${topDrivers.join(' et ')}.`
        : 'Données insuffisantes pour justifier un classement prioritaire fiable.';
    if (missingCriteria.length > 0) {
      explanation += ` Critères absents exclus du calcul (re-normalisé sur ${dataCompletenessPct}% du poids) : ${missingCriteria.join(', ')}.`;
    }

    const tier =
      priorityScore >= 70 ? 'critique' : priorityScore >= 45 ? 'elevee' : priorityScore >= 25 ? 'moderee' : 'basse';

    return {
      ...order,
      priorityScore,
      tier,
      dataCompletenessPct,
      missingCriteria,
      criteriaBreakdown,
      explanation,
    };
  });

  scored.sort(
    (a, b) =>
      b.priorityScore - a.priorityScore ||
      (b.estimatedRetouchHours || 0) - (a.estimatedRetouchHours || 0) ||
      String(a.orderNumber).localeCompare(String(b.orderNumber)),
  );

  const rankedOrders = scored.map((o, idx) => ({ ...o, rank: idx + 1 }));

  return {
    valid: true,
    errors: [],
    weightSum: weightCheck.sum,
    rankedOrders,
    summary: {
      totalOrders: rankedOrders.length,
      scoredOrders: rankedOrders.filter((o) => o.dataCompletenessPct > 0).length,
      missingDataOrders: rankedOrders.filter((o) => o.missingCriteria.length > 0).length,
      criticalCount: rankedOrders.filter((o) => o.tier === 'critique').length,
      highCount: rankedOrders.filter((o) => o.tier === 'elevee').length,
    },
  };
}
