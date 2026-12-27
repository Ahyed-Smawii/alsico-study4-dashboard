import { QC_COMPATIBILITY_LIMITS } from './appMetadata.js';

/**
 * Canonical candidate fields for production schedules.
 * IMPORTANT: No real ALSICO planning file has been inspected yet.
 * All requirement levels (`provisionalRequired`) are configurable in Settings
 * and must NOT be treated as finalized company specifications.
 */
export const SCHEDULE_FIELDS = Object.freeze([
  {
    key: 'businessDate',
    label: 'Date de planification',
    type: 'date',
    provisionalStatus: 'candidate-required',
    defaultRequired: true,
    qcTarget: 'dateInspection (display)',
    maxLength: null,
    description: 'Scheduled production calendar date (normalized to ISO YYYY-MM-DD).',
    suggestedAliases: [
      'date', 'business date', 'business_date', 'jour', 'date planifiee', 'date_planifiee',
      'date fabrication', 'date prod', 'planning date', 'prod date',
    ],
  },
  {
    key: 'productionLine',
    label: 'Chaîne / ligne de production',
    type: 'string',
    provisionalStatus: 'candidate-required',
    defaultRequired: true,
    qcTarget: 'ligne',
    maxLength: QC_COMPATIBILITY_LIMITS.productionLineMaxLength,
    description: 'Workshop line / chain identifier (max 60 chars for QC compatibility).',
    suggestedAliases: [
      'line', 'production line', 'production_line', 'chaine', 'chaîne', 'ligne',
      'atelier', 'workcenter', 'chain',
    ],
  },
  {
    key: 'orderNumber',
    label: 'Numéro d’OF',
    type: 'string',
    provisionalStatus: 'candidate-required',
    defaultRequired: true,
    qcTarget: 'numeroOF',
    maxLength: QC_COMPATIBILITY_LIMITS.orderNumberMaxLength,
    description: 'Production order identifier / numéro OF (max 40 chars for QC compatibility).',
    suggestedAliases: [
      'of', 'numero of', 'numero_of', 'n° of', 'order', 'order number', 'order_number',
      'ordre', 'ordre de fabrication', 'wo', 'work order', 'cmd', 'commande',
    ],
  },
  {
    key: 'productReference',
    label: 'Référence produit',
    type: 'string',
    provisionalStatus: 'candidate-required',
    defaultRequired: true,
    qcTarget: 'referenceProduit',
    maxLength: QC_COMPATIBILITY_LIMITS.productReferenceMaxLength,
    description: 'Article or garment reference code (max 60 chars for QC compatibility; preserves leading zeros).',
    suggestedAliases: [
      'ref', 'reference', 'référence', 'product reference', 'product_reference',
      'ref produit', 'article', 'modele', 'modèle', 'sku', 'item', 'style',
    ],
  },
  {
    key: 'productDesignation',
    label: 'Désignation produit',
    type: 'string',
    provisionalStatus: 'conditional',
    defaultRequired: false,
    qcTarget: 'designation',
    maxLength: QC_COMPATIBILITY_LIMITS.productDesignationMaxLength,
    description: 'Human-readable garment label (max 120 chars for QC compatibility).',
    suggestedAliases: [
      'designation', 'désignation', 'description', 'libelle', 'libellé',
      'product name', 'product_designation', 'produit', 'nom produit', 'garment',
    ],
  },
  {
    key: 'dailyScheduledQuantity',
    label: 'Quantité planifiée / jour',
    type: 'integer',
    provisionalStatus: 'candidate-required',
    defaultRequired: true,
    qcTarget: 'TBD (kept separate from totalOrderQuantity)',
    maxLength: null,
    description: 'Planned pieces scheduled for this specific date / line entry.',
    suggestedAliases: [
      'daily qty', 'daily quantity', 'daily_qty', 'qte jour', 'qté jour', 'quantite jour',
      'quantité jour', 'qte planifiee', 'quantite planifiee', 'scheduled qty',
      'daily scheduled quantity', 'plan qty', 'qty', 'qte', 'quantite', 'quantité',
    ],
  },
  {
    key: 'totalOrderQuantity',
    label: 'Quantité totale de l’OF',
    type: 'integer',
    provisionalStatus: 'optional',
    defaultRequired: false,
    qcTarget: 'TBD (kept separate from dailyScheduledQuantity)',
    maxLength: null,
    description: 'Total pieces across the entire production order (if present in source file).',
    suggestedAliases: [
      'total qty', 'total quantity', 'total_qty', 'total order quantity',
      'qte totale', 'qté totale', 'quantite totale', 'quantité totale',
      'qte of', 'order qty', 'lot qty', 'volume total',
    ],
  },
  {
    key: 'sequenceInDay',
    label: 'Séquence dans la journée',
    type: 'integer',
    provisionalStatus: 'optional',
    defaultRequired: false,
    qcTarget: '— (future display order)',
    maxLength: null,
    description: 'Planned run order / priority within the day and line (positive integer).',
    suggestedAliases: [
      'seq', 'sequence', 'séquence', 'order seq', 'sequence_in_day',
      'ordre passage', 'rang', 'priority', 'priorite', 'priorité', 'rank',
    ],
  },
  {
    key: 'shift',
    label: 'Équipe / poste',
    type: 'string',
    provisionalStatus: 'optional',
    defaultRequired: false,
    qcTarget: '— (not currently in QC orders)',
    maxLength: 40,
    description: 'Work shift if relevant (e.g., morning, afternoon, single).',
    suggestedAliases: [
      'shift', 'equipe', 'équipe', 'poste', 'rotation', 'session', 'periode', 'période',
    ],
  },
]);

