import { SCHEDULE_FIELDS } from '../../config/scheduleFields.js';

function createProfileId() {
  if (globalThis.crypto?.randomUUID) {
    return `map-${globalThis.crypto.randomUUID().slice(0, 8)}`;
  }
  return `map-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function createMappingProfile({
  id = null,
  name,
  sourceSystem = 'manual-excel-planning',
  description = '',
  mapping = {},
  preserveExtraColumns = [],
  headerRow = 1,
  dateFormatHint = 'auto',
  sheetNameHint = '',
  isProvisional = true,
}) {
  const trimmedName = String(name ?? '').trim();
  if (!trimmedName) {
    throw new Error('Mapping profile name is required.');
  }

  const normalizedMapping = {};
  for (const field of SCHEDULE_FIELDS) {
    const val = mapping[field.key];
    normalizedMapping[field.key] = typeof val === 'string' ? val.trim() : '';
  }

  const now = new Date().toISOString();
  return {
    id: id || createProfileId(),
    name: trimmedName,
    sourceSystem,
    description: String(description ?? '').trim(),
    mapping: normalizedMapping,
    preserveExtraColumns: Array.isArray(preserveExtraColumns)
      ? [...new Set(preserveExtraColumns.filter(Boolean))]
      : [],
    headerRow: Number.isInteger(headerRow) && headerRow > 0 ? headerRow : 1,
    dateFormatHint: ['auto', 'DMY', 'MDY', 'YMD'].includes(dateFormatHint)
      ? dateFormatHint
      : 'auto',
    sheetNameHint: String(sheetNameHint ?? '').trim(),
    isProvisional: Boolean(isProvisional),
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Applies a saved mapping profile onto a new file's column list.
 * Keeps only mapped columns that actually exist in the file and reports missing ones.
 */
export function applyMappingProfile(profile, columns = []) {
  const available = new Set(columns.map((c) => (typeof c === 'string' ? c : c.name)));
  const mapping = {};
  const confidence = {};
  const missingColumns = [];

  for (const field of SCHEDULE_FIELDS) {
    const targetCol = profile?.mapping?.[field.key] || '';
    if (targetCol && available.has(targetCol)) {
      mapping[field.key] = targetCol;
      confidence[field.key] = 'profile';
    } else {
      mapping[field.key] = '';
      confidence[field.key] = 'unmapped';
      if (targetCol) {
        missingColumns.push({ fieldKey: field.key, expectedColumn: targetCol });
      }
    }
  }

  const preserveExtraColumns = (profile?.preserveExtraColumns || []).filter((col) =>
    available.has(col),
  );

  return { mapping, confidence, missingColumns, preserveExtraColumns };
}
