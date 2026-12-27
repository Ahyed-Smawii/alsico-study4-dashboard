/**
 * RFC-4180 compliant CSV parser with automatic encoding, BOM, and delimiter detection.
 * Pure JS — works in browser and Node.js.
 */

export function decodeTextBuffer(buffer, preferredEncoding = 'auto') {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  // Strip UTF-8 BOM if present
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const decoder = new TextDecoder('utf-8');
    return { text: decoder.decode(bytes.subarray(3)), encoding: 'utf-8-bom' };
  }

  if (preferredEncoding && preferredEncoding !== 'auto') {
    const decoder = new TextDecoder(preferredEncoding);
    return { text: decoder.decode(bytes), encoding: preferredEncoding };
  }

  // Try strict UTF-8 first; fall back to Windows-1252 for legacy French Excel CSV exports
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true });
    return { text: utf8.decode(bytes), encoding: 'utf-8' };
  } catch {
    try {
      const win1252 = new TextDecoder('windows-1252');
      return { text: win1252.decode(bytes), encoding: 'windows-1252' };
    } catch {
      const latin1 = new TextDecoder('iso-8859-1');
      return { text: latin1.decode(bytes), encoding: 'iso-8859-1' };
    }
  }
}

export function detectDelimiter(text) {
  const candidates = [';', ',', '\t'];
  const sampleLines = text
    .split(/\r\n|\n|\r/)
    .filter((line) => line.trim().length > 0)
    .slice(0, 15);

  if (sampleLines.length === 0) return ';';

  let best = ';';
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = sampleLines.map((line) => countUnquotedOccurrences(line, delim));
    const nonZero = counts.filter((c) => c > 0);
    if (nonZero.length === 0) continue;

    const avg = nonZero.reduce((a, b) => a + b, 0) / sampleLines.length;
    const consistent = counts.every((c) => c === counts[0]);
    const score = avg * (consistent ? 2 : 1) + (nonZero.length / sampleLines.length);

    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

function countUnquotedOccurrences(line, delim) {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delim) {
      count += 1;
    }
  }
  return count;
}

export function parseCsvText(text, delimiter = null) {
  const chosenDelimiter = delimiter || detectDelimiter(text);
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === chosenDelimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (text[i + 1] === '\n') i += 1;
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  // Trim trailing completely empty rows
  while (rows.length > 0 && rows[rows.length - 1].every((v) => String(v ?? '').trim() === '')) {
    rows.pop();
  }

  return {
    delimiter: chosenDelimiter,
    rows,
  };
}

export function detectHeaderRowIndex(rows, maxScan = 10) {
  const limit = Math.min(rows.length, maxScan);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < limit; i += 1) {
    const r = rows[i] || [];
    const nonEmpty = r.filter((cell) => cell !== null && cell !== undefined && String(cell).trim() !== '');
    if (nonEmpty.length === 0) continue;

    // Header rows tend to have multiple distinct non-empty string labels
    const uniqueCount = new Set(nonEmpty.map((v) => String(v).trim().toLowerCase())).size;
    const textCount = nonEmpty.filter((v) => typeof v === 'string' && !/^-?\d+([.,]\d+)?$/.test(v.trim())).length;
    const score = uniqueCount * 1.5 + textCount;

    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function extractSheetTable(rows, headerRowNumber = 1) {
  const headerIdx = Math.max(0, (Number(headerRowNumber) || 1) - 1);
  const rawHeaders = rows[headerIdx] || [];
  const maxCols = Math.max(
    rawHeaders.length,
    ...rows.slice(headerIdx + 1).map((r) => (Array.isArray(r) ? r.length : 0)),
    0,
  );

  const seenHeaders = new Map();
  const columns = [];
  for (let c = 0; c < maxCols; c += 1) {
    const raw = rawHeaders[c];
    const baseName = raw !== null && raw !== undefined && String(raw).trim() !== ''
      ? String(raw).trim()
      : `Column_${c + 1}`;
    const count = (seenHeaders.get(baseName) || 0) + 1;
    seenHeaders.set(baseName, count);
    const uniqueName = count > 1 ? `${baseName} (${count})` : baseName;
    columns.push({ index: c, name: uniqueName, originalHeader: raw ?? '' });
  }

  const dataRows = [];
  let skippedBlankRows = 0;
  for (let r = headerIdx + 1; r < rows.length; r += 1) {
    const rawRow = rows[r] || [];
    const isBlank = rawRow.every(
      (cell) => cell === null || cell === undefined || String(cell).trim() === '',
    );
    if (isBlank) {
      skippedBlankRows += 1;
      continue;
    }
    const values = {};
    for (const col of columns) {
      const val = rawRow[col.index];
      values[col.name] = val === undefined ? null : val;
    }
    dataRows.push({
      sourceRowNumber: r + 1, // 1-indexed spreadsheet row
      values,
    });
  }

  return {
    headerRow: headerIdx + 1,
    columns,
    dataRows,
    skippedBlankRows,
    totalRowsInSheet: rows.length,
  };
}

export function parseCsvBuffer(buffer, options = {}) {
  const { text, encoding } = decodeTextBuffer(buffer, options.encoding || 'auto');
  const { delimiter, rows } = parseCsvText(text, options.delimiter || null);
  const suggestedHeaderRow = detectHeaderRowIndex(rows) + 1;
  return {
    fileType: 'csv',
    encoding,
    delimiter,
    sheets: [
      {
        name: 'CSV',
        rows,
        rowCount: rows.length,
        suggestedHeaderRow,
      },
    ],
  };
}
