import {
  QC_ANNULMENT_RECORD_TYPE,
  QC_EVENT_RECORD_TYPE,
  QC_EXPORT_FORMAT,
  QC_EXPORT_SUPPORTED_MAJOR,
} from '../../config/appMetadata.js';

export const VALID_QC_MODES = Object.freeze(['firstPass', 'reinspection']);
export const VALID_QC_OUTCOMES = Object.freeze(['conforme', 'retouche', 'rejete']);
export const DEMO_ORIGIN = 'demo-seed';

function parseMajorVersion(versionStr) {
  if (typeof versionStr !== 'string') return null;
  const match = versionStr.trim().match(/^(\d+)\.\d+\.\d+/);
  return match ? Number(match[1]) : null;
}

function isValidIsoTimestamp(value) {
  return typeof value === 'string' && value.trim().length > 0 && !Number.isNaN(Date.parse(value));
}

function hasEmbeddedPhoto(record) {
  return (
    record &&
    typeof record === 'object' &&
    ('photoBlob' in record || 'photoDataUrl' in record || 'photo' in record)
  );
}

/**
 * Validates and normalizes an authorized `alsico-qc-quality-export` JSON payload.
 * Never mixes derived aggregates or session summaries into active event records.
 * Pure function — safe to run in Node tests and in the browser.
 */
