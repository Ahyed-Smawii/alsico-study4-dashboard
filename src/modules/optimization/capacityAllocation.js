/**
 * Capacity Allocation Optimization Engine (Independent, Pure, Testable).
 *
 * Proposes feasible allocations of retouching workload across available teams/chains
 * while respecting:
 * - Available direct/retouch labor capacity per chain (hard cap via maxUtilizationPct)
 * - Estimated workload hours (skips or flags orders missing hours honestly)
 * - Order priority score & delivery deadlines
 * - Optional chain eligibility rules (`eligibleLines`)
 *
 * Never mutates active production schedules automatically.
 */

function round2(n) {
  return Math.round(n * 100) / 100;
}

export const ALLOCATION_SCENARIOS = Object.freeze([
  {
    id: 'baseline-locale',
    name: 'Référence actuelle (chaîne d’origine)',
    description: 'Maintient chaque ordre sur sa chaîne initiale sans rééquilibrage inter-chaînes.',
    allowCrossLine: false,
    strategy: 'home-only',
    maxUtilizationPct: 100,
  },
  {
    id: 'priorite-stricte',
    name: 'Scénario A — Priorité stricte + débordement',
    description: 'Traite d’abord les OF au score de priorité le plus élevé; bascule vers une chaîne éligible si la chaîne d’origine est saturée.',
    allowCrossLine: true,
    strategy: 'priority-home-then-overflow',
    maxUtilizationPct: 95,
  },
  {
    id: 'equilibrage-charge',
    name: 'Scénario B — Équilibrage de charge (tampon 90%)',
    description: 'Répartit les ordres prioritaires vers la chaîne éligible la moins chargée en conservant 10% de marge opérationnelle.',
    allowCrossLine: true,
    strategy: 'least-loaded-balanced',
    maxUtilizationPct: 90,
  },
]);

/**
 * Runs a single allocation scenario over prioritized orders and team/chain capacities.
 */
