/**
 * Explicit, strictly OPT-IN fictional demonstration dataset.
 *
 * MANDATORY DATA HONESTY RULE:
 * - NEVER auto-loaded on startup.
 * - NEVER persisted to Study 4's real IndexedDB stores.
 * - Every screen displaying this dataset MUST render the watermark:
 *   "DEMONSTRATION DATA — FICTIONAL"
 */

function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function buildFictionalDemoState() {
  const rand = seededRandom(42071);

  const productMetadata = [
    {
      productReference: 'DEMO-JKT-101',
      productDesignation: 'Fictional Work Jacket (Demo)',
      productFamily: 'Outerwear (Demo)',
      avgReworkMinutes: 14,
      scrapMaterialLoss: 42.5,
      isActual: false,
      note: 'FICTIONAL DEMO PARAMETER',
    },
    {
      productReference: 'DEMO-PNT-204',
      productDesignation: 'Fictional Utility Trouser (Demo)',
      productFamily: 'Bottoms (Demo)',
      avgReworkMinutes: 10,
      scrapMaterialLoss: 28.0,
      isActual: false,
      note: 'FICTIONAL DEMO PARAMETER',
    },
    {
      productReference: 'DEMO-CVR-309',
      productDesignation: 'Fictional Coverall FR (Demo)',
      productFamily: 'Protective (Demo)',
      avgReworkMinutes: 22,
      scrapMaterialLoss: 68.0,
      isActual: false,
      note: 'FICTIONAL DEMO PARAMETER',
    },
    {
      productReference: 'DEMO-SHK-412',
      productDesignation: 'Fictional Service Tunic (Demo)',
      productFamily: 'Servicewear (Demo)',
      avgReworkMinutes: 8,
      scrapMaterialLoss: 19.5,
      isActual: false,
      note: 'FICTIONAL DEMO PARAMETER',
    },
  ];

  const lines = ['CHAIN-DEMO-A', 'CHAIN-DEMO-B', 'CHAIN-DEMO-C', 'CHAIN-DEMO-D'];
  const defectPool = [
    'DEF-SEAM-SKIP',
    'DEF-STITCH-OPEN',
    'DEF-ALIGN-POCKET',
    'DEF-ZIP-DEFECT',
    'DEF-OIL-STAIN',
    'DEF-MEAS-TOL',
  ];

  const orders = [
    { orderNumber: 'OF-DEMO-901', product: productMetadata[0], line: 'CHAIN-DEMO-A' },
    { orderNumber: 'OF-DEMO-902', product: productMetadata[1], line: 'CHAIN-DEMO-B' },
    { orderNumber: 'OF-DEMO-903', product: productMetadata[2], line: 'CHAIN-DEMO-C' },
    { orderNumber: 'OF-DEMO-904', product: productMetadata[3], line: 'CHAIN-DEMO-D' },
    { orderNumber: 'OF-DEMO-905', product: productMetadata[0], line: 'CHAIN-DEMO-C' },
  ];

  const months = ['2026-09', '2026-10', '2026-11', '2026-12'];
  const qcEvents = [];
  let seq = 1;

  for (let mIdx = 0; mIdx < months.length; mIdx += 1) {
    const month = months[mIdx];
    // 10 synthetic production days per month
    for (let dIdx = 1; dIdx <= 10; dIdx += 1) {
      const dayStr = String(dIdx * 2 + 1).padStart(2, '0');
      const businessDate = `${month}-${dayStr}`;

      // Inject an intentional anomaly spike on 2026-12-19 and on CHAIN-DEMO-C + DEMO-CVR-309
      const isSpikeDay = businessDate === '2026-12-19';

      for (const ord of orders) {
        const count = 8 + Math.floor(rand() * 6);
        for (let i = 0; i < count; i += 1) {
          let retProb = 0.085;
          let rejProb = 0.015;
          if (ord.product.productReference === 'DEMO-CVR-309') {
            retProb = 0.145;
            rejProb = 0.025;
          }
          if (ord.line === 'CHAIN-DEMO-C' && mIdx >= 2) {
            retProb += 0.08;
            rejProb += 0.015;
          }
          if (isSpikeDay) {
            retProb += 0.18;
            rejProb += 0.04;
          }

          const roll = rand();
          let outcome = 'conforme';
          let defectIds = [];
          if (roll < rejProb) {
            outcome = 'rejete';
            defectIds = [rand() < 0.55 ? 'DEF-ZIP-DEFECT' : defectPool[Math.floor(rand() * defectPool.length)]];
          } else if (roll < rejProb + retProb) {
            outcome = 'retouche';
            // Concentrate DEF-SEAM-SKIP slightly for anomaly alert demo
            const def1 = rand() < 0.42 ? 'DEF-SEAM-SKIP' : defectPool[Math.floor(rand() * defectPool.length)];
            defectIds = [def1];
            if (rand() < 0.2) {
              const def2 = defectPool[Math.floor(rand() * defectPool.length)];
              if (def2 !== def1) defectIds.push(def2);
            }
          }

          const hour = String(8 + Math.floor(rand() * 8)).padStart(2, '0');
          const min = String(Math.floor(rand() * 60)).padStart(2, '0');
          const recordedAt = `${businessDate}T${hour}:${min}:00.000Z`;

          qcEvents.push({
            eventId: `demo-evt-${seq++}`,
            sessionId: `demo-sess-${month}-${ord.orderNumber}`,
            orderNumber: ord.orderNumber,
            productReference: ord.product.productReference,
            productDesignation: ord.product.productDesignation,
            productionLine: ord.line,
            sequence: seq,
            mode: 'firstPass',
            isReinspection: false,
            outcome,
            defectIds,
            locationIds: outcome === 'conforme' ? [] : ['LOC-SLEEVE'],
            correctionStatus: 'active',
            recordedAt,
            businessDate,
            businessMonth: month,
            eventLocalTime: `${hour}:${min}`,
            photoAttached: false,
            dataOrigin: 'fictional-demo',
          });

          // Simulate reinspection for ~88% of rework events
          if (outcome === 'retouche' && rand() < 0.88) {
            const riRoll = rand();
            const riOutcome = riRoll < 0.86 ? 'conforme' : riRoll < 0.96 ? 'retouche' : 'rejete';
            const riDate = `${businessDate}T16:${min}:00.000Z`;
            qcEvents.push({
              eventId: `demo-evt-${seq++}`,
              sessionId: `demo-sess-${month}-${ord.orderNumber}`,
              orderNumber: ord.orderNumber,
              productReference: ord.product.productReference,
              productDesignation: ord.product.productDesignation,
              productionLine: ord.line,
              sequence: seq,
              mode: 'reinspection',
              isReinspection: true,
              outcome: riOutcome,
              defectIds: riOutcome === 'conforme' ? [] : defectIds.slice(0, 1),
              locationIds: riOutcome === 'conforme' ? [] : ['LOC-SLEEVE'],
              correctionStatus: 'active',
              recordedAt: riDate,
              businessDate,
              businessMonth: month,
              eventLocalTime: `16:${min}`,
              photoAttached: false,
              dataOrigin: 'fictional-demo',
            });
          }
        }
      }
    }
  }

  const costAssumptions = [
    {
      id: 'demo-cost-labor',
      parameterKey: 'loadedLaborRatePerHour',
      label: 'Loaded Direct Labor Cost / Hour (DEMO)',
      value: 14.5,
      unit: 'TND/h',
      effectiveDate: '2026-09-01',
      source: 'FICTIONAL DEMO VALUE — NOT ALSICO DATA',
      responsible: 'Demo Generator',
      isActual: false,
      scopeValue: '',
    },
    {
      id: 'demo-cost-rwmin',
      parameterKey: 'defaultReworkMinutes',
      label: 'Default Average Retouch Duration (DEMO)',
      value: 12,
      unit: 'min/piece',
      effectiveDate: '2026-09-01',
      source: 'FICTIONAL DEMO VALUE — NOT ALSICO DATA',
      responsible: 'Demo Generator',
      isActual: false,
      scopeValue: '',
    },
    {
      id: 'demo-cost-scrap',
      parameterKey: 'scrapMaterialLossPerPiece',
      label: 'Fallback Material Loss / Scrapped Piece (DEMO)',
      value: 35.0,
      unit: 'TND/piece',
      effectiveDate: '2026-09-01',
      source: 'FICTIONAL DEMO VALUE — NOT ALSICO DATA',
      responsible: 'Demo Generator',
      isActual: false,
      scopeValue: '',
    },
    {
      id: 'demo-cost-insp',
      parameterKey: 'extraInspectionCostPerEvent',
      label: 'Additional Reinspection Cost / Event (DEMO)',
      value: 1.8,
      unit: 'TND/event',
      effectiveDate: '2026-09-01',
      source: 'FICTIONAL DEMO VALUE — NOT ALSICO DATA',
      responsible: 'Demo Generator',
      isActual: false,
      scopeValue: '',
    },
    {
      id: 'demo-cost-handle',
      parameterKey: 'internalHandlingCostPerRetouch',
      label: 'Internal Handling / Retouch (DEMO)',
      value: 0.75,
      unit: 'TND/piece',
      effectiveDate: '2026-09-01',
      source: 'FICTIONAL DEMO VALUE — NOT ALSICO DATA',
      responsible: 'Demo Generator',
      isActual: false,
      scopeValue: '',
    },
    {
      id: 'demo-cost-smv',
      parameterKey: 'standardMinuteValue',
      label: 'Reference SMV (DEMO)',
      value: 26,
      unit: 'min/piece',
      effectiveDate: '2026-09-01',
      source: 'FICTIONAL DEMO VALUE — NOT ALSICO DATA',
      responsible: 'Demo Generator',
      isActual: false,
      scopeValue: '',
    },
  ];

  const laborCapacity = months.map((period) => ({
    id: `demo-cap-${period}`,
    period,
    productionLine: 'ALL',
    availableDirectLaborHours: period === '2026-12' ? 680 : 720,
    source: 'FICTIONAL DEMO CAPACITY',
    isActual: false,
  }));

  const externalCosts = [
    {
      id: 'demo-ext-1',
      period: '2026-10',
      category: 'claims',
      label: 'Fictional customer seam complaint credit (DEMO)',
      amount: 420,
      currency: 'TND',
      source: 'FICTIONAL DEMO',
      isActual: false,
    },
    {
      id: 'demo-ext-2',
      period: '2026-12',
      category: 'returns',
      label: 'Fictional batch return shipping (DEMO)',
      amount: 680,
      currency: 'TND',
      source: 'FICTIONAL DEMO',
      isActual: false,
    },
    {
      id: 'demo-prev-1',
      period: '2026-11',
      category: 'prevention',
      label: 'Fictional operator training workshop (DEMO — excluded from COPQ)',
      amount: 950,
      currency: 'TND',
      source: 'FICTIONAL DEMO',
      isActual: false,
    },
    {
      id: 'demo-appr-1',
      period: '2026-12',
      category: 'appraisal',
      label: 'Fictional routine end-of-line QC budget (DEMO — excluded from COPQ)',
      amount: 1400,
      currency: 'TND',
      source: 'FICTIONAL DEMO',
      isActual: false,
    },
  ];

  const activeVersion = {
    versionId: 'demo-sched-v1',
    revisionLabel: 'DEMO-PLAN-JAN-2027',
    sequenceNumber: 1,
    status: 'published',
    createdAt: '2026-12-27T09:00:00.000Z',
    coveredDateRange: { from: '2027-01-04', to: '2027-01-08' },
    recordCounts: { entries: 5, distinctOrders: 5, distinctLines: 4 },
    sourceProvenance: { fileName: 'FICTIONAL_DEMO_SCHEDULE.csv' },
    entries: [
      {
        scheduleEntryId: 'demo-se-1',
        businessDate: '2027-01-04',
        productionLine: 'CHAIN-DEMO-A',
        orderNumber: 'OF-DEMO-901',
        productReference: 'DEMO-JKT-101',
        productDesignation: 'Fictional Work Jacket (Demo)',
        dailyScheduledQuantity: 240,
        totalOrderQuantity: 960,
      },
      {
        scheduleEntryId: 'demo-se-2',
        businessDate: '2027-01-05',
        productionLine: 'CHAIN-DEMO-B',
        orderNumber: 'OF-DEMO-902',
        productReference: 'DEMO-PNT-204',
        productDesignation: 'Fictional Utility Trouser (Demo)',
        dailyScheduledQuantity: 320,
        totalOrderQuantity: 1200,
      },
      {
        scheduleEntryId: 'demo-se-3',
        businessDate: '2027-01-06',
        productionLine: 'CHAIN-DEMO-C',
        orderNumber: 'OF-DEMO-903',
        productReference: 'DEMO-CVR-309',
        productDesignation: 'Fictional Coverall FR (Demo)',
        dailyScheduledQuantity: 180,
        totalOrderQuantity: 720,
      },
      {
        scheduleEntryId: 'demo-se-4',
        businessDate: '2027-01-07',
        productionLine: 'CHAIN-DEMO-D',
        orderNumber: 'OF-DEMO-904',
        productReference: 'DEMO-SHK-412',
        productDesignation: 'Fictional Service Tunic (Demo)',
        dailyScheduledQuantity: 280,
        totalOrderQuantity: 840,
      },
      {
        scheduleEntryId: 'demo-se-5',
        businessDate: '2027-01-08',
        productionLine: 'CHAIN-DEMO-C',
        orderNumber: 'OF-DEMO-999-NEW',
        productReference: 'DEMO-JKT-101',
        productDesignation: 'Fictional Work Jacket (Demo)',
        dailyScheduledQuantity: 150,
        totalOrderQuantity: 450,
      },
    ],
  };

  return {
    isDemo: true,
    versions: [activeVersion],
    activeVersion,
    activeVersionId: activeVersion.versionId,
    qcImports: [
      {
        importId: 'demo-imp-1',
        fileName: 'FICTIONAL_DEMO_QC_EXPORT.json',
        importedAt: '2026-12-27T09:05:00.000Z',
        summary: { validActiveEvents: qcEvents.length, annulledRecords: 0 },
      },
    ],
    qcEvents,
    qcAnnulments: [],
    costAssumptions,
    laborCapacity,
    productMetadata,
    externalCosts,
    auditLog: [],
    mappingProfiles: [],
    lines,
  };
}
