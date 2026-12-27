import { SCHEDULE_FIELDS } from '../../config/scheduleFields.js';

export function buildCandidateRecords(
  dataRows = [],
  mapping = {},
  options = {},
) {
  const preserveExtraColumns = Array.isArray(options.preserveExtraColumns)
    ? options.preserveExtraColumns
    : [];

  return dataRows.map((row) => {
    const raw = {};
    for (const field of SCHEDULE_FIELDS) {
      const colName = mapping[field.key];
      raw[field.key] = colName ? (row.values[colName] ?? null) : null;
    }

    let sourceExtras = null;
    if (preserveExtraColumns.length > 0) {
      sourceExtras = {};
      for (const colName of preserveExtraColumns) {
        if (Object.prototype.hasOwnProperty.call(row.values, colName)) {
          sourceExtras[colName] = row.values[colName] ?? null;
        }
      }
    }

    return {
      sourceRowNumber: row.sourceRowNumber,
      raw,
      sourceExtras,
    };
  });
}

export function collectSampleValues(dataRows = [], columnName, maxSamples = 3) {
  if (!columnName) return [];
  const seen = new Set();
  const samples = [];
  for (const row of dataRows) {
    const val = row.values?.[columnName];
    if (val === null || val === undefined) continue;
    const str = String(val).trim();
    if (!str || seen.has(str)) continue;
    seen.add(str);
    samples.push(str);
    if (samples.length >= maxSamples) break;
  }
  return samples;
}