export function runCapacityAllocationScenario({
  orders = [],
  teams = [],
  scenario = ALLOCATION_SCENARIOS[1],
}) {
  const capPct = Math.max(10, Math.min(100, Number(scenario.maxUtilizationPct) || 100));

  const teamStates = (teams || [])
    .filter((t) => t && t.id && Number.isFinite(t.availableHours) && t.availableHours >= 0)
    .map((t) => {
      const effectiveCap = round2((t.availableHours * capPct) / 100);
      return {
        id: t.id,
        label: t.label || t.id,
        availableHours: round2(t.availableHours),
        effectiveCapHours: effectiveCap,
        allocatedHours: 0,
        remainingHours: effectiveCap,
        utilizationPct: 0,
        overloadHours: 0,
        assignedOrders: [],
        skills: Array.isArray(t.skills) ? t.skills : null,
      };
    });

  const teamMap = new Map(teamStates.map((t) => [t.id, t]));

  // Sort strictly by priority score desc, then earliest due date, then hours desc
  const sortedOrders = [...orders].sort(
    (a, b) =>
      (b.priorityScore || 0) - (a.priorityScore || 0) ||
      (a.daysToDue ?? 9999) - (b.daysToDue ?? 9999) ||
      (b.estimatedRetouchHours || 0) - (a.estimatedRetouchHours || 0),
  );

  const allocations = [];
  const unallocatedOrders = [];
  const atRiskOrders = [];
  let totalRequestedHours = 0;
  let totalAllocatedHours = 0;

  for (const order of sortedOrders) {
    const workload = order.estimatedRetouchHours;
    if (typeof workload !== 'number' || !Number.isFinite(workload) || workload <= 0) {
      unallocatedOrders.push({
        orderNumber: order.orderNumber,
        homeLine: order.productionLine,
        workloadHours: null,
        priorityScore: order.priorityScore ?? null,
        reason: 'Charge de retouche estimée manquante (configurez la durée moyenne de retouche).',
      });
      continue;
    }

    totalRequestedHours += workload;

    // Determine eligible teams
    let eligible = teamStates.filter((t) => {
      if (Array.isArray(order.eligibleLines) && order.eligibleLines.length > 0) {
        return order.eligibleLines.includes(t.id);
      }
      return true;
    });

    if (!scenario.allowCrossLine) {
      eligible = eligible.filter((t) => t.id === order.productionLine);
    }

    const canFit = eligible.filter((t) => t.remainingHours + 1e-6 >= workload);

    let chosenTeam = null;
    let reallocated = false;

    if (scenario.strategy === 'home-only') {
      const home = teamMap.get(order.productionLine);
      if (home && eligible.includes(home)) {
        // In baseline current-line-only, show real overload if it exceeds capacity
        chosenTeam = home;
      }
    } else if (scenario.strategy === 'priority-home-then-overflow') {
      const home = canFit.find((t) => t.id === order.productionLine);
      if (home) {
        chosenTeam = home;
      } else if (canFit.length > 0) {
        // Choose eligible team with most remaining capacity
        chosenTeam = [...canFit].sort((a, b) => b.remainingHours - a.remainingHours)[0];
        reallocated = chosenTeam.id !== order.productionLine;
      }
    } else if (scenario.strategy === 'least-loaded-balanced') {
      if (canFit.length > 0) {
        // Choose lowest utilization after adding this order; mild tie-break for home chain
        chosenTeam = [...canFit].sort((a, b) => {
          const utilA = a.effectiveCapHours > 0 ? (a.allocatedHours + workload) / a.effectiveCapHours : 1;
          const utilB = b.effectiveCapHours > 0 ? (b.allocatedHours + workload) / b.effectiveCapHours : 1;
          const penA = a.id === order.productionLine ? -0.02 : 0;
          const penB = b.id === order.productionLine ? -0.02 : 0;
          return utilA + penA - (utilB + penB);
        })[0];
        reallocated = chosenTeam.id !== order.productionLine;
      }
    }

    if (!chosenTeam) {
      const reason =
        eligible.length === 0
          ? `Aucune équipe/chaîne éligible configurée pour ${order.productionLine}.`
          : `Capacité résiduelle insuffisante (${workload.toFixed(1)} h requises; plafond ${capPct}%).`;
      unallocatedOrders.push({
        orderNumber: order.orderNumber,
        homeLine: order.productionLine,
        workloadHours: round2(workload),
        priorityScore: order.priorityScore ?? null,
        daysToDue: order.daysToDue ?? null,
        reason,
      });
      if ((order.priorityScore || 0) >= 45 || (typeof order.daysToDue === 'number' && order.daysToDue <= 5)) {
        atRiskOrders.push({
          orderNumber: order.orderNumber,
          reason: 'Non alloué malgré priorité élevée ou échéance proche',
          workloadHours: round2(workload),
          daysToDue: order.daysToDue ?? null,
        });
      }
      continue;
    }

    chosenTeam.allocatedHours = round2(chosenTeam.allocatedHours + workload);
    chosenTeam.remainingHours = round2(Math.max(0, chosenTeam.effectiveCapHours - chosenTeam.allocatedHours));
    chosenTeam.overloadHours = round2(Math.max(0, chosenTeam.allocatedHours - chosenTeam.availableHours));
    chosenTeam.utilizationPct =
      chosenTeam.availableHours > 0
        ? round2((chosenTeam.allocatedHours / chosenTeam.availableHours) * 100)
        : 0;
    chosenTeam.assignedOrders.push(order.orderNumber);

    totalAllocatedHours += workload;

    const overloaded = chosenTeam.allocatedHours > chosenTeam.availableHours + 1e-6;
    if (overloaded) {
      atRiskOrders.push({
        orderNumber: order.orderNumber,
        reason: `Surcharge sur ${chosenTeam.label} (+${chosenTeam.overloadHours} h au-delà de la capacité)`,
        workloadHours: round2(workload),
        daysToDue: order.daysToDue ?? null,
      });
    }

    allocations.push({
      orderNumber: order.orderNumber,
      productReference: order.productReference,
      homeLine: order.productionLine,
      assignedLine: chosenTeam.id,
      assignedLineLabel: chosenTeam.label,
      reallocated,
      workloadHours: round2(workload),
      priorityScore: order.priorityScore ?? null,
      daysToDue: order.daysToDue ?? null,
      overloaded,
      justification: reallocated
        ? `Réalloué de ${order.productionLine} vers ${chosenTeam.label} (capacité disponible).`
        : overloaded
          ? `Maintenu sur ${chosenTeam.label} mais provoque une surcharge.`
          : `Affecté sur sa chaîne d’origine (${chosenTeam.label}).`,
    });
  }

  const totalAvailableHours = round2(teamStates.reduce((s, t) => s + t.availableHours, 0));
  const totalOverloadHours = round2(teamStates.reduce((s, t) => s + t.overloadHours, 0));
  const unallocatedHours = round2(
    unallocatedOrders.reduce((s, o) => s + (typeof o.workloadHours === 'number' ? o.workloadHours : 0), 0),
  );
  const overloadedTeams = teamStates.filter((t) => t.overloadHours > 0).length;
  const maxTeamUtilizationPct =
    teamStates.length > 0 ? Math.max(...teamStates.map((t) => t.utilizationPct)) : 0;

  return {
    scenario,
    feasible: totalOverloadHours === 0 && unallocatedOrders.length === 0,
    teams: teamStates,
    allocations,
    unallocatedOrders,
    atRiskOrders,
    summary: {
      totalOrders: sortedOrders.length,
      allocatedOrders: allocations.length,
      unallocatedOrdersCount: unallocatedOrders.length,
      reallocatedOrdersCount: allocations.filter((a) => a.reallocated).length,
      atRiskOrdersCount: atRiskOrders.length,
      totalAvailableHours,
      totalRequestedHours: round2(totalRequestedHours),
      totalAllocatedHours: round2(totalAllocatedHours),
      totalRemainingHours: round2(Math.max(0, totalAvailableHours - totalAllocatedHours)),
      unallocatedHours,
      totalOverloadHours,
      overloadedTeams,
      maxTeamUtilizationPct: round2(maxTeamUtilizationPct),
      overallUtilizationPct:
        totalAvailableHours > 0 ? round2((totalAllocatedHours / totalAvailableHours) * 100) : 0,
    },
  };
}

