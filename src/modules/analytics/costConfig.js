/**
 * Canonical financial & operational parameter definitions for the COPQ engine.
 * CRITICAL: No numeric values are silently invented here.
 * All defaults are null until an authorized user enters them in the Assumptions Register
 * (or explicitly loads the watermarked fictional demo preview).
 */
export const COST_PARAMETER_DEFS = Object.freeze([
  {
    key: 'loadedLaborRatePerHour',
    label: 'Loaded Direct Labor Cost / Hour',
    unit: 'TND/h',
    category: 'internal-failure',
    description: 'Fully loaded hourly operator rate used to price rework labor and extra inspection time.',
  },
  {
    key: 'defaultReworkMinutes',
    label: 'Default Average Retouch Duration',
    unit: 'min/piece',
    category: 'internal-failure',
    description: 'Fallback average minutes spent reworking one piece when no product- or defect-specific override exists.',
  },
  {
    key: 'scrapMaterialLossPerPiece',
    label: 'Validated Material Loss / Scrapped Piece',
    unit: 'TND/piece',
    category: 'internal-failure',
    description: 'Direct fabric, trims, and consumables lost per finally rejected piece.',
  },
  {
    key: 'extraInspectionCostPerEvent',
    label: 'Additional Inspection Cost / Reinspection',
    unit: 'TND/event',
    category: 'internal-failure',
    description: 'Incremental QC labor cost triggered by each reinspection event caused by prior non-conformity.',
  },
  {
    key: 'internalHandlingCostPerRetouch',
    label: 'Internal Handling & Transport / Retouch',
    unit: 'TND/piece',
    category: 'internal-failure',
    description: 'Optional documented internal logistics cost to move garments to/from retouch station.',
  },
  {
    key: 'standardMinuteValue',
    label: 'Reference Standard Minute Value (SMV)',
    unit: 'min/piece',
    category: 'capacity',
    description: 'Optional fallback SMV for translating rework hours into equivalent standard garments (not verified from EQ*.xlsx).',
  },
]);

export const COST_PARAM_BY_KEY = Object.freeze(
  Object.fromEntries(COST_PARAMETER_DEFS.map((d) => [d.key, d])),
);

export const EXTERNAL_COST_CATEGORIES = Object.freeze([
  { value: 'returns', label: 'Customer Returns (External Failure)', group: 'external-failure' },
  { value: 'claims', label: 'Customer Complaints / Chargebacks', group: 'external-failure' },
  { value: 'warranty', label: 'Warranty & Credit Notes', group: 'external-failure' },
  { value: 'prevention', label: 'Prevention Costs (Excluded from COPQ)', group: 'prevention' },
  { value: 'appraisal', label: 'Appraisal / Routine QC (Excluded from COPQ)', group: 'appraisal' },
]);

/**
 * Resolves the most recent effective assumption matching `parameterKey`
 * (and optionally `scopeType`/`scopeValue`, e.g. product or defect override).
 */