export function validateQcExportPayload(payload) {
  const errors = [];
  const warnings = [];
  const validEvents = [];
  const validAnnulments = [];

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      valid: false,
      canImport: false,
      errors: [{ code: 'QC-FMT-001', message: 'Export payload must be a JSON object.' }],
      warnings,
      summary: null,
      events: [],
      annulments: [],
      sessionsCount: 0,
      privacyAudit: null,
    };
  }

  // Contract identifier
  if (payload.format !== QC_EXPORT_FORMAT) {
    errors.push({
      code: 'QC-FMT-002',
      message: `Invalid contract format "${String(payload.format ?? '')}". Expected "${QC_EXPORT_FORMAT}".`,
    });
  }

  // Schema version check (additive minor compatibility within major v1)
  const major = parseMajorVersion(payload.schemaVersion);
  if (major === null) {
    errors.push({
      code: 'QC-VER-001',
      message: `Missing or invalid schemaVersion "${String(payload.schemaVersion ?? '')}". Expected SemVer (e.g. 1.0.0).`,
    });
  } else if (major !== QC_EXPORT_SUPPORTED_MAJOR) {
    errors.push({
      code: 'QC-VER-002',
      message: `Unsupported schemaVersion "${payload.schemaVersion}". Study 4 supports major version ${QC_EXPORT_SUPPORTED_MAJOR}.x.x only.`,
    });
  }

  if (!Array.isArray(payload.events)) {
    errors.push({
      code: 'QC-STR-001',
      message: 'Missing or invalid "events" array.',
    });
  }

  if (payload.annulledEvents !== undefined && !Array.isArray(payload.annulledEvents)) {
    errors.push({
      code: 'QC-STR-002',
      message: '"annulledEvents" must be an array when provided.',
    });
  }

  // Double-counting notice if aggregates or sessions exist alongside raw events
  const sessionsCount = Array.isArray(payload.sessions) ? payload.sessions.length : 0;
  const hasAggregates = Boolean(payload.aggregates && typeof payload.aggregates === 'object');
  if (sessionsCount > 0 || hasAggregates) {
    warnings.push({
      code: 'QC-CNT-001',
      message:
        'Export contains derived sessions/aggregates alongside raw events. Study 4 ingests raw active events only and ignores pre-computed summaries to prevent double counting.',
    });
  }

  // Privacy audit
  let commentsDetected = 0;
  let operatorRefsDetected = 0;
  let inspectorRefsDetected = 0;
  let photosEmbeddedDetected = 0;
  let demoEventsSkipped = 0;
  let invalidEventsSkipped = 0;
  let duplicateInFile = 0;
  let annulledInEventsFlagged = 0;

  const rawAnnulments = Array.isArray(payload.annulledEvents) ? payload.annulledEvents : [];
  const annulledIdSet = new Set();

  for (let idx = 0; idx < rawAnnulments.length; idx += 1) {
    const ann = rawAnnulments[idx];
    if (!ann || typeof ann !== 'object') {
      warnings.push({ code: 'QC-ANN-001', message: `annulledEvents[${idx}] is not an object; skipped.` });
      continue;
    }
    if (ann.recordType && ann.recordType !== QC_ANNULMENT_RECORD_TYPE) {
      warnings.push({ code: 'QC-ANN-002', message: `annulledEvents[${idx}] has unexpected recordType "${ann.recordType}".` });
    }
    if (typeof ann.eventId !== 'string' || !ann.eventId.trim()) {
      warnings.push({ code: 'QC-ANN-003', message: `annulledEvents[${idx}] missing valid eventId; skipped.` });
      continue;
    }
    const eventId = ann.eventId.trim();
    if (annulledIdSet.has(eventId)) continue;
    annulledIdSet.add(eventId);
    validAnnulments.push({
      eventId,
      annulmentReference: typeof ann.annulmentReference === 'string' ? ann.annulmentReference : null,
      sessionId: typeof ann.sessionId === 'string' ? ann.sessionId : null,
      orderNumber: typeof ann.orderNumber === 'string' ? ann.orderNumber : null,
      sequence: Number.isInteger(ann.sequence) ? ann.sequence : null,
      annulledAt: isValidIsoTimestamp(ann.annulledAt) ? ann.annulledAt : null,
      reason: typeof ann.reason === 'string' ? ann.reason : 'undo',
      sourceExportId: typeof payload.exportId === 'string' ? payload.exportId : null,
    });
  }

  const seenEventIds = new Set();
  const rawEvents = Array.isArray(payload.events) ? payload.events : [];
  let missingProductRef = 0;
  let missingLine = 0;
  let missingOrder = 0;
  let conformWithDefects = 0;

  for (let idx = 0; idx < rawEvents.length; idx += 1) {
    const ev = rawEvents[idx];
    if (!ev || typeof ev !== 'object') {
      invalidEventsSkipped += 1;
      warnings.push({ code: 'QC-EVT-001', message: `events[${idx}] is not an object; skipped.` });
      continue;
    }

    // Demo-seed exclusion rule
    if (ev.origin === DEMO_ORIGIN || ev.sessionOrigin === DEMO_ORIGIN || ev.orderOrigin === DEMO_ORIGIN) {
      demoEventsSkipped += 1;
      continue;
    }

    if (typeof ev.eventId !== 'string' || !ev.eventId.trim()) {
      invalidEventsSkipped += 1;
      warnings.push({ code: 'QC-EVT-002', message: `events[${idx}] missing stable eventId; skipped.` });
      continue;
    }
    const eventId = ev.eventId.trim();

    if (ev.recordType && ev.recordType !== QC_EVENT_RECORD_TYPE) {
      warnings.push({ code: 'QC-EVT-003', message: `events[${idx}] (${eventId}) has unexpected recordType "${ev.recordType}".` });
    }

    if (hasEmbeddedPhoto(ev)) {
      photosEmbeddedDetected += 1;
      errors.push({
        code: 'QC-PRIV-001',
        message: `Event ${eventId} contains embedded photo data, which is forbidden by the analytical export contract.`,
      });
      invalidEventsSkipped += 1;
      continue;
    }

    if (seenEventIds.has(eventId)) {
      duplicateInFile += 1;
      continue;
    }
    seenEventIds.add(eventId);

    // Respect correctionStatus and annulledEvents authoritatively
    if (ev.correctionStatus === 'annulled' || annulledIdSet.has(eventId)) {
      annulledInEventsFlagged += 1;
      if (!annulledIdSet.has(eventId)) {
        annulledIdSet.add(eventId);
        validAnnulments.push({
          eventId,
          annulmentReference: null,
          sessionId: typeof ev.sessionId === 'string' ? ev.sessionId : null,
          orderNumber: typeof ev.orderNumber === 'string' ? ev.orderNumber : null,
          sequence: Number.isInteger(ev.sequence) ? ev.sequence : null,
          annulledAt: null,
          reason: 'correctionStatus-annulled',
          sourceExportId: typeof payload.exportId === 'string' ? payload.exportId : null,
        });
      }
      continue;
    }

    if (!VALID_QC_MODES.includes(ev.mode)) {
      invalidEventsSkipped += 1;
      warnings.push({ code: 'QC-EVT-004', message: `Event ${eventId} has invalid mode "${String(ev.mode ?? '')}"; skipped.` });
      continue;
    }

    if (!VALID_QC_OUTCOMES.includes(ev.outcome)) {
      invalidEventsSkipped += 1;
      warnings.push({ code: 'QC-EVT-005', message: `Event ${eventId} has invalid outcome "${String(ev.outcome ?? '')}"; skipped.` });
      continue;
    }

    if (!isValidIsoTimestamp(ev.recordedAt)) {
      invalidEventsSkipped += 1;
      warnings.push({ code: 'QC-EVT-006', message: `Event ${eventId} has invalid recordedAt timestamp "${String(ev.recordedAt ?? '')}"; skipped.` });
      continue;
    }

    const defectIds = Array.isArray(ev.defectIds)
      ? ev.defectIds.filter((d) => typeof d === 'string' && d.trim()).map((d) => d.trim())
      : [];
    const locationIds = Array.isArray(ev.locationIds)
      ? ev.locationIds.filter((l) => typeof l === 'string' && l.trim()).map((l) => l.trim())
      : [];

    if (ev.outcome === 'conforme' && defectIds.length > 0) {
      conformWithDefects += 1;
      warnings.push({
        code: 'QC-EVT-007',
        message: `Event ${eventId} is marked "conforme" but carries ${defectIds.length} defectId(s). Defect list retained for audit only.`,
      });
    }

    const orderNumber = typeof ev.orderNumber === 'string' && ev.orderNumber.trim() ? ev.orderNumber.trim() : null;
    const productReference = typeof ev.productReference === 'string' && ev.productReference.trim() ? ev.productReference.trim() : null;
    const productDesignation = typeof ev.productDesignation === 'string' && ev.productDesignation.trim() ? ev.productDesignation.trim() : null;
    const productionLine = typeof ev.productionLine === 'string' && ev.productionLine.trim() ? ev.productionLine.trim() : null;

    if (!orderNumber) missingOrder += 1;
    if (!productReference) missingProductRef += 1;
    if (!productionLine) missingLine += 1;

    // Track privacy-sensitive fields; strip them by default unless explicitly present & flagged
    if (typeof ev.comment === 'string' && ev.comment.trim()) commentsDetected += 1;
    if (typeof ev.operatorReference === 'string' && ev.operatorReference.trim()) operatorRefsDetected += 1;
    if (typeof ev.inspectorReference === 'string' && ev.inspectorReference.trim()) inspectorRefsDetected += 1;

    const recordedDate = new Date(ev.recordedAt);
    const businessDate = recordedDate.toISOString().slice(0, 10);
    const businessMonth = businessDate.slice(0, 7);

    // Explicitly do NOT store operatorReference, inspectorReference, comment, or photos
    validEvents.push({
      eventId,
      sessionId: typeof ev.sessionId === 'string' ? ev.sessionId : null,
      orderNumber,
      productReference,
      productDesignation,
      productionLine,
      sequence: Number.isInteger(ev.sequence) ? ev.sequence : null,
      mode: ev.mode,
      isReinspection: ev.mode === 'reinspection' || Boolean(ev.isReinspection),
      outcome: ev.outcome,
      defectIds,
      locationIds,
      correctionStatus: 'active',
      recordedAt: recordedDate.toISOString(),
      businessDate,
      businessMonth,
      eventLocalTime: typeof ev.eventLocalTime === 'string' ? ev.eventLocalTime : null,
      photoAttached: Boolean(ev.photoAttached),
      sourceExportId: typeof payload.exportId === 'string' ? payload.exportId : null,
      sourceSchemaVersion: payload.schemaVersion || null,
      dataOrigin: 'real-qc-export',
    });
  }

  if (demoEventsSkipped > 0) {
    warnings.push({
      code: 'QC-DEMO-001',
      message: `Excluded ${demoEventsSkipped} event(s) marked with origin="demo-seed".`,
    });
  }
  if (duplicateInFile > 0) {
    warnings.push({
      code: 'QC-DUP-001',
      message: `Deduplicated ${duplicateInFile} repeated eventId(s) inside the uploaded file.`,
    });
  }
  if (annulledInEventsFlagged > 0) {
    warnings.push({
      code: 'QC-ANN-004',
      message: `Excluded ${annulledInEventsFlagged} event(s) from events[] because they appeared in annulledEvents or had correctionStatus="annulled".`,
    });
  }
  if (commentsDetected > 0 || operatorRefsDetected > 0 || inspectorRefsDetected > 0) {
    warnings.push({
      code: 'QC-PRIV-002',
      message: `Privacy policy stripped optional personal/free-text fields on intake (comments: ${commentsDetected}, operatorRef: ${operatorRefsDetected}, inspectorRef: ${inspectorRefsDetected}).`,
    });
  }
  if (missingProductRef > 0) {
    warnings.push({
      code: 'QC-DATA-001',
      message: `${missingProductRef} event(s) are missing productReference.`,
    });
  }
  if (missingLine > 0) {
    warnings.push({
      code: 'QC-DATA-002',
      message: `${missingLine} event(s) are missing productionLine.`,
    });
  }
  if (missingOrder > 0) {
    warnings.push({
      code: 'QC-DATA-003',
      message: `${missingOrder} event(s) are missing orderNumber.`,
    });
  }

  const dates = validEvents.map((e) => e.businessDate).sort();
  const canImport = errors.length === 0;

  return {
    valid: canImport,
    canImport,
    errors,
    warnings,
    events: validEvents,
    annulments: validAnnulments,
    sessionsCount,
    summary: {
      format: payload.format || null,
      schemaVersion: payload.schemaVersion || null,
      contractVersion: payload.contractVersion || null,
      exportId: payload.exportId || null,
      exportedAt: payload.exportedAt || null,
      sourceAppName: payload.sourceApplication?.name || null,
      sourceAppVersion: payload.sourceApplication?.version || null,
      rawEventsCount: rawEvents.length,
      validActiveEvents: validEvents.length,
      annulledRecords: validAnnulments.length,
      demoEventsSkipped,
      invalidEventsSkipped,
      duplicateInFile,
      annulledInEventsFlagged,
      missingProductRef,
      missingLine,
      missingOrder,
      conformWithDefects,
      sessionsIgnoredForAggregation: sessionsCount,
      aggregatesIgnoredForAggregation: hasAggregates,
      dateRange: {
        from: dates[0] || null,
        to: dates[dates.length - 1] || null,
      },
    },
    privacyAudit: {
      photosEmbeddedDetected,
      commentsStripped: commentsDetected,
      operatorRefsStripped: operatorRefsDetected,
      inspectorRefsStripped: inspectorRefsDetected,
      demoOriginExcluded: true,
    },
  };
}
