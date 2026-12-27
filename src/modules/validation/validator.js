import { QC_COMPATIBILITY_LIMITS, SCHEDULE_RECORD_TYPE, SCHEDULE_SCHEMA_VERSION } from '../../config/appMetadata.js';
import { SCHEDULE_FIELDS, normalizeFieldConfig } from '../../config/scheduleFields.js';
import { parseBusinessDate, daysDifferenceFromIso } from './dateParser.js';

const EXCEL_ERROR_LITERALS = new Set(['#N/A', '#REF!', '#VALUE!', '#DIV/0!', '#NAME?', '#NULL!', '#NUM!']);
const SCIENTIFIC_NOTATION_RE = /^-?\d+(?:\.\d+)?[eE][+-]?\d+$/;

function cleanString(value) {
  if (value === null || value === undefined) return { text: null, wasTrimmed: false, excelError: false };
  const raw = String(value);
  const trimmed = raw.trim();
  if (!trimmed) return { text: null, wasTrimmed: false, excelError: false };
  if (EXCEL_ERROR_LITERALS.has(trimmed.toUpperCase())) {
    return { text: trimmed, wasTrimmed: raw !== trimmed, excelError: true };
  }
  return { text: trimmed, wasTrimmed: raw !== trimmed, excelError: false };
}

function parseStrictPositiveInteger(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return { value: null, error: 'empty' };
  }
  if (typeof rawValue === 'number') {
    if (!Number.isFinite(rawValue)) return { value: null, error: 'not-finite' };
    if (!Number.isInteger(rawValue)) return { value: rawValue, error: 'not-integer' };
    if (rawValue <= 0) return { value: rawValue, error: 'non-positive' };
    return { value: rawValue, error: null };
  }
  const str = String(rawValue).trim();
  if (!str) return { value: null, error: 'empty' };
  if (EXCEL_ERROR_LITERALS.has(str.toUpperCase())) return { value: null, error: 'excel-error' };
  // Allow thousand spaces or thin spaces (e.g. "1 200")
  const compact = str.replace(/[\s\u00A0]/g, '');
  if (!/^-?\d+(?:[.,]\d+)?$/.test(compact)) {
    return { value: null, error: 'not-numeric' };
  }
  const normalized = compact.replace(',', '.');
  const num = Number(normalized);
  if (!Number.isFinite(num)) return { value: null, error: 'not-finite' };
  if (!Number.isInteger(num)) return { value: num, error: 'not-integer' };
  if (num <= 0) return { value: num, error: 'non-positive' };
  return { value: num, error: null };
}

function normalizeLineAlias(lineValue, lineAliases = {}) {
  if (!lineValue) return { canonical: null, matchedKnown: false };
  const key = lineValue.trim().toLowerCase();
  for (const [alias, canonical] of Object.entries(lineAliases || {})) {
    if (alias.trim().toLowerCase() === key) {
      return { canonical: canonical.trim(), matchedKnown: true };
    }
    if (canonical.trim().toLowerCase() === key) {
      return { canonical: canonical.trim(), matchedKnown: true };
    }
  }
  return { canonical: lineValue.trim(), matchedKnown: Object.keys(lineAliases || {}).length === 0 };
}

export function buildCompositeKey(entry) {
  return [
    entry.businessDate ?? '',
    (entry.productionLine ?? '').toLowerCase(),
    (entry.orderNumber ?? '').toLowerCase(),
    (entry.shift ?? '').toLowerCase(),
    entry.sequenceInDay ?? '',
  ].join('|');
}

export function validateMapping(mapping = {}, fieldConfigInput = {}) {
  const fieldConfig = normalizeFieldConfig(fieldConfigInput);
  const issues = [];
  const usedCols = new Map();

  for (const field of SCHEDULE_FIELDS) {
    const col = mapping[field.key] || '';
    if (fieldConfig.required[field.key] && !col) {
      issues.push({
        code: 'VAL-MAP-001',
        severity: 'error',
        rowNumber: null,
        field: field.key,
        rawValue: '',
        message: `Field "${field.label}" is currently marked required (provisional config) and is not mapped to any source column.`,
      });
    }
    if (col) {
      if (usedCols.has(col)) {
        issues.push({
          code: 'VAL-MAP-002',
          severity: 'error',
          rowNumber: null,
          field: field.key,
          rawValue: col,
          message: `Source column "${col}" is mapped to both "${usedCols.get(col)}" and "${field.key}".`,
        });
      } else {
        usedCols.set(col, field.key);
      }
    }
  }

  return issues;
}