export function resolveActiveParameter(assumptions = [], parameterKey, { scopeValue = null, asOfDate = null } = {}) {
  const candidates = assumptions.filter((a) => {
    if (!a || a.parameterKey !== parameterKey) return false;
    if (typeof a.value !== 'number' || !Number.isFinite(a.value) || a.value < 0) return false;
    if (asOfDate && a.effectiveDate && a.effectiveDate > asOfDate) return false;
    return true;
  });

  const scoped = scopeValue
    ? candidates.filter((a) => a.scopeValue && a.scopeValue.trim() === scopeValue.trim())
    : [];
  const pool = scoped.length > 0 ? scoped : candidates.filter((a) => !a.scopeValue);

  if (pool.length === 0) return null;
  pool.sort((a, b) => String(b.effectiveDate || '').localeCompare(String(a.effectiveDate || '')) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return pool[0];
}

export function resolveReworkMinutes({ assumptions = [], productMetadataMap = new Map(), productReference = null, defectIds = [] }) {
  // 1. Defect-specific assumption override (use highest/average if multiple defects)
  if (Array.isArray(defectIds) && defectIds.length > 0) {
    const matched = defectIds
      .map((d) => resolveActiveParameter(assumptions, 'defaultReworkMinutes', { scopeValue: d }))
      .filter(Boolean);
    if (matched.length > 0) {
      const avg = matched.reduce((s, m) => s + m.value, 0) / matched.length;
      return { minutes: avg, source: `defect-override (${matched.length})`, isActual: matched.every((m) => m.isActual) };
    }
  }

  // 2. Product-specific metadata override
  if (productReference && productMetadataMap.has(productReference)) {
    const meta = productMetadataMap.get(productReference);
    if (typeof meta.avgReworkMinutes === 'number' && Number.isFinite(meta.avgReworkMinutes) && meta.avgReworkMinutes >= 0) {
      return { minutes: meta.avgReworkMinutes, source: 'product-override', isActual: Boolean(meta.isActual) };
    }
  }

  // 3. Product-scoped cost assumption
  if (productReference) {
    const prodAssump = resolveActiveParameter(assumptions, 'defaultReworkMinutes', { scopeValue: productReference });
    if (prodAssump) {
      return { minutes: prodAssump.value, source: 'product-assumption', isActual: Boolean(prodAssump.isActual) };
    }
  }

  // 4. Global fallback assumption
  const global = resolveActiveParameter(assumptions, 'defaultReworkMinutes');
  if (global) {
    return { minutes: global.value, source: global.source || 'global-assumption', isActual: Boolean(global.isActual) };
  }

  return null;
}

export function resolveMaterialLoss({ assumptions = [], productMetadataMap = new Map(), productReference = null }) {
  if (productReference && productMetadataMap.has(productReference)) {
    const meta = productMetadataMap.get(productReference);
    if (typeof meta.scrapMaterialLoss === 'number' && Number.isFinite(meta.scrapMaterialLoss) && meta.scrapMaterialLoss >= 0) {
      return { value: meta.scrapMaterialLoss, source: 'product-override', isActual: Boolean(meta.isActual) };
    }
  }
  if (productReference) {
    const scoped = resolveActiveParameter(assumptions, 'scrapMaterialLossPerPiece', { scopeValue: productReference });
    if (scoped) return { value: scoped.value, source: scoped.source || 'product-assumption', isActual: Boolean(scoped.isActual) };
  }
  const global = resolveActiveParameter(assumptions, 'scrapMaterialLossPerPiece');
  if (global) return { value: global.value, source: global.source || 'global-assumption', isActual: Boolean(global.isActual) };
  return null;
}

export function summarizeCostConfigReadiness(assumptions = []) {
  const active = {};
  for (const def of COST_PARAMETER_DEFS) {
    active[def.key] = resolveActiveParameter(assumptions, def.key);
  }
  const hasAnyEstimated = Object.values(active).some((p) => p && !p.isActual);
  const currency = active.loadedLaborRatePerHour?.unit?.split('/')[0]
    || active.scrapMaterialLossPerPiece?.unit?.split('/')[0]
    || 'TND';

  return {
    active,
    currency,
    hasLaborRate: active.loadedLaborRatePerHour !== null,
    hasReworkMinutes: active.defaultReworkMinutes !== null,
    hasMaterialLoss: active.scrapMaterialLossPerPiece !== null,
    hasExtraInspection: active.extraInspectionCostPerEvent !== null,
    hasHandlingCost: active.internalHandlingCostPerRetouch !== null,
    hasSmv: active.standardMinuteValue !== null,
    canCalculateReworkHours: active.defaultReworkMinutes !== null,
    canCalculateReworkCost: active.loadedLaborRatePerHour !== null && active.defaultReworkMinutes !== null,
    canCalculateScrapCost: active.scrapMaterialLossPerPiece !== null,
    hasAnyEstimated,
  };
}