export const FIELD_BY_KEY = Object.freeze(
  Object.fromEntries(SCHEDULE_FIELDS.map((field) => [field.key, field])),
);

export const DEFAULT_SOURCE_SYSTEMS = Object.freeze([
  {
    id: 'manual-excel-planning',
    label: 'Manual Excel Planning Export (Unverified Template)',
    note: 'Use when importing an approved local Excel schedule file.',
  },
  {
    id: 'manual-csv-planning',
    label: 'Manual CSV Planning Export (Unverified Template)',
    note: 'Use when importing an approved CSV schedule export.',
  },
  {
    id: 'custom-approved-source',
    label: 'Other Approved Source',
    note: 'Custom source file; specify provenance details manually.',
  },
]);

export function createDefaultFieldConfig() {
  const required = {};
  for (const field of SCHEDULE_FIELDS) {
    required[field.key] = Boolean(field.defaultRequired);
  }
  return {
    required,
    duplicateSeverity: 'warning', // 'warning' | 'error' — provisional until ALSICO confirms
    enforceQcLengths: true,
    unknownLineSeverity: 'warning',
    horizonWarningDays: 90,
    dateFormatHint: 'auto', // 'auto' | 'DMY' | 'MDY' | 'YMD'
    updatedAt: null,
    isProvisional: true,
  };
}

export function normalizeFieldConfig(input = {}) {
  const base = createDefaultFieldConfig();
  const required = { ...base.required };
  if (input && typeof input.required === 'object' && input.required !== null) {
    for (const field of SCHEDULE_FIELDS) {
      if (typeof input.required[field.key] === 'boolean') {
        required[field.key] = input.required[field.key];
      }
    }
  }
  return {
    required,
    duplicateSeverity: input.duplicateSeverity === 'error' ? 'error' : 'warning',
    enforceQcLengths: input.enforceQcLengths !== false,
    unknownLineSeverity: input.unknownLineSeverity === 'error' ? 'error' : 'warning',
    horizonWarningDays:
      Number.isInteger(input.horizonWarningDays) && input.horizonWarningDays > 0
        ? input.horizonWarningDays
        : base.horizonWarningDays,
    dateFormatHint: ['auto', 'DMY', 'MDY', 'YMD'].includes(input.dateFormatHint)
      ? input.dateFormatHint
      : 'auto',
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : null,
    isProvisional: input.isProvisional !== false,
  };
}
