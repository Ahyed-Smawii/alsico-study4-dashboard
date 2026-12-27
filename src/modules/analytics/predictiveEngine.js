import {
  resolveActiveParameter,
  resolveReworkMinutes,
} from './costConfig.js';
import { buildProductMetadataMap } from './economicsEngine.js';

function round2(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

function round4(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.round(n * 10000) / 10000;
}

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((s, x) => s + x, 0) / arr.length;
}

function stdDev(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(arr.reduce((s, x) => s + (x - m) ** 2, 0) / (arr.length - 1));
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function mad(arr) {
  if (!arr.length) return 0;
  const med = median(arr);
  return median(arr.map((x) => Math.abs(x - med)));
}

/**
 * Predictive Intelligence Engine:
 * 1) Transparent statistical baseline forecasting with time-ordered train/test evaluation.
 * 2) Interpretable statistical anomaly detection (rolling baseline, robust MAD/z-score,
 *    defect concentration, capacity exceedance, schedule-vs-inspection mismatch, reinspection spike).
 *
 * Honesty & ML gate:
 * Machine learning models (Decision Tree / Random Forest / Gradient Boosting) are NOT
 * fabricated or run on tiny datasets. Minimum gate: ≥500 validated firstPass events AND
 * ≥30 distinct production days before ML benchmarking is unlocked.
 */
export const ML_READINESS_THRESHOLDS = Object.freeze({
  minFirstPassEvents: 500,
  minProductionDays: 30,
  minOrderBuckets: 15,
  minObservationsForBacktest: 10,
});

export function runPredictiveForecasting({
  events = [],
  costAssumptions = [],
  productMetadata = [],
  activeScheduleVersion = null,
}) {
  const metaMap = buildProductMetadataMap(productMetadata);
  const laborRate = resolveActiveParameter(costAssumptions, 'loadedLaborRatePerHour');

  const fpEvents = events
    .filter((e) => e.mode === 'firstPass' && e.businessDate)
    .slice()
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));

  // Aggregate daily observations for time-ordered backtest
  const dailyMap = new Map();
  const orderDateBuckets = new Map();
  let timedSumMin = 0;
  let timedCount = 0;

  for (const ev of fpEvents) {
    if (!dailyMap.has(ev.businessDate)) {
      dailyMap.set(ev.businessDate, {
        date: ev.businessDate,
        inspected: 0,
        retouche: 0,
        rejete: 0,
      });
    }
    const d = dailyMap.get(ev.businessDate);
    d.inspected += 1;
    if (ev.outcome === 'retouche') d.retouche += 1;
    if (ev.outcome === 'rejete') d.rejete += 1;

    const bucketKey = `${ev.businessDate}::${ev.productionLine || 'Unassigned'}::${ev.productReference || 'Unassigned'}`;
    if (!orderDateBuckets.has(bucketKey)) {
      orderDateBuckets.set(bucketKey, {
        date: ev.businessDate,
        line: ev.productionLine || 'Unassigned',
        product: ev.productReference || 'Unassigned',
        inspected: 0,
        retouche: 0,
      });
    }
    const b = orderDateBuckets.get(bucketKey);
    b.inspected += 1;
    if (ev.outcome === 'retouche') b.retouche += 1;

    if (ev.outcome === 'retouche') {
      const rw = resolveReworkMinutes({
        assumptions: costAssumptions,
        productMetadataMap: metaMap,
        productReference: ev.productReference,
        defectIds: ev.defectIds,
      });
      if (rw) {
        timedSumMin += rw.minutes;
        timedCount += 1;
      }
    }
  }

  const dailySeries = [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  const allBuckets = [...orderDateBuckets.values()].sort((a, b) => a.date.localeCompare(b.date));
  const fallbackMins =
    timedCount > 0
      ? timedSumMin / timedCount
      : resolveActiveParameter(costAssumptions, 'defaultReworkMinutes')?.value ?? null;

  // Model readiness matrix
  const hasEnoughForBacktest =
    allBuckets.length >= ML_READINESS_THRESHOLDS.minObservationsForBacktest &&
    dailySeries.length >= 4;
  const mlUnlocked =
    fpEvents.length >= ML_READINESS_THRESHOLDS.minFirstPassEvents &&
    dailySeries.length >= ML_READINESS_THRESHOLDS.minProductionDays &&
    allBuckets.length >= ML_READINESS_THRESHOLDS.minOrderBuckets;

  let backtest = null;
  if (hasEnoughForBacktest) {
    // Strictly chronological 70% train / 30% test split (no leakage!)
    const splitIdx = Math.max(1, Math.floor(allBuckets.length * 0.7));
    const train = allBuckets.slice(0, splitIdx);
    const test = allBuckets.slice(splitIdx);

    const trainTotalInsp = train.reduce((s, r) => s + r.inspected, 0);
    const trainTotalRet = train.reduce((s, r) => s + r.retouche, 0);
    const globalRate = trainTotalInsp > 0 ? trainTotalRet / trainTotalInsp : 0;

    // Product/chain stats learned ONLY from train split
    const prodTrain = new Map();
    const lineTrain = new Map();
    for (const r of train) {
      if (!prodTrain.has(r.product)) prodTrain.set(r.product, { i: 0, r: 0 });
      if (!lineTrain.has(r.line)) lineTrain.set(r.line, { i: 0, r: 0 });
      prodTrain.get(r.product).i += r.inspected;
      prodTrain.get(r.product).r += r.retouche;
      lineTrain.get(r.line).i += r.inspected;
      lineTrain.get(r.line).r += r.retouche;
    }

    const k = 20; // Empirical Bayes shrinkage pseudo-count
    let absErrGlobal = 0;
    let sqErrGlobal = 0;
    let absErrShrunk = 0;
    let sqErrShrunk = 0;
    let absErrRateGlobal = 0;
    let absErrRateShrunk = 0;

    const testDetails = test.map((r) => {
      const actualRate = r.inspected > 0 ? r.retouche / r.inspected : 0;
      const predGlobalQty = r.inspected * globalRate;

      const p = prodTrain.get(r.product);
      const l = lineTrain.get(r.line);
      let shrunkRate = globalRate;
      if (p && p.i > 0) shrunkRate = (p.r + k * globalRate) / (p.i + k);
      else if (l && l.i > 0) shrunkRate = (l.r + k * globalRate) / (l.i + k);

      const predShrunkQty = r.inspected * shrunkRate;

      absErrGlobal += Math.abs(r.retouche - predGlobalQty);
      sqErrGlobal += (r.retouche - predGlobalQty) ** 2;
      absErrShrunk += Math.abs(r.retouche - predShrunkQty);
      sqErrShrunk += (r.retouche - predShrunkQty) ** 2;
      absErrRateGlobal += Math.abs(actualRate - globalRate);
      absErrRateShrunk += Math.abs(actualRate - shrunkRate);

      return {
        date: r.date,
        line: r.line,
        product: r.product,
        inspected: r.inspected,
        actualRetouche: r.retouche,
        predGlobalQty: round2(predGlobalQty),
        predShrunkQty: round2(predShrunkQty),
        errorShrunk: round2(r.retouche - predShrunkQty),
      };
    });

    const nTest = test.length;
    const maeGlobal = round2(absErrGlobal / nTest);
    const rmseGlobal = round2(Math.sqrt(sqErrGlobal / nTest));
    const maeShrunk = round2(absErrShrunk / nTest);
    const rmseShrunk = round2(Math.sqrt(sqErrShrunk / nTest));
    const rateMaeGlobal = round4(absErrRateGlobal / nTest);
    const rateMaeShrunk = round4(absErrRateShrunk / nTest);

    backtest = {
      splitStrategy: 'chronological 70% train / 30% holdout',
      trainBuckets: train.length,
      testBuckets: nTest,
      trainDateRange: { from: train[0]?.date, to: train[train.length - 1]?.date },
      testDateRange: { from: test[0]?.date, to: test[test.length - 1]?.date },
      models: [
        {
          id: 'historical-average',
          name: 'Historical Average Rate (Baseline)',
          type: 'Statistical Baseline',
          status: 'evaluated',
          maePieces: maeGlobal,
          rmsePieces: rmseGlobal,
          rateMae: rateMaeGlobal,
          sampleSize: trainTotalInsp,
          selected: maeGlobal <= maeShrunk,
        },
        {
          id: 'shrunk-product-chain',
          name: 'Product / Chain Empirical Bayes Rate',
          type: 'Statistical Hierarchical Baseline',
          status: 'evaluated',
          maePieces: maeShrunk,
          rmsePieces: rmseShrunk,
          rateMae: rateMaeShrunk,
          sampleSize: trainTotalInsp,
          selected: maeShrunk < maeGlobal,
        },
      ],
      improvementVsBaselinePct:
        maeGlobal > 0 ? round2(((maeGlobal - maeShrunk) / maeGlobal) * 100) : 0,
      testDetails: testDetails.slice(-15),
    };
  }

  // Monthly historical vs expected rework cost series
  const byMonthMap = new Map();
  for (const ev of fpEvents) {
    if (!byMonthMap.has(ev.businessMonth)) {
      byMonthMap.set(ev.businessMonth, { period: ev.businessMonth, inspected: 0, retouche: 0 });
    }
    const m = byMonthMap.get(ev.businessMonth);
    m.inspected += 1;
    if (ev.outcome === 'retouche') m.retouche += 1;
  }
  const months = [...byMonthMap.values()].sort((a, b) => a.period.localeCompare(b.period));
  const globalHistRate =
    fpEvents.length > 0 ? fpEvents.filter((e) => e.outcome === 'retouche').length / fpEvents.length : null;

  const monthlyComparison = months.map((m, idx) => {
    const prior = months.slice(0, idx);
    const priorInsp = prior.reduce((s, p) => s + p.inspected, 0);
    const priorRet = prior.reduce((s, p) => s + p.retouche, 0);
    const expectedRate = priorInsp >= 20 ? priorRet / priorInsp : globalHistRate;
    const expectedRetouche = expectedRate !== null ? m.inspected * expectedRate : null;
    const actualCost =
      fallbackMins !== null && laborRate ? round2(((m.retouche * fallbackMins) / 60) * laborRate.value) : null;
    const expectedCost =
      expectedRetouche !== null && fallbackMins !== null && laborRate
        ? round2(((expectedRetouche * fallbackMins) / 60) * laborRate.value)
        : null;
    return {
      period: m.period,
      inspected: m.inspected,
      actualRetouche: m.retouche,
      expectedRetouche: expectedRetouche !== null ? round2(expectedRetouche) : null,
      actualCost,
      expectedCost,
    };
  });

  // Model progression roadmap
  const modelCatalog = [
    {
      name: 'Historical Average Baseline',
      status: fpEvents.length >= 10 ? 'available' : 'insufficient-data',
      note: 'Global first-pass rework rate applied to planned quantity.',
    },
    {
      name: 'Product / Chain Empirical Bayes Rate',
      status: hasEnoughForBacktest ? 'available' : 'insufficient-data',
      note: 'Hierarchical shrinkage pulling small-sample products/chains toward the site mean (k=20).',
    },
    {
      name: 'Decision Tree / Random Forest / Gradient Boosting',
      status: mlUnlocked ? 'ready-for-benchmarking' : 'locked-insufficient-data',
      note: mlUnlocked
        ? 'Sample-size gate met. Recommended next step: run offline Python/scikit-learn cross-validation before deploying in production.'
        : `Locked until ≥${ML_READINESS_THRESHOLDS.minFirstPassEvents} first-pass events & ≥${ML_READINESS_THRESHOLDS.minProductionDays} production days (currently ${fpEvents.length} events, ${dailySeries.length} days).`,
    },
  ];

  // Append forward projection if active schedule exists
  let upcomingTotalExpectedCost = null;
  if (activeScheduleVersion?.entries?.length && globalHistRate !== null && fallbackMins !== null && laborRate) {
    const totalPlanned = activeScheduleVersion.entries.reduce(
      (s, e) => s + (e.dailyScheduledQuantity ?? e.totalOrderQuantity ?? 0),
      0,
    );
    upcomingTotalExpectedCost = round2(((totalPlanned * globalHistRate * fallbackMins) / 60) * laborRate.value);
  }

  return {
    sampleSummary: {
      firstPassEvents: fpEvents.length,
      productionDays: dailySeries.length,
      orderDateBuckets: allBuckets.length,
      monthsCovered: months.length,
      mlUnlocked,
      mlThresholds: ML_READINESS_THRESHOLDS,
    },
    limitations: [
      'Event-level grain: forecasts use first-pass rework events because unique physical garment IDs are not present in QC export v1.0.0.',
      'No external operating variables (machine age, operator skill, fabric batch, ambient humidity) are currently integrated.',
      'ML models (Trees / RF / GBoost) are intentionally gated to avoid overfitting or presenting fabricated accuracy.',
    ],
    modelCatalog,
    backtest,
    monthlyComparison,
    upcomingTotalExpectedCost,
  };
}

