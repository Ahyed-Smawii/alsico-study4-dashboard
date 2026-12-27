import {
  resolveActiveParameter,
  resolveMaterialLoss,
  resolveReworkMinutes,
  summarizeCostConfigReadiness,
} from './costConfig.js';

function safeRate(num, den) {
  if (!den || den <= 0) return null;
  return Math.round((num / den) * 10000) / 10000;
}

function round2(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

export function buildProductMetadataMap(productMetadata = []) {
  return new Map(
    (productMetadata || [])
      .filter((m) => m && m.productReference)
      .map((m) => [m.productReference, m]),
  );
}

/**
 * Extracts distinct filter values from QC events + product metadata.
 */
export function extractFilterOptions(events = [], productMetadata = []) {
  const metaMap = buildProductMetadataMap(productMetadata);
  const periods = new Set();
  const products = new Set();
  const families = new Set();
  const orders = new Set();
  const lines = new Set();
  const defects = new Set();

  for (const e of events) {
    if (e.businessMonth) periods.add(e.businessMonth);
    if (e.productReference) {
      products.add(e.productReference);
      const fam = metaMap.get(e.productReference)?.productFamily;
      if (fam) families.add(fam);
    }
    if (e.orderNumber) orders.add(e.orderNumber);
    if (e.productionLine) lines.add(e.productionLine);
    if (Array.isArray(e.defectIds)) {
      for (const d of e.defectIds) defects.add(d);
    }
  }

  return {
    periods: [...periods].sort(),
    products: [...products].sort(),
    families: [...families].sort(),
    orders: [...orders].sort(),
    lines: [...lines].sort(),
    defects: [...defects].sort(),
  };
}

export function filterQcEvents(events = [], filters = {}, productMetadata = []) {
  const metaMap = buildProductMetadataMap(productMetadata);
  return events.filter((e) => {
    if (filters.period && filters.period !== 'all' && e.businessMonth !== filters.period) return false;
    if (filters.productReference && filters.productReference !== 'all' && e.productReference !== filters.productReference) return false;
    if (filters.productFamily && filters.productFamily !== 'all') {
      const fam = metaMap.get(e.productReference)?.productFamily || 'Unclassified';
      if (fam !== filters.productFamily) return false;
    }
    if (filters.orderNumber && filters.orderNumber !== 'all' && e.orderNumber !== filters.orderNumber) return false;
    if (filters.productionLine && filters.productionLine !== 'all' && e.productionLine !== filters.productionLine) return false;
    if (filters.defectCategory && filters.defectCategory !== 'all') {
      if (!Array.isArray(e.defectIds) || !e.defectIds.includes(filters.defectCategory)) return false;
    }
    return true;
  });
}

function makeEconomicBucket(key, label) {
  return {
    key,
    label,
    totalEvents: 0,
    firstPassInspected: 0,
    firstPassConforme: 0,
    firstPassRetouche: 0,
    firstPassRejete: 0,
    reinspectionInspected: 0,
    reinspectionConforme: 0,
    reinspectionRetouche: 0,
    reinspectionRejete: 0,
    defectOccurrences: 0,
    reworkHours: 0,
    hasReworkHours: false,
    reworkLaborCost: 0,
    scrapCost: 0,
    extraInspectionCost: 0,
    handlingCost: 0,
    externalFailureCost: 0,
    preventionCost: 0,
    appraisalCost: 0,
  };
}

function finalizeBucket(b, costReadiness) {
  const totalRejete = b.firstPassRejete + b.reinspectionRejete;
  const totalRetoucheEvents = b.firstPassRetouche + b.reinspectionRetouche;
  const reworkCostKnown = costReadiness.canCalculateReworkCost;
  const scrapCostKnown = costReadiness.canCalculateScrapCost;
  const hasAnyFailureCost =
    reworkCostKnown ||
    scrapCostKnown ||
    costReadiness.hasExtraInspection ||
    costReadiness.hasHandlingCost ||
    b.externalFailureCost > 0;

  const internalFailureCost = hasAnyFailureCost
    ? round2(
        (reworkCostKnown ? b.reworkLaborCost : 0) +
          (scrapCostKnown ? b.scrapCost : 0) +
          (costReadiness.hasExtraInspection ? b.extraInspectionCost : 0) +
          (costReadiness.hasHandlingCost ? b.handlingCost : 0),
      )
    : null;

  const copqTotal = hasAnyFailureCost
    ? round2((internalFailureCost || 0) + b.externalFailureCost)
    : null;

  const denominatorForUnitCost = b.firstPassInspected > 0 ? b.firstPassInspected : null;

  return {
    key: b.key,
    label: b.label,
    totalEvents: b.totalEvents,
    firstPassInspected: b.firstPassInspected,
    firstPassConforme: b.firstPassConforme,
    firstPassRetouche: b.firstPassRetouche,
    firstPassRejete: b.firstPassRejete,
    reinspectionInspected: b.reinspectionInspected,
    reinspectionConforme: b.reinspectionConforme,
    reinspectionRetouche: b.reinspectionRetouche,
    reinspectionRejete: b.reinspectionRejete,
    totalRetoucheEvents,
    totalRejete,
    defectOccurrences: b.defectOccurrences,
    firstPassYield: safeRate(b.firstPassConforme, b.firstPassInspected),
    firstPassReworkRate: safeRate(b.firstPassRetouche, b.firstPassInspected),
    firstPassRejectRate: safeRate(b.firstPassRejete, b.firstPassInspected),
    finalRejectRateProxy: safeRate(totalRejete, b.firstPassInspected),
    reworkHours: b.hasReworkHours ? round2(b.reworkHours) : null,
    reworkLaborCost: reworkCostKnown ? round2(b.reworkLaborCost) : null,
    scrapCost: scrapCostKnown ? round2(b.scrapCost) : null,
    extraInspectionCost: costReadiness.hasExtraInspection ? round2(b.extraInspectionCost) : null,
    handlingCost: costReadiness.hasHandlingCost ? round2(b.handlingCost) : null,
    internalFailureCost,
    externalFailureCost: round2(b.externalFailureCost),
    copqTotal,
    copqPerEvent:
      copqTotal !== null && denominatorForUnitCost
        ? round2(copqTotal / denominatorForUnitCost)
        : null,
    copqPer1000:
      copqTotal !== null && denominatorForUnitCost
        ? round2((copqTotal / denominatorForUnitCost) * 1000)
        : null,
    preventionCost: round2(b.preventionCost),
    appraisalCost: round2(b.appraisalCost),
  };
}

/**
 * Core Quality Economics & COPQ Calculation Engine.
 *
 * Formulas implemented explicitly:
 * - Rework labor hours = Reworked quantity × Average rework minutes / 60
 * - Rework labor cost  = Rework hours × Loaded hourly labor cost
 * - Estimated COPQ     = Internal failure costs + External failure costs
 * - Prevention & Appraisal costs are ALWAYS reported separately from COPQ.
 *
 * Grain honesty rule:
 * Because `alsico-qc-quality-export v1.0.0` does NOT contain a unique physical
 * garment serial ID linking firstPass → reinspection, this engine separates
 * event counts strictly by `mode` (`firstPass` vs `reinspection`) and marks
 * garment-level final disposition as event-based proxy.
 */
export function computeQualityEconomics({
  events = [],
  costAssumptions = [],
  productMetadata = [],
  externalCosts = [],
  filters = {},
}) {
  const filtered = filterQcEvents(events, filters, productMetadata);
  const metaMap = buildProductMetadataMap(productMetadata);
  const costReadiness = summarizeCostConfigReadiness(costAssumptions);

  const laborRate = resolveActiveParameter(costAssumptions, 'loadedLaborRatePerHour');
  const extraInsp = resolveActiveParameter(costAssumptions, 'extraInspectionCostPerEvent');
  const handling = resolveActiveParameter(costAssumptions, 'internalHandlingCostPerRetouch');

  const overall = makeEconomicBucket('all', 'All Filtered');
  const byMonthMap = new Map();
  const byProductMap = new Map();
  const byLineMap = new Map();
  const byOrderMap = new Map();
  const byDefectMap = new Map();

  let eventsWithReworkDuration = 0;
  let reworkEventsMissingDuration = 0;
  let scrapEventsMissingMaterialCost = 0;
  let usedAnyEstimatedParam = costReadiness.hasAnyEstimated;

  const ensure = (map, key, label) => {
    if (!map.has(key)) map.set(key, makeEconomicBucket(key, label));
    return map.get(key);
  };

  for (const ev of filtered) {
    const monthKey = ev.businessMonth || 'Unknown';
    const prodKey = ev.productReference || 'Unassigned';
    const prodLabel = ev.productDesignation
      ? `${prodKey} — ${ev.productDesignation}`
      : prodKey;
    const lineKey = ev.productionLine || 'Unassigned';
    const orderKey = ev.orderNumber || 'Unassigned';

    const buckets = [
      overall,
      ensure(byMonthMap, monthKey, monthKey),
      ensure(byProductMap, prodKey, prodLabel),
      ensure(byLineMap, lineKey, lineKey),
      ensure(byOrderMap, orderKey, orderKey),
    ];

    const defectCount = ev.outcome !== 'conforme' && Array.isArray(ev.defectIds) ? ev.defectIds.length : 0;

    let evReworkHours = 0;
    let evHasReworkHours = false;
    let evReworkCost = 0;
    let evScrapCost = 0;
    let evExtraInspCost = 0;
    let evHandlingCost = 0;

    if (ev.outcome === 'retouche') {
      const rwRes = resolveReworkMinutes({
        assumptions: costAssumptions,
        productMetadataMap: metaMap,
        productReference: ev.productReference,
        defectIds: ev.defectIds,
      });
      if (rwRes) {
        evReworkHours = rwRes.minutes / 60;
        evHasReworkHours = true;
        eventsWithReworkDuration += 1;
        if (!rwRes.isActual) usedAnyEstimatedParam = true;
        if (laborRate) {
          evReworkCost = evReworkHours * laborRate.value;
          if (!laborRate.isActual) usedAnyEstimatedParam = true;
        }
      } else {
        reworkEventsMissingDuration += 1;
      }
      if (handling) {
        evHandlingCost = handling.value;
        if (!handling.isActual) usedAnyEstimatedParam = true;
      }
    }

    if (ev.outcome === 'rejete') {
      const matRes = resolveMaterialLoss({
        assumptions: costAssumptions,
        productMetadataMap: metaMap,
        productReference: ev.productReference,
      });
      if (matRes) {
        evScrapCost = matRes.value;
        if (!matRes.isActual) usedAnyEstimatedParam = true;
      } else {
        scrapEventsMissingMaterialCost += 1;
      }
    }

    if (ev.mode === 'reinspection' && extraInsp) {
      evExtraInspCost = extraInsp.value;
      if (!extraInsp.isActual) usedAnyEstimatedParam = true;
    }

    for (const b of buckets) {
      b.totalEvents += 1;
      b.defectOccurrences += defectCount;
      if (ev.mode === 'firstPass') {
        b.firstPassInspected += 1;
        if (ev.outcome === 'conforme') b.firstPassConforme += 1;
        else if (ev.outcome === 'retouche') b.firstPassRetouche += 1;
        else if (ev.outcome === 'rejete') b.firstPassRejete += 1;
      } else {
        b.reinspectionInspected += 1;
        if (ev.outcome === 'conforme') b.reinspectionConforme += 1;
        else if (ev.outcome === 'retouche') b.reinspectionRetouche += 1;
        else if (ev.outcome === 'rejete') b.reinspectionRejete += 1;
      }

      if (evHasReworkHours) {
        b.reworkHours += evReworkHours;
        b.hasReworkHours = true;
      }
      b.reworkLaborCost += evReworkCost;
      b.scrapCost += evScrapCost;
      b.extraInspectionCost += evExtraInspCost;
      b.handlingCost += evHandlingCost;
    }

    if (ev.outcome !== 'conforme' && Array.isArray(ev.defectIds)) {
      for (const defectId of ev.defectIds) {
        if (!byDefectMap.has(defectId)) {
          byDefectMap.set(defectId, {
            defectId,
            occurrences: 0,
            firstPassOccurrences: 0,
            reinspectionOccurrences: 0,
            reworkEvents: 0,
            rejectEvents: 0,
          });
        }
        const d = byDefectMap.get(defectId);
        d.occurrences += 1;
        if (ev.mode === 'firstPass') d.firstPassOccurrences += 1;
        else d.reinspectionOccurrences += 1;
        if (ev.outcome === 'retouche') d.reworkEvents += 1;
        if (ev.outcome === 'rejete') d.rejectEvents += 1;
      }
    }
  }

  // Merge external failure, prevention, and appraisal costs (filtered by period if selected)
  for (const entry of externalCosts || []) {
    if (!entry || typeof entry.amount !== 'number' || !Number.isFinite(entry.amount) || entry.amount < 0) continue;
    if (filters.period && filters.period !== 'all' && entry.period !== filters.period) continue;
    const monthBucket = ensure(byMonthMap, entry.period || 'Unknown', entry.period || 'Unknown');

    if (entry.category === 'prevention') {
      overall.preventionCost += entry.amount;
      monthBucket.preventionCost += entry.amount;
    } else if (entry.category === 'appraisal') {
      overall.appraisalCost += entry.amount;
      monthBucket.appraisalCost += entry.amount;
    } else {
      overall.externalFailureCost += entry.amount;
      monthBucket.externalFailureCost += entry.amount;
    }
  }

  const summary = finalizeBucket(overall, costReadiness);
  const byMonth = [...byMonthMap.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((b) => finalizeBucket(b, costReadiness));

  const sortByLoss = (a, b) =>
    (b.copqTotal ?? -1) - (a.copqTotal ?? -1) ||
    (b.reworkHours ?? -1) - (a.reworkHours ?? -1) ||
    b.firstPassInspected - a.firstPassInspected;

  const byProduct = [...byProductMap.values()]
    .map((b) => {
      const fin = finalizeBucket(b, costReadiness);
      fin.productFamily = metaMap.get(b.key)?.productFamily || 'Unclassified';
      return fin;
    })
    .sort(sortByLoss);

  const byLine = [...byLineMap.values()]
    .map((b) => finalizeBucket(b, costReadiness))
    .sort(sortByLoss);

  const byOrder = [...byOrderMap.values()]
    .map((b) => finalizeBucket(b, costReadiness))
    .sort(sortByLoss);

  const byDefect = [...byDefectMap.values()].sort(
    (a, b) => b.occurrences - a.occurrences || a.defectId.localeCompare(b.defectId),
  );

  // Explicit disposition honesty summary (event-based proxy, NOT unique garment ID tracking)
  const netRetouchDelta = summary.firstPassRetouche - summary.reinspectionInspected;
  const disposition = {
    grainMode: 'inspection-event-level',
    uniqueGarmentIdAvailable: false,
    acceptedFirstPass: summary.firstPassConforme,
    sentForRework: summary.firstPassRetouche,
    rejectedFirstPass: summary.firstPassRejete,
    acceptedAfterRework: summary.reinspectionConforme,
    sentAgainForRework: summary.reinspectionRetouche,
    rejectedAtReinspection: summary.reinspectionRejete,
    totalInspectionEvents: summary.totalEvents,
    totalReinspectionEvents: summary.reinspectionInspected,
    totalDefectOccurrences: summary.defectOccurrences,
    unmatchedReworkQueueProxy: Math.max(0, netRetouchDelta),
    limitationNotice:
      'alsico-qc-quality-export v1.0.0 does not carry a physical garment serial ID. First-pass and reinspection events are counted separately to avoid double-counting the same garment, and accepted-after-rework / final-rejection counts cannot be reconciled to individual physical pieces without piece-level IDs.',
  };

  return {
    filteredEventCount: filtered.length,
    currency: costReadiness.currency,
    costReadiness,
    usedAnyEstimatedParam,
    summary,
    disposition,
    byMonth,
    byProduct,
    byLine,
    byOrder,
    byDefect,
    dataCompleteness: {
      eventsWithReworkDuration,
      reworkEventsMissingDuration,
      scrapEventsMissingMaterialCost,
      missingProductRef: filtered.filter((e) => !e.productReference).length,
      missingLine: filtered.filter((e) => !e.productionLine).length,
      missingOrder: filtered.filter((e) => !e.orderNumber).length,
    },
  };
}
