/**
 * Deterministic calendar date parser returning ISO YYYY-MM-DD strings.
 * Avoids local-timezone off-by-one shifts and explicitly detects ambiguous DMY/MDY dates.
 */

function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 2000 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function toIso(year, month, day) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * Converts Excel serial date (1900 system default, with Lotus 1-2-3 leap-year bug handling).
 */
export function excelSerialToIso(serial, is1904 = false) {
  if (typeof serial !== 'number' || !Number.isFinite(serial)) return null;
  if (serial < 1 || serial > 100000) return null;
  const wholeDays = Math.floor(serial);
  const epochMs = is1904
    ? Date.UTC(1904, 0, 1)
    : Date.UTC(1899, 11, 30); // matches Excel 1900 serial bug offset cleanly for dates >= 1900-03-01
  const dt = new Date(epochMs + wholeDays * 86400000);
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth() + 1;
  const d = dt.getUTCDate();
  return isValidCalendarDate(y, m, d) ? toIso(y, m, d) : null;
}

export function parseBusinessDate(rawValue, options = {}) {
  const hint = options.dateFormatHint || 'auto'; // 'auto' | 'DMY' | 'MDY' | 'YMD'
  const isExcel1904 = Boolean(options.isExcel1904);

  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return { iso: null, ambiguous: false, format: null, error: 'empty' };
  }

  // Excel serial number (e.g. 46019)
  if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
    const iso = excelSerialToIso(rawValue, isExcel1904);
    if (!iso) {
      return { iso: null, ambiguous: false, format: 'excel-serial', error: 'invalid-serial' };
    }
    return { iso, ambiguous: false, format: 'excel-serial', error: null };
  }

  const str = String(rawValue).trim();
  if (!str) {
    return { iso: null, ambiguous: false, format: null, error: 'empty' };
  }

  // Check if string is a pure Excel serial (from CSV re-export)
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    const iso = excelSerialToIso(Number(str), isExcel1904);
    if (iso) {
      return { iso, ambiguous: false, format: 'excel-serial-str', error: null };
    }
  }

  // ISO YYYY-MM-DD or YYYY/MM/DD (with optional time suffix)
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(str);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return { iso: toIso(y, m, d), ambiguous: false, format: 'YMD', error: null };
    }
    return { iso: null, ambiguous: false, format: 'YMD', error: 'invalid-calendar-date' };
  }

  // Numeric slash / dash / dot format: A/B/YYYY
  const dmyMatch = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})(?:\s+.*)?$/.exec(str);
  if (dmyMatch) {
    const a = Number(dmyMatch[1]);
    const b = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);

    const dmyValid = isValidCalendarDate(y, b, a);
    const mdyValid = isValidCalendarDate(y, a, b);

    if (hint === 'MDY') {
      return mdyValid
        ? { iso: toIso(y, a, b), ambiguous: false, format: 'MDY', error: null }
        : { iso: null, ambiguous: false, format: 'MDY', error: 'invalid-calendar-date' };
    }

    if (hint === 'DMY') {
      return dmyValid
        ? { iso: toIso(y, b, a), ambiguous: false, format: 'DMY', error: null }
        : { iso: null, ambiguous: false, format: 'DMY', error: 'invalid-calendar-date' };
    }

    // auto mode
    if (a > 12 && dmyValid) {
      return { iso: toIso(y, b, a), ambiguous: false, format: 'DMY', error: null };
    }
    if (b > 12 && mdyValid) {
      return { iso: toIso(y, a, b), ambiguous: false, format: 'MDY', error: null };
    }
    if (dmyValid && mdyValid) {
      // Ambiguous if a !== b; default tentatively to DMY (European/Tunisia convention) and flag warning
      return {
        iso: toIso(y, b, a),
        ambiguous: a !== b,
        format: 'DMY-assumed',
        error: null,
      };
    }
    return { iso: null, ambiguous: false, format: 'numeric', error: 'invalid-calendar-date' };
  }

  return { iso: null, ambiguous: false, format: 'unknown', error: 'unrecognized-format' };
}

export function daysDifferenceFromIso(isoDate, referenceDate = new Date()) {
  if (!isoDate) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const targetMs = Date.UTC(y, m - 1, d);
  const refMs = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate(),
  );
  return Math.round((targetMs - refMs) / 86400000);
}