/**
 * Full schedule dataset validator.
 * Returns normalized entries (for valid/warn rows), detailed issue list, and summary metrics.
 */
export function validateScheduleDataset({
  candidateRecords = [],
  mapping = {},
  fieldConfig: fieldConfigInput = {},
  lineAliases = {},
  isExcel1904 = false,
  referenceDate = new Date(),
  existingChecksums = [],
  fileSha256 = null,
}) {
  const fieldConfig = normalizeFieldConfig(fieldConfigInput);
  const issues = [];
  const hasKnownLineList = Object.keys(lineAliases || {}).length > 0;

  // Duplicate file checksum check
  if (fileSha256 && existingChecksums.includes(fileSha256)) {
    issues.push({
      code: 'VAL-FILE-002',
      severity: 'warning',
      rowNumber: null,
      field: 'sourceFile',
      rawValue: fileSha256.slice(0, 12),
      message: 'A file with this exact SHA-256 checksum already exists in version history.',
    });
  }

  // Mapping-level checks
  const mappingIssues = validateMapping(mapping, fieldConfig);
  issues.push(...mappingIssues);

  const normalizedEntries = [];
  const rowHasError = new Set();
  const seenExact = new Map();
  const seenComposite = new Map();
  const orderToRefs = new Map();
  const orderDailyTotals = new Map();
  const orderTotalQty = new Map();
  const seqPerLineDayShift = new Map();

  for (const record of candidateRecords) {
    const rowNum = record.sourceRowNumber;
    const raw = record.raw || {};
    const addIssue = (code, severity, field, rawValue, message) => {
      issues.push({
        code,
        severity,
        rowNumber: rowNum,
        field,
        rawValue: rawValue === null || rawValue === undefined ? '' : String(rawValue),
        message,
      });
      if (severity === 'error') {
        rowHasError.add(rowNum);
      }
    };

    // 1. Business Date
    let businessDate = null;
    const dateRaw = raw.businessDate;
    if (dateRaw === null || dateRaw === undefined || String(dateRaw).trim() === '') {
      if (fieldConfig.required.businessDate) {
        addIssue('VAL-REQ-001', 'error', 'businessDate', dateRaw, 'Business date is missing.');
      }
    } else {
      const parsed = parseBusinessDate(dateRaw, {
        dateFormatHint: fieldConfig.dateFormatHint,
        isExcel1904,
      });
      if (!parsed.iso) {
        addIssue(
          'VAL-DATE-001',
          'error',
          'businessDate',
          dateRaw,
          `Invalid calendar date (${parsed.error}). Expected ISO YYYY-MM-DD or explicit local format.`,
        );
      } else {
        businessDate = parsed.iso;
        if (parsed.ambiguous) {
          addIssue(
            'VAL-DATE-002',
            'warning',
            'businessDate',
            dateRaw,
            `Ambiguous date "${dateRaw}" interpreted as ${businessDate} (DMY assumed). Verify Date Format Hint.`,
          );
        }
        const deltaDays = daysDifferenceFromIso(businessDate, referenceDate);
        if (deltaDays !== null && Math.abs(deltaDays) > fieldConfig.horizonWarningDays) {
          addIssue(
            'VAL-DATE-002',
            'warning',
            'businessDate',
            businessDate,
            `Date ${businessDate} is ${deltaDays} days from today (outside ±${fieldConfig.horizonWarningDays} day window).`,
          );
        }
      }
    }

    // 2. Production Line
    const lineRawCleaned = cleanString(raw.productionLine);
    let productionLine = null;
    let productionLineRaw = lineRawCleaned.text;
    if (lineRawCleaned.excelError) {
      addIssue('VAL-REQ-001', 'error', 'productionLine', lineRawCleaned.text, 'Spreadsheet formula error literal in production line.');
    } else if (!lineRawCleaned.text) {
      if (fieldConfig.required.productionLine) {
        addIssue('VAL-REQ-001', 'error', 'productionLine', raw.productionLine, 'Production line is missing.');
      }
    } else {
      const resolved = normalizeLineAlias(lineRawCleaned.text, lineAliases);
      productionLine = resolved.canonical;
      if (hasKnownLineList && !resolved.matchedKnown) {
        addIssue(
          'VAL-LINE-001',
          fieldConfig.unknownLineSeverity,
          'productionLine',
          lineRawCleaned.text,
          `Production line "${lineRawCleaned.text}" is not in the configured line alias dictionary.`,
        );
      }
      if (fieldConfig.enforceQcLengths && productionLine.length > QC_COMPATIBILITY_LIMITS.productionLineMaxLength) {
        addIssue(
          'VAL-LINE-002',
          'error',
          'productionLine',
          productionLine,
          `Exceeds QC length limit (${productionLine.length} > ${QC_COMPATIBILITY_LIMITS.productionLineMaxLength} chars).`,
        );
      }
    }

    // 3. Order Number / OF
    const orderCleaned = cleanString(raw.orderNumber);
    let orderNumber = null;
    if (orderCleaned.excelError) {
      addIssue('VAL-REQ-001', 'error', 'orderNumber', orderCleaned.text, 'Spreadsheet formula error literal in order number.');
    } else if (!orderCleaned.text) {
      if (fieldConfig.required.orderNumber) {
        addIssue('VAL-REQ-001', 'error', 'orderNumber', raw.orderNumber, 'Order number / OF is missing.');
      }
    } else {
      orderNumber = orderCleaned.text;
      if (orderCleaned.wasTrimmed) {
        addIssue('VAL-OF-002', 'info', 'orderNumber', raw.orderNumber, 'Leading/trailing whitespace was trimmed.');
      }
      if (fieldConfig.enforceQcLengths && orderNumber.length > QC_COMPATIBILITY_LIMITS.orderNumberMaxLength) {
        addIssue(
          'VAL-OF-001',
          'error',
          'orderNumber',
          orderNumber,
          `Order number exceeds QC length limit (${orderNumber.length} > ${QC_COMPATIBILITY_LIMITS.orderNumberMaxLength} chars).`,
        );
      }
      if (SCIENTIFIC_NOTATION_RE.test(orderNumber)) {
        addIssue(
          'VAL-OF-001',
          'error',
          'orderNumber',
          orderNumber,
          'Order number appears corrupted into scientific notation by Excel.',
        );
      }
    }

    // 4. Product Reference
    const refCleaned = cleanString(raw.productReference);
    let productReference = null;
    if (refCleaned.excelError) {
      addIssue('VAL-REQ-001', 'error', 'productReference', refCleaned.text, 'Spreadsheet formula error literal in product reference.');
    } else if (!refCleaned.text) {
      if (fieldConfig.required.productReference) {
        addIssue('VAL-REQ-001', 'error', 'productReference', raw.productReference, 'Product reference is missing.');
      }
    } else {
      productReference = refCleaned.text;
      if (SCIENTIFIC_NOTATION_RE.test(productReference)) {
        addIssue(
          'VAL-REF-001',
          'error',
          'productReference',
          productReference,
          'Product reference appears corrupted into scientific notation (format column as Text in source file).',
        );
      }
      if (fieldConfig.enforceQcLengths && productReference.length > QC_COMPATIBILITY_LIMITS.productReferenceMaxLength) {
        addIssue(
          'VAL-REF-001',
          'error',
          'productReference',
          productReference,
          `Product reference exceeds QC length limit (${productReference.length} > ${QC_COMPATIBILITY_LIMITS.productReferenceMaxLength} chars).`,
        );
      }
    }

    // 5. Product Designation
    const desigCleaned = cleanString(raw.productDesignation);
    let productDesignation = null;
    if (desigCleaned.excelError) {
      addIssue('VAL-REQ-001', 'error', 'productDesignation', desigCleaned.text, 'Spreadsheet formula error literal in designation.');
    } else if (!desigCleaned.text) {
      if (fieldConfig.required.productDesignation) {
        addIssue('VAL-REQ-001', 'error', 'productDesignation', raw.productDesignation, 'Product designation is missing.');
      }
    } else {
      productDesignation = desigCleaned.text;
      if (fieldConfig.enforceQcLengths && productDesignation.length > QC_COMPATIBILITY_LIMITS.productDesignationMaxLength) {
        addIssue(
          'VAL-DESIG-001',
          'error',
          'productDesignation',
          productDesignation,
          `Designation exceeds QC length limit (${productDesignation.length} > ${QC_COMPATIBILITY_LIMITS.productDesignationMaxLength} chars).`,
        );
      }
    }

    // 6. Daily Scheduled Quantity (kept strictly separate from totalOrderQuantity)
    let dailyScheduledQuantity = null;
    const dailyParsed = parseStrictPositiveInteger(raw.dailyScheduledQuantity);
    if (dailyParsed.error === 'empty') {
      if (fieldConfig.required.dailyScheduledQuantity) {
        addIssue('VAL-REQ-001', 'error', 'dailyScheduledQuantity', raw.dailyScheduledQuantity, 'Daily scheduled quantity is missing.');
      }
    } else if (dailyParsed.error) {
      addIssue(
        'VAL-QTY-001',
        'error',
        'dailyScheduledQuantity',
        raw.dailyScheduledQuantity,
        `Daily scheduled quantity must be a positive integer (${dailyParsed.error}).`,
      );
    } else if (dailyParsed.value > QC_COMPATIBILITY_LIMITS.quantityMax) {
      addIssue(
        'VAL-QTY-001',
        'error',
        'dailyScheduledQuantity',
        dailyParsed.value,
        `Daily scheduled quantity exceeds QC maximum (${QC_COMPATIBILITY_LIMITS.quantityMax}).`,
      );
    } else {
      dailyScheduledQuantity = dailyParsed.value;
    }

    // 7. Total Order Quantity (optional / separate)
    let totalOrderQuantity = null;
    const totalParsed = parseStrictPositiveInteger(raw.totalOrderQuantity);
    if (totalParsed.error === 'empty') {
      if (fieldConfig.required.totalOrderQuantity) {
        addIssue('VAL-REQ-001', 'error', 'totalOrderQuantity', raw.totalOrderQuantity, 'Total order quantity is missing.');
      }
    } else if (totalParsed.error) {
      addIssue(
        'VAL-QTY-001',
        'error',
        'totalOrderQuantity',
        raw.totalOrderQuantity,
        `Total order quantity must be a positive integer (${totalParsed.error}).`,
      );
    } else {
      totalOrderQuantity = totalParsed.value;
    }

    // Cross-field quantity check
    if (
      dailyScheduledQuantity !== null &&
      totalOrderQuantity !== null &&
      dailyScheduledQuantity > totalOrderQuantity
    ) {
      addIssue(
        'VAL-QTY-002',
        'warning',
        'dailyScheduledQuantity',
        `${dailyScheduledQuantity} > ${totalOrderQuantity}`,
        `Daily scheduled quantity (${dailyScheduledQuantity}) exceeds total order quantity (${totalOrderQuantity}).`,
      );
    }

    // 8. Sequence in Day (optional)
    let sequenceInDay = null;
    const seqParsed = parseStrictPositiveInteger(raw.sequenceInDay);
    if (seqParsed.error === 'empty') {
      if (fieldConfig.required.sequenceInDay) {
        addIssue('VAL-REQ-001', 'error', 'sequenceInDay', raw.sequenceInDay, 'Sequence in day is missing.');
      }
    } else if (seqParsed.error) {
      addIssue(
        'VAL-SEQ-001',
        'warning',
        'sequenceInDay',
        raw.sequenceInDay,
        `Sequence in day should be a positive integer (${seqParsed.error}).`,
      );
    } else {
      sequenceInDay = seqParsed.value;
    }

    // 9. Shift (optional)
    const shiftCleaned = cleanString(raw.shift);
    let shift = null;
    if (shiftCleaned.excelError) {
      addIssue('VAL-REQ-001', 'error', 'shift', shiftCleaned.text, 'Spreadsheet formula error literal in shift.');
    } else if (!shiftCleaned.text) {
      if (fieldConfig.required.shift) {
        addIssue('VAL-REQ-001', 'error', 'shift', raw.shift, 'Shift is missing.');
      }
    } else {
      shift = shiftCleaned.text;
    }

    const entry = {
      schemaVersion: SCHEDULE_SCHEMA_VERSION,
      recordType: SCHEDULE_RECORD_TYPE,
      businessDate,
      productionLine,
      productionLineRaw,
      orderNumber,
      productReference,
      productDesignation,
      dailyScheduledQuantity,
      totalOrderQuantity,
      sequenceInDay,
      shift,
      entryStatus: 'active',
      sourceRowNumber: rowNum,
      sourceExtras: record.sourceExtras || null,
    };

    // Exact duplicate check across all canonical fields
    const exactKey = JSON.stringify([
      entry.businessDate,
      entry.productionLine,
      entry.orderNumber,
      entry.productReference,
      entry.productDesignation,
      entry.dailyScheduledQuantity,
      entry.totalOrderQuantity,
      entry.sequenceInDay,
      entry.shift,
    ]);
    if (seenExact.has(exactKey)) {
      addIssue(
        'VAL-DUP-001',
        'error',
        'row',
        `Rows ${seenExact.get(exactKey)} & ${rowNum}`,
        `Exact duplicate row matching source row ${seenExact.get(exactKey)}.`,
      );
    } else {
      seenExact.set(exactKey, rowNum);
    }

    // Composite key duplicate check (non-exact)
    const compKey = buildCompositeKey(entry);
    if (entry.orderNumber && seenComposite.has(compKey)) {
      const prev = seenComposite.get(compKey);
      if (prev.exactKey !== exactKey) {
        addIssue(
          'VAL-DUP-002',
          fieldConfig.duplicateSeverity,
          'orderNumber',
          entry.orderNumber,
          `Duplicate composite key (date/line/OF/shift/seq) conflicting with row ${prev.rowNum}.`,
        );
      }
    } else if (entry.orderNumber) {
      seenComposite.set(compKey, { rowNum, exactKey });
    }

    // Cross-row master data consistency: same OF with differing product reference or designation
    if (entry.orderNumber && entry.productReference) {
      if (!orderToRefs.has(entry.orderNumber)) {
        orderToRefs.set(entry.orderNumber, {
          ref: entry.productReference,
          desig: entry.productDesignation,
          firstRow: rowNum,
        });
      } else {
        const prev = orderToRefs.get(entry.orderNumber);
        if (prev.ref !== entry.productReference) {
          addIssue(
            'VAL-CONS-001',
            'warning',
            'productReference',
            entry.productReference,
            `Order "${entry.orderNumber}" references "${entry.productReference}" here but "${prev.ref}" on row ${prev.firstRow}.`,
          );
        } else if (
          prev.desig &&
          entry.productDesignation &&
          prev.desig !== entry.productDesignation
        ) {
          addIssue(
            'VAL-CONS-001',
            'warning',
            'productDesignation',
            entry.productDesignation,
            `Order "${entry.orderNumber}" has differing designation on row ${prev.firstRow} vs row ${rowNum}.`,
          );
        }
      }
    }

    // Track cumulative daily qty vs total order qty
    if (entry.orderNumber && entry.dailyScheduledQuantity !== null) {
      orderDailyTotals.set(
        entry.orderNumber,
        (orderDailyTotals.get(entry.orderNumber) || 0) + entry.dailyScheduledQuantity,
      );
    }
    if (entry.orderNumber && entry.totalOrderQuantity !== null) {
      orderTotalQty.set(entry.orderNumber, entry.totalOrderQuantity);
    }

    // Duplicate sequence within same date + line + shift
    if (entry.businessDate && entry.productionLine && entry.sequenceInDay !== null) {
      const seqKey = `${entry.businessDate}|${entry.productionLine.toLowerCase()}|${(entry.shift || '').toLowerCase()}|${entry.sequenceInDay}`;
      if (seqPerLineDayShift.has(seqKey)) {
        addIssue(
          'VAL-SEQ-001',
          'warning',
          'sequenceInDay',
          entry.sequenceInDay,
          `Sequence #${entry.sequenceInDay} appears more than once on ${entry.businessDate} / ${entry.productionLine} (rows ${seqPerLineDayShift.get(seqKey)} & ${rowNum}).`,
        );
      } else {
        seqPerLineDayShift.set(seqKey, rowNum);
      }
    }

    normalizedEntries.push(entry);
  }

  // Post-pass cross-order sum check
  for (const [ofNum, sumDaily] of orderDailyTotals.entries()) {
    const totalQty = orderTotalQty.get(ofNum);
    if (totalQty !== undefined && sumDaily > totalQty) {
      issues.push({
        code: 'VAL-QTY-003',
        severity: 'warning',
        rowNumber: null,
        field: 'dailyScheduledQuantity',
        rawValue: `${sumDaily} > ${totalQty}`,
        message: `Sum of daily scheduled quantities for order "${ofNum}" (${sumDaily}) exceeds its total order quantity (${totalQty}).`,
      });
    }
  }

  const blockingErrors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const infos = issues.filter((i) => i.severity === 'info').length;
  const qcCompatErrors = issues.filter((i) =>
    ['VAL-LINE-002', 'VAL-OF-001', 'VAL-REF-001', 'VAL-DESIG-001', 'VAL-QTY-001'].includes(i.code) &&
    i.severity === 'error',
  ).length;

  return {
    entries: normalizedEntries,
    issues,
    summary: {
      totalSourceRows: candidateRecords.length,
      validRows: candidateRecords.length - rowHasError.size,
      rowsWithErrors: rowHasError.size,
      blockingErrors,
      warnings,
      infos,
      canPublish: blockingErrors === 0 && candidateRecords.length > 0,
      qcCompatibilityCheck: qcCompatErrors === 0 ? 'passed' : 'failed',
    },
  };
}