/**
 * Interpretable Statistical Anomaly Detection Engine.
 * Produces structured alerts with severity, baseline, magnitude, confidence,
 * and suggested investigation — never claiming root cause from correlation alone.
 */
export function detectOperationalAnomalies({
  events = [],
  laborCapacity = [],
  costAssumptions = [],
  productMetadata = [],
  activeScheduleVersion = null,
}) {
  const alerts = [];
  const metaMap = buildProductMetadataMap(productMetadata);
  const fpEvents = events.filter((e) => e.mode === 'firstPass');
  const riEvents = events.filter((e) => e.mode === 'reinspection');

  if (fpEvents.length < 15) {
    return {
      status: 'insufficient-data',
      alerts: [],
      summary: { total: 0, critical: 0, warning: 0, info: 0 },
      note: 'At least 15 first-pass inspection events are required to compute meaningful statistical baselines.',
    };
  }

  const globalRetRate = fpEvents.filter((e) => e.outcome === 'retouche').length / fpEvents.length;
  const globalRejRate = fpEvents.filter((e) => e.outcome === 'rejete').length / fpEvents.length;

  // 1) Daily rolling baseline & robust MAD / z-score check for rework & rejection spikes
  const byDay = new Map();
  for (const e of fpEvents) {
    if (!e.businessDate) continue;
    if (!byDay.has(e.businessDate)) byDay.set(e.businessDate, { date: e.businessDate, n: 0, ret: 0, rej: 0 });
    const d = byDay.get(e.businessDate);
    d.n += 1;
    if (e.outcome === 'retouche') d.ret += 1;
    if (e.outcome === 'rejete') d.rej += 1;
  }
  const dayList = [...byDay.values()].filter((d) => d.n >= 5).sort((a, b) => a.date.localeCompare(b.date));

  if (dayList.length >= 5) {
    const retRates = dayList.map((d) => d.ret / d.n);
    const rejRates = dayList.map((d) => d.rej / d.n);
    const retMed = median(retRates);
    const retMad = mad(retRates);
    const retStd = stdDev(retRates);

    const rejMed = median(rejRates);
    const rejStd = stdDev(rejRates);

    for (let i = 0; i < dayList.length; i += 1) {
      const d = dayList[i];
      const rRate = retRates[i];
      const robustZ = retMad > 0 ? (0.6745 * (rRate - retMed)) / retMad : retStd > 0 ? (rRate - retMed) / retStd : 0;

      if (robustZ >= 2.2 && rRate > retMed + 0.06) {
        const sev = robustZ >= 3.2 || rRate >= retMed * 2 ? 'critical' : 'warning';
        alerts.push({
          id: `anom-day-ret-${d.date}`,
          type: 'rework-rate-spike',
          title: 'Daily Rework Rate Spike',
          affectedEntity: `Site-wide · ${d.date}`,
          entityScope: 'date',
          measurement: `${round2(rRate * 100)}% (${d.ret}/${d.n})`,
          baseline: `${round2(retMed * 100)}% (robust median)`,
          magnitude: `+${round2((rRate - retMed) * 100)} pts (z=${round2(robustZ)})`,
          detectionDate: d.date,
          severity: sev,
          confidence: d.n >= 25 ? 'High' : 'Medium',
          suggestedInvestigation:
            'Review which orders/chains ran on this date, inspect top defect codes, and escalate recurring issues to Digital Kaizen Board (5 Whys / PDCA).',
        });
      }

      const jRate = rejRates[i];
      const rejZ = rejStd > 0 ? (jRate - rejMed) / rejStd : 0;
      if (rejZ >= 2.3 && d.rej >= 2 && jRate > rejMed + 0.03) {
        alerts.push({
          id: `anom-day-rej-${d.date}`,
          type: 'rejection-trend-spike',
          title: 'Abnormal Daily Rejection Level',
          affectedEntity: `Site-wide · ${d.date}`,
          entityScope: 'date',
          measurement: `${round2(jRate * 100)}% (${d.rej}/${d.n})`,
          baseline: `${round2(rejMed * 100)}% (median)`,
          magnitude: `+${round2((jRate - rejMed) * 100)} pts (z=${round2(rejZ)})`,
          detectionDate: d.date,
          severity: jRate >= Math.max(0.08, rejMed * 2.5) ? 'critical' : 'warning',
          confidence: d.n >= 20 ? 'High' : 'Medium',
          suggestedInvestigation:
            'Verify whether rejected garments represent fabric/material defects, irreversible assembly errors, or recording anomalies before closing the batch.',
        });
      }
    }
  }

  // 2) Product × Chain combination quality deterioration
  const comboMap = new Map();
  for (const e of fpEvents) {
    const key = `${e.productReference || 'Unassigned'} × ${e.productionLine || 'Unassigned'}`;
    if (!comboMap.has(key)) {
      comboMap.set(key, { key, product: e.productReference, line: e.productionLine, n: 0, ret: 0, rej: 0, lastDate: e.businessDate });
    }
    const c = comboMap.get(key);
    c.n += 1;
    if (e.outcome === 'retouche') c.ret += 1;
    if (e.outcome === 'rejete') c.rej += 1;
    if (e.businessDate && (!c.lastDate || e.businessDate > c.lastDate)) c.lastDate = e.businessDate;
  }

  for (const c of comboMap.values()) {
    if (c.n < 12) continue;
    const rate = c.ret / c.n;
    const diff = rate - globalRetRate;
    // binomial standard error against global site rate
    const se = Math.sqrt(Math.max(0.0001, (globalRetRate * (1 - globalRetRate)) / c.n));
    const z = diff / se;
    if (z >= 2.2 && diff >= 0.06) {
      alerts.push({
        id: `anom-combo-${c.key}`,
        type: 'product-chain-deterioration',
        title: 'Product / Chain Rework Concentration',
        affectedEntity: c.key,
        entityScope: 'product-chain',
        measurement: `${round2(rate * 100)}% (${c.ret}/${c.n})`,
        baseline: `${round2(globalRetRate * 100)}% (site avg)`,
        magnitude: `+${round2(diff * 100)} pts (z=${round2(z)})`,
        detectionDate: c.lastDate || '—',
        severity: z >= 3.2 ? 'critical' : 'warning',
        confidence: c.n >= 30 ? 'High' : 'Medium',
        suggestedInvestigation:
          'Compare seam/operation complexity, line balancing, and recent changeovers for this product on this chain. Correlation does not prove root cause.',
      });
    }

    const rjRate = c.rej / c.n;
    if (c.rej >= 3 && rjRate > globalRejRate * 2 && rjRate - globalRejRate >= 0.03) {
      alerts.push({
        id: `anom-combo-rej-${c.key}`,
        type: 'product-chain-reject',
        title: 'Elevated Rejection Rate on Product / Chain',
        affectedEntity: c.key,
        entityScope: 'product-chain',
        measurement: `${round2(rjRate * 100)}% (${c.rej}/${c.n})`,
        baseline: `${round2(globalRejRate * 100)}% (site avg)`,
        magnitude: `+${round2((rjRate - globalRejRate) * 100)} pts`,
        detectionDate: c.lastDate || '—',
        severity: 'warning',
        confidence: c.n >= 25 ? 'High' : 'Medium',
        suggestedInvestigation:
          'Inspect scrap dispositions and verify material loss valuation for this reference in Quality Economics.',
      });
    }
  }

  // 3) Recurring defect concentration
  const defectCounts = new Map();
  let totalDefectOcc = 0;
  for (const e of fpEvents) {
    if (e.outcome !== 'conforme' && Array.isArray(e.defectIds)) {
      for (const d of e.defectIds) {
        defectCounts.set(d, (defectCounts.get(d) || 0) + 1);
        totalDefectOcc += 1;
      }
    }
  }
  if (totalDefectOcc >= 15) {
    const sortedDef = [...defectCounts.entries()].sort((a, b) => b[1] - a[1]);
    const [topDef, topCnt] = sortedDef[0];
    const share = topCnt / totalDefectOcc;
    if (share >= 0.35 && sortedDef.length >= 3) {
      alerts.push({
        id: `anom-def-conc-${topDef}`,
        type: 'defect-concentration',
        title: 'High Single-Defect Concentration',
        affectedEntity: `Defect: ${topDef}`,
        entityScope: 'defect',
        measurement: `${round2(share * 100)}% (${topCnt}/${totalDefectOcc} occurrences)`,
        baseline: `Uniform share ~${round2((100 / sortedDef.length))}%`,
        magnitude: `${topCnt} occurrences`,
        detectionDate: dayList[dayList.length - 1]?.date || '—',
        severity: share >= 0.45 ? 'warning' : 'info',
        confidence: 'Medium',
        suggestedInvestigation:
          'Open a targeted Pareto & Ishikawa investigation in Digital Kaizen Board for this defect code (avoid duplicating PDCA inside Study 4).',
      });
    }
  }

  // 4) Rework demand vs available direct labor capacity
  const capByPeriod = new Map();
  for (const row of laborCapacity || []) {
    if (row?.availableDirectLaborHours > 0) {
      capByPeriod.set(row.period, (capByPeriod.get(row.period) || 0) + row.availableDirectLaborHours);
    }
  }
  if (capByPeriod.size > 0) {
    const monthRwHrs = new Map();
    for (const e of events) {
      if (e.outcome !== 'retouche') continue;
      const rw = resolveReworkMinutes({
        assumptions: costAssumptions,
        productMetadataMap: metaMap,
        productReference: e.productReference,
        defectIds: e.defectIds,
      });
      if (!rw) continue;
      monthRwHrs.set(e.businessMonth, (monthRwHrs.get(e.businessMonth) || 0) + rw.minutes / 60);
    }
    for (const [period, avail] of capByPeriod.entries()) {
      const rwH = monthRwHrs.get(period) || 0;
      const pct = (rwH / avail) * 100;
      if (pct >= 10) {
        alerts.push({
          id: `anom-cap-${period}`,
          type: 'capacity-pressure',
          title: 'High Rework Capacity Consumption',
          affectedEntity: `Period: ${period}`,
          entityScope: 'capacity',
          measurement: `${round2(pct)}% (${round2(rwH)}h / ${round2(avail)}h)`,
          baseline: '10% internal monitoring threshold',
          magnitude: `${round2(rwH)} rework hours`,
          detectionDate: period,
          severity: pct >= 18 ? 'critical' : 'warning',
          confidence: 'Medium',
          suggestedInvestigation:
            'Evaluate dedicated retouch staffing and confirm whether rework hours displaced planned line output before claiming lost production.',
        });
      }
    }
  }

  // 5) Abnormal reinspection ratio
  const fpRetTotal = fpEvents.filter((e) => e.outcome === 'retouche').length;
  if (fpRetTotal >= 10 && riEvents.length > fpRetTotal * 1.25) {
    alerts.push({
      id: 'anom-ri-ratio',
      type: 'reinspection-pattern',
      title: 'Abnormal Reinspection Volume vs. First-Pass Rework',
      affectedEntity: 'Site-wide Inspection Flow',
      entityScope: 'process',
      measurement: `${riEvents.length} reinspections vs ${fpRetTotal} first-pass retouches`,
      baseline: 'Expected ratio ≤ 1.25×',
      magnitude: `${round2(riEvents.length / fpRetTotal)}× ratio`,
      detectionDate: dayList[dayList.length - 1]?.date || '—',
      severity: 'info',
      confidence: 'Medium',
      suggestedInvestigation:
        'Check whether garments are cycling repeatedly through retouch or whether inspection mode toggling on tablets caused miscoded reinspections.',
    });
  }

  // 6) Schedule vs inspection coverage mismatch
  if (activeScheduleVersion?.entries?.length > 0) {
    const schedOrders = new Set(activeScheduleVersion.entries.map((e) => e.orderNumber).filter(Boolean));
    const inspOrders = new Set(events.map((e) => e.orderNumber).filter(Boolean));
    const uninspected = [...schedOrders].filter((o) => !inspOrders.has(o));
    const unmatchedQc = [...inspOrders].filter((o) => !schedOrders.has(o));

    if (uninspected.length > 0) {
      alerts.push({
        id: 'anom-sched-uninsp',
        type: 'schedule-coverage-mismatch',
        title: 'Scheduled Orders With Zero QC Events',
        affectedEntity: `${uninspected.length} OF(s) in ${activeScheduleVersion.revisionLabel}`,
        entityScope: 'schedule',
        measurement: `${uninspected.length} / ${schedOrders.size} scheduled OFs uninspected`,
        baseline: '100% active OF inspection coverage',
        magnitude: uninspected.slice(0, 4).join(', ') + (uninspected.length > 4 ? '…' : ''),
        detectionDate: new Date().toISOString().slice(0, 10),
        severity: 'info',
        confidence: 'High',
        suggestedInvestigation:
          'Confirm whether these orders are future-dated, delayed, or awaiting QC tablet export upload.',
      });
    }
    if (unmatchedQc.length > 0) {
      alerts.push({
        id: 'anom-qc-unmatched',
        type: 'unmatched-order-reference',
        title: 'QC Events Not Found in Active Schedule',
        affectedEntity: `${unmatchedQc.length} OF(s) in QC Export`,
        entityScope: 'schedule',
        measurement: `${unmatchedQc.length} unmatched OF(s)`,
        baseline: 'All inspected OFs linked to active schedule',
        magnitude: unmatchedQc.slice(0, 4).join(', ') + (unmatchedQc.length > 4 ? '…' : ''),
        detectionDate: new Date().toISOString().slice(0, 10),
        severity: 'warning',
        confidence: 'High',
        suggestedInvestigation:
          'Verify whether an updated schedule revision needs to be published or if manual OF typos occurred on inspection tablets.',
      });
    }
  }

  // Sort by severity then detection date descending
  const sevRank = { critical: 0, warning: 1, info: 2 };
  alerts.sort(
    (a, b) =>
      (sevRank[a.severity] ?? 3) - (sevRank[b.severity] ?? 3) ||
      String(b.detectionDate || '').localeCompare(String(a.detectionDate || '')),
  );

  return {
    status: 'active',
    alerts,
    summary: {
      total: alerts.length,
      critical: alerts.filter((a) => a.severity === 'critical').length,
      warning: alerts.filter((a) => a.severity === 'warning').length,
      info: alerts.filter((a) => a.severity === 'info').length,
    },
    note: 'Interpretable statistical thresholds only (median/MAD, z-score, binomial SE, capacity ratio). Correlation highlights patterns for investigation — it does not prove root cause.',
  };
}
