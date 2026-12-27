import { SCHEDULE_FIELDS } from '../../config/scheduleFields.js';

function normalizeHeaderToken(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Suggests provisional column mappings by comparing source header strings
 * against aliases in `scheduleFields.js`. Every suggestion is explicitly marked
 * `matchType: 'exact' | 'suggested'` so users always review before import.
 */
export function suggestColumnMapping(columns = []) {
  const mapping = {};
  const confidence = {};
  const usedSourceColumns = new Set();

  const normalizedCols = columns.map((col) => ({
    name: typeof col === 'string' ? col : col.name,
    token: normalizeHeaderToken(typeof col === 'string' ? col : col.name),
  }));

  // Pass 1: exact normalized match against field key, label, or alias
  for (const field of SCHEDULE_FIELDS) {
    const aliasTokens = new Set([
      normalizeHeaderToken(field.key),
      normalizeHeaderToken(field.label),
      ...field.suggestedAliases.map(normalizeHeaderToken),
    ]);

    const exact = normalizedCols.find(
      (c) => !usedSourceColumns.has(c.name) && aliasTokens.has(c.token),
    );
    if (exact) {
      mapping[field.key] = exact.name;
      confidence[field.key] = 'exact';
      usedSourceColumns.add(exact.name);
    }
  }

  // Pass 2: partial substring match (guarded so ambiguous tokens don't steal)
  for (const field of SCHEDULE_FIELDS) {
    if (mapping[field.key]) continue;
    const aliases = field.suggestedAliases
      .map(normalizeHeaderToken)
      .filter((a) => a.length >= 3);

    const partial = normalizedCols.find(
      (c) =>
        !usedSourceColumns.has(c.name) &&
        c.token.length >= 3 &&
        aliases.some((alias) => c.token.includes(alias) || alias.includes(c.token)),
    );
    if (partial) {
      mapping[field.key] = partial.name;
      confidence[field.key] = 'suggested';
      usedSourceColumns.add(partial.name);
    } else {
      mapping[field.key] = '';
      confidence[field.key] = 'unmapped';
    }
  }

  return { mapping, confidence };
}

export function getUnmappedSourceColumns(columns = [], mapping = {}) {
  const mappedSet = new Set(Object.values(mapping).filter(Boolean));
  return columns
    .map((c) => (typeof c === 'string' ? c : c.name))
    .filter((name) => !mappedSet.has(name));
}
