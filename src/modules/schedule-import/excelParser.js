import * as XLSX from 'xlsx';
import { detectHeaderRowIndex } from './csvParser.js';

/**
 * Parses XLSX/XLS workbooks strictly client-side with safe array-of-arrays extraction.
 * Uses `raw: true` + `cellDates: false` so Excel date serials can be parsed deterministically
 * without local-timezone off-by-one shifts.
 */
export function parseExcelBuffer(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const workbook = XLSX.read(bytes, {
    type: 'array',
    raw: true,
    cellDates: false,
    cellText: true,
    cellFormula: false,
  });

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('The workbook contains no readable sheets.');
  }

  const sheets = workbook.SheetNames.map((sheetName) => {
    const ws = workbook.Sheets[sheetName];
    if (!ws) {
      return { name: sheetName, rows: [], rowCount: 0, suggestedHeaderRow: 1 };
    }
    const rawRows = XLSX.utils.sheet_to_json(ws, {
      header: 1,
      defval: null,
      blankrows: true,
      raw: true,
    });

    // Trim trailing completely empty rows while preserving internal row numbers
    const rows = rawRows.slice();
    while (
      rows.length > 0 &&
      (!Array.isArray(rows[rows.length - 1]) ||
        rows[rows.length - 1].every((v) => v === null || v === undefined || String(v).trim() === ''))
    ) {
      rows.pop();
    }

    const suggestedHeaderRow = detectHeaderRowIndex(rows) + 1;
    return {
      name: sheetName,
      rows,
      rowCount: rows.length,
      suggestedHeaderRow,
      isExcel1904: Boolean(workbook.Workbook?.WBProps?.date1904),
    };
  });

  return {
    fileType: 'xlsx',
    sheets,
  };
}
