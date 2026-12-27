import {
  resolveActiveParameter,
  resolveReworkMinutes,
} from './costConfig.js';
import { buildProductMetadataMap } from './economicsEngine.js';

function round2(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

/**
 * Rework & Capacity Intelligence Engine.
 *
 * Formula:
 *   Rework capacity percentage = Rework hours / Available direct labor hours × 100
 *
 * Honesty rules:
 * - Never claims an exact pending rework backlog when QC export lacks explicit
 *   open/closed rework workflow timestamps. Instead displays a clearly labeled
 *   "event-based queue proxy" alongside historical completed rework events.
 * - Explicitly notes that capacity consumed by rework ≠ automatically lost finished output.
 */
export function computeCapacityIntelligence({
  events = [],
  laborCapacity = [],
  costAssumptions = [],
  productMetadata = [],
  activeScheduleVersion = null,
}) {
  const metaMap = buildProductMetadataMap(productMetadata);
  const laborRate = resolveActiveParameter(costAssumptions, 'loadedLaborRatePerHour');
  const smvParam = resolveActiveParameter(costAssumptions, 'standardMinuteValue');

  // Historical rework hours by month and line
  const byMonthMap = new Map();
  const byLineMap = new Map();
  const byProductMap = new Map();

  let totalFirstPassRetouche = 0;
  let totalReinspected = 0;
  let totalReinspectionConforme = 0;
  let totalReinspectionRetouche = 0;
  let totalReinspectionRejete = 0;
  let totalReworkHours = 0;
  let reworkEventsTimed = 0;
  let reworkEventsUntimed = 0;

  // Map available labor capacity by (period, line) and period totals
  const capByPeriod = new Map();
  const capByPeriodLine = new Map();
  for (const row of laborCapacity || []) {
    if (!row || typeof row.availableDirectLaborHours !== 'number' || row.availableDirectLaborHours <= 0) continue;
    const p = row.period || 'All';
    const l = row.productionLine || 'ALL';
    if (l === 'ALL') {
      capByPeriod.set(p, (capByPeriod.get(p) || 0) + row.availableDirectLaborHours);
    } else {
      capByPeriodLine.set(`${p}::${l}`, (capByPeriodLine.get(`${p}::${l}`) || 0) + row.availableDirectLaborHours);
      capByPeriod.set(p, (capByPeriod.get(p) || 0) + row.availableDirectLaborHours);
    }
  }

  // Historical rework rate by product/line for upcoming schedule forecast
  const prodStats = new Map();
  const lineStats = new Map();
  let globalFpInspected = 0;
  let globalFpRetouche = 0;

  for (const ev of events) {
    const month = ev.businessMonth || 'Unknown';
    const line = ev.productionLine || 'Unassigned';
    const prod = ev.productReference || 'Unassigned';

    if (ev.mode === 'firstPass') {
      globalFpInspected += 1;
      if (!prodStats.has(prod)) prodStats.set(prod, { inspected: 0, retouche: 0, minutesSum: 0, minutesCount: 0 });
      if (!lineStats.has(line)) lineStats.set(line, { inspected: 0, retouche: 0, minutesSum: 0, minutesCount: 0 });
      prodStats.get(prod).inspected += 1;
      lineStats.get(line).inspected += 1;
      if (ev.outcome === 'retouche') {
        globalFpRetouche += 1;
        totalFirstPassRetouche += 1;
        prodStats.get(prod).retouche += 1;
        lineStats.get(line).retouche += 1;
      }
    } else {
      totalReinspected += 1;
      if (ev.outcome === 'conforme') totalReinspectionConforme += 1;
      else if (ev.outcome === 'retouche') totalReinspectionRetouche += 1;
      else if (ev.outcome === 'rejete') totalReinspectionRejete += 1;
    }

    if (ev.outcome === 'retouche') {
      const rw = resolveReworkMinutes({
        assumptions: costAssumptions,
        productMetadataMap: metaMap,
        productReference: ev.productReference,
        defectIds: ev.defectIds,
      });

      const hours = rw ? rw.minutes / 60 : 0;
      if (rw) {
        reworkEventsTimed += 1;
        totalReworkHours += hours;
        if (prodStats.has(prod)) {
          prodStats.get(prod).minutesSum += rw.minutes;
          prodStats.get(prod).minutesCount += 1;
        }
        if (lineStats.has(line)) {
          lineStats.get(line).minutesSum += rw.minutes;
          lineStats.get(line).minutesCount += 1;
        }
      } else {
        reworkEventsUntimed += 1;
      }

      if (!byMonthMap.has(month)) byMonthMap.set(month, { period: month, reworkEvents: 0, reworkHours: 0, timed: false });
      const mb = byMonthMap.get(month);
      mb.reworkEvents += 1;
      if (rw) {
        mb.reworkHours += hours;
        mb.timed = true;
      }

      if (!byLineMap.has(line)) byLineMap.set(line, { productionLine: line, reworkEvents: 0, reworkHours: 0, timed: false });
      const lb = byLineMap.get(line);
      lb.reworkEvents += 1;
      if (rw) {
        lb.reworkHours += hours;
        lb.timed = true;
      }

      if (!byProductMap.has(prod)) byProductMap.set(prod, { productReference: prod, reworkEvents: 0, reworkHours: 0, timed: false });
      const pb = byProductMap.get(prod);
      pb.reworkEvents += 1;
      if (rw) {
        pb.reworkHours += hours;
        pb.timed = true;
      }
    }
  }

  const byMonth = [...byMonthMap.values()]
    .sort((a, b) => a.period.localeCompare(b.period))
    .map((m) => {
      const availHours = capByPeriod.get(m.period) ?? null;
      const capacityPct = m.timed && availHours ? round2((m.reworkHours / availHours) * 100) : null;
      return {
        period: m.period,
        reworkEvents: m.reworkEvents,
        reworkHours: m.timed ? round2(m.reworkHours) : null,
        availableDirectLaborHours: availHours,
        capacityConsumedPct: capacityPct,
        reworkCost: m.timed && laborRate ? round2(m.reworkHours * laborRate.value) : null,
      };
    });

  const totalConfiguredHours = [...capByPeriod.values()].reduce((s, h) => s + h, 0);
  const overallAvailableHours = totalConfiguredHours > 0 ? round2(totalConfiguredHours) : null;
  const overallCapacityPct =
    reworkEventsTimed > 0 && overallAvailableHours
      ? round2((totalReworkHours / overallAvailableHours) * 100)
      : null;

  const avgReworkMinutes =
    reworkEventsTimed > 0 ? round2((totalReworkHours * 60) / reworkEventsTimed) : null;

  const estimatedPendingProxy = Math.max(0, totalFirstPassRetouche - totalReinspected);
  const pendingHoursProxy =
    avgReworkMinutes !== null ? round2((estimatedPendingProxy * avgReworkMinutes) / 60) : null;

  const equivStandardMinutes =
    reworkEventsTimed > 0 ? round2(totalReworkHours * 60) : null;
  const equivGarmentsAtSmv =
    equivStandardMinutes !== null && smvParam && smvParam.value > 0
      ? Math.round(equivStandardMinutes / smvParam.value)
      : null;

  // Upcoming schedule workload forecast (transparent empirical baseline)
  const scheduleEntries = activeScheduleVersion?.entries || [];
  const defaultRate = globalFpInspected > 0 ? globalFpRetouche / globalFpInspected : null;
  const defaultMins = avgReworkMinutes ?? resolveActiveParameter(costAssumptions, 'defaultReworkMinutes')?.value ?? null;

  const scheduleForecastRows = scheduleEntries.map((entry) => {
    const qty = entry.dailyScheduledQuantity ?? entry.totalOrderQuantity ?? 0;
    const pStat = prodStats.get(entry.productReference);
    const lStat = lineStats.get(entry.productionLine);

    // Empirical Bayes shrinkage when sample size is small (pseudo-count k=20)
    const k = 20;
    let rateUsed = defaultRate;
    let rateBasis = 'historical-global';
    let sampleSize = globalFpInspected;

    if (pStat && pStat.inspected >= 5 && defaultRate !== null) {
      rateUsed = (pStat.retouche + k * defaultRate) / (pStat.inspected + k);
      rateBasis = `product-shrunk (n=${pStat.inspected})`;
      sampleSize = pStat.inspected;
    } else if (lStat && lStat.inspected >= 5 && defaultRate !== null) {
      rateUsed = (lStat.retouche + k * defaultRate) / (lStat.inspected + k);
      rateBasis = `line-shrunk (n=${lStat.inspected})`;
      sampleSize = lStat.inspected;
    }

    const minsUsed =
      pStat && pStat.minutesCount >= 3
        ? pStat.minutesSum / pStat.minutesCount
        : defaultMins;

    if (rateUsed === null || qty <= 0) {
      return {
        scheduleEntryId: entry.scheduleEntryId,
        businessDate: entry.businessDate,
        productionLine: entry.productionLine,
        orderNumber: entry.orderNumber,
        productReference: entry.productReference,
        plannedQty: qty,
        rateBasis: 'insufficient-history',
        sampleSize,
        expectedReworkQty: null,
        lowReworkQty: null,
        highReworkQty: null,
        expectedHours: null,
        expectedCost: null,
      };
    }

    const expectedQty = qty * rateUsed;
    // Binomial 90% uncertainty band (±1.645 * sqrt(p*(1-p)*n)) — floored at 0
    const std = Math.sqrt(Math.max(0, rateUsed * (1 - rateUsed) * qty));
    const lowQty = Math.max(0, Math.floor(expectedQty - 1.645 * std));
    const highQty = Math.ceil(expectedQty + 1.645 * std);
    const expectedHours = minsUsed !== null ? (expectedQty * minsUsed) / 60 : null;
    const expectedCost = expectedHours !== null && laborRate ? expectedHours * laborRate.value : null;

    return {
      scheduleEntryId: entry.scheduleEntryId,
      businessDate: entry.businessDate,
      productionLine: entry.productionLine,
      orderNumber: entry.orderNumber,
      productReference: entry.productReference,
      plannedQty: qty,
      rateUsed: Math.round(rateUsed * 10000) / 10000,
      rateBasis,
      sampleSize,
      expectedReworkQty: Math.round(expectedQty * 10) / 10,
      lowReworkQty: lowQty,
      highReworkQty: highQty,
      expectedHours: expectedHours !== null ? round2(expectedHours) : null,
      expectedCost: expectedCost !== null ? round2(expectedCost) : null,
    };
  });

  const forecastTotals = scheduleForecastRows.reduce(
    (acc, r) => {
      acc.plannedQty += r.plannedQty || 0;
      if (r.expectedReworkQty !== null) {
        acc.hasForecast = true;
        acc.expectedReworkQty += r.expectedReworkQty;
        acc.lowReworkQty += r.lowReworkQty || 0;
        acc.highReworkQty += r.highReworkQty || 0;
      }
      if (r.expectedHours !== null) acc.expectedHours += r.expectedHours;
      if (r.expectedCost !== null) acc.expectedCost += r.expectedCost;
      return acc;
    },
    { hasForecast: false, plannedQty: 0, expectedReworkQty: 0, lowReworkQty: 0, highReworkQty: 0, expectedHours: 0, expectedCost: 0 },
  );

  // Peak capacity alerts vs configured capacity
  const overloadedMonths = byMonth.filter((m) => m.capacityConsumedPct !== null && m.capacityConsumedPct > 15);

  return {
    backlogHonesty: {
      exactOpenClosedStatusAvailable: false,
      note: 'QC export v1.0.0 records inspection events without open/closed retouch timestamps. "Estimated pending queue" is an event-level proxy (firstPass retouche − total reinspections) and is NOT a verified physical WIP count.',
    },
    summary: {
      firstPassSentToRework: totalFirstPassRetouche,
      totalReinspected,
      completedReworkAccepted: totalReinspectionConforme,
      reworkReturnedAgain: totalReinspectionRetouche,
      reworkEndedRejected: totalReinspectionRejete,
      estimatedPendingProxy,
      pendingHoursProxy,
      avgReworkMinutes,
      totalReworkHours: reworkEventsTimed > 0 ? round2(totalReworkHours) : null,
      availableDirectLaborHours: overallAvailableHours,
      reworkCapacityPct: overallCapacityPct,
      equivalentStandardMinutes: equivStandardMinutes,
      equivalentGarmentsAtSmv: equivGarmentsAtSmv,
      reworkEventsTimed,
      reworkEventsUntimed,
      estimatedFteEquivalent:
        reworkEventsTimed > 0 ? round2(totalReworkHours / 173.3) : null, // standard monthly FTE hrs reference
    },
    displacementCaveat:
      'Capacity consumed by rework is NOT automatically equal to lost finished production. Lost output can only be claimed when planned-line displacement is demonstrated with validated operational data.',
    byMonth,
    byLine: [...byLineMap.values()]
      .map((l) => ({
        productionLine: l.productionLine,
        reworkEvents: l.reworkEvents,
        reworkHours: l.timed ? round2(l.reworkHours) : null,
        reworkCost: l.timed && laborRate ? round2(l.reworkHours * laborRate.value) : null,
      }))
      .sort((a, b) => (b.reworkHours ?? b.reworkEvents) - (a.reworkHours ?? a.reworkEvents)),
    byProduct: [...byProductMap.values()]
      .map((p) => ({
        productReference: p.productReference,
        reworkEvents: p.reworkEvents,
        reworkHours: p.timed ? round2(p.reworkHours) : null,
        reworkCost: p.timed && laborRate ? round2(p.reworkHours * laborRate.value) : null,
      }))
      .sort((a, b) => (b.reworkHours ?? b.reworkEvents) - (a.reworkHours ?? a.reworkEvents)),
    upcomingForecast: {
      hasActiveSchedule: Boolean(activeScheduleVersion && scheduleEntries.length > 0),
      activeScheduleLabel: activeScheduleVersion?.revisionLabel || null,
      hasHistory: defaultRate !== null,
      totals: {
        ...forecastTotals,
        expectedReworkQty: round2(forecastTotals.expectedReworkQty),
        expectedHours: defaultMins !== null && forecastTotals.hasForecast ? round2(forecastTotals.expectedHours) : null,
        expectedCost: defaultMins !== null && laborRate && forecastTotals.hasForecast ? round2(forecastTotals.expectedCost) : null,
      },
      rows: scheduleForecastRows,
    },
    overloadedMonths,
    capByPeriodLineSize: capByPeriodLine.size,
  };
}