/**
 * Compares multiple scenarios side-by-side against the baseline (`baseline-locale`).
 */
export function compareAllocationScenarios({
  orders = [],
  teams = [],
  scenarios = ALLOCATION_SCENARIOS,
}) {
  const results = scenarios.map((sc) =>
    runCapacityAllocationScenario({ orders, teams, scenario: sc }),
  );
  const baseline = results.find((r) => r.scenario.id === 'baseline-locale') || results[0] || null;

  const comparisons = results.map((r) => ({
    scenarioId: r.scenario.id,
    scenarioName: r.scenario.name,
    feasible: r.feasible,
    allocatedOrders: r.summary.allocatedOrders,
    unallocatedHours: r.summary.unallocatedHours,
    totalOverloadHours: r.summary.totalOverloadHours,
    overloadedTeams: r.summary.overloadedTeams,
    atRiskOrdersCount: r.summary.atRiskOrdersCount,
    maxTeamUtilizationPct: r.summary.maxTeamUtilizationPct,
    reallocatedOrdersCount: r.summary.reallocatedOrdersCount,
    deltaVsBaseline: baseline
      ? {
          overloadHoursDelta: round2(r.summary.totalOverloadHours - baseline.summary.totalOverloadHours),
          unallocatedHoursDelta: round2(r.summary.unallocatedHours - baseline.summary.unallocatedHours),
          atRiskDelta: r.summary.atRiskOrdersCount - baseline.summary.atRiskOrdersCount,
          peakUtilDelta: round2(r.summary.maxTeamUtilizationPct - baseline.summary.maxTeamUtilizationPct),
        }
      : null,
  }));

  return { baseline, results, comparisons };
}

/**
 * Derives realistic team capacity objects from Study 4 `laborCapacity` records
 * and observed order home lines. Never invents unconfigured team hours!
 */
export function deriveTeamsFromCapacity({ laborCapacity = [], orders = [] }) {
  const specific = new Map();
  let globalHours = 0;

  for (const row of laborCapacity || []) {
    if (!row || typeof row.availableDirectLaborHours !== 'number' || row.availableDirectLaborHours <= 0) continue;
    const line = String(row.productionLine || 'ALL').trim();
    if (line === 'ALL') {
      globalHours += row.availableDirectLaborHours;
    } else {
      specific.set(line, (specific.get(line) || 0) + row.availableDirectLaborHours);
    }
  }

  if (specific.size > 0) {
    return [...specific.entries()].map(([id, hrs]) => ({
      id,
      label: id,
      availableHours: round2(hrs),
      source: 'configured-line-capacity',
    }));
  }

  // If only a site-wide total exists, allocate evenly across observed lines and mark clearly as derived-equal-split
  const lines = [...new Set(orders.map((o) => o.productionLine).filter(Boolean))].sort();
  if (globalHours > 0 && lines.length > 0) {
    const share = round2(globalHours / lines.length);
    return lines.map((line) => ({
      id: line,
      label: line,
      availableHours: share,
      source: 'derived-equal-split-from-site-total',
    }));
  }

  return [];
}
