import { buildCompositeKey } from '../validation/validator.js';

const COMPARED_FIELDS = [
  'businessDate',
  'productionLine',
  'orderNumber',
  'productReference',
  'productDesignation',
  'dailyScheduledQuantity',
  'totalOrderQuantity',
  'sequenceInDay',
  'shift',
];

function entryMatchKey(entry) {
  return buildCompositeKey(entry);
}

/**
 * Computes structural diff between two schedule entry arrays.
 */
export function computeScheduleDiff(previousEntries = [], nextEntries = []) {
  const prevMap = new Map();
  for (const entry of previousEntries || []) {
    prevMap.set(entryMatchKey(entry), entry);
  }

  const nextMap = new Map();
  for (const entry of nextEntries || []) {
    nextMap.set(entryMatchKey(entry), entry);
  }

  const added = [];
  const modified = [];
  const unchanged = [];
  const removed = [];

  for (const [key, nextEntry] of nextMap.entries()) {
    if (!prevMap.has(key)) {
      added.push(nextEntry);
      continue;
    }
    const prevEntry = prevMap.get(key);
    const changes = [];
    for (const field of COMPARED_FIELDS) {
      const beforeVal = prevEntry[field] ?? null;
      const afterVal = nextEntry[field] ?? null;
      if (beforeVal !== afterVal) {
        changes.push({ field, before: beforeVal, after: afterVal });
      }
    }
    if (changes.length > 0) {
      modified.push({ key, before: prevEntry, after: nextEntry, changes });
    } else {
      unchanged.push(nextEntry);
    }
  }

  for (const [key, prevEntry] of prevMap.entries()) {
    if (!nextMap.has(key)) {
      removed.push(prevEntry);
    }
  }

  return {
    added,
    modified,
    unchanged,
    removed,
    summary: {
      added: added.length,
      modified: modified.length,
      unchanged: unchanged.length,
      removed: removed.length,
    },
  };
}
