import { APPROVED_EXTENSIONS, MAX_UPLOAD_BYTES } from '../../config/appMetadata.js';
import { computeSha256Hex } from './checksum.js';
import { parseCsvBuffer, extractSheetTable } from './csvParser.js';
import { parseExcelBuffer } from './excelParser.js';

export function getFileExtension(fileName = '') {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : '';
}

export function validateUploadFileMeta({ fileName, sizeBytes }) {
  const errors = [];
  const ext = getFileExtension(fileName);
  if (!APPROVED_EXTENSIONS.includes(ext)) {
    errors.push({
      code: 'VAL-FILE-001',
      severity: 'error',
      message: `Unsupported file extension "${ext || 'none'}". Allowed: ${APPROVED_EXTENSIONS.join(', ')}.`,
    });
  }
  if (!sizeBytes || sizeBytes <= 0) {
    errors.push({
      code: 'VAL-FILE-001',
      severity: 'error',
      message: 'The selected file is empty (0 bytes).',
    });
  } else if (sizeBytes > MAX_UPLOAD_BYTES) {
    errors.push({
      code: 'VAL-FILE-001',
      severity: 'error',
      message: `File exceeds the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB limit.`,
    });
  }
  return { valid: errors.length === 0, errors, extension: ext };
}

export async function parseScheduleFileBuffer({
  fileName,
  buffer,
  sizeBytes = null,
  options = {},
}) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const effectiveSize = sizeBytes ?? bytes.byteLength;
  const metaCheck = validateUploadFileMeta({ fileName, sizeBytes: effectiveSize });
  if (!metaCheck.valid) {
    const err = new Error(metaCheck.errors[0].message);
    err.code = 'VAL-FILE-001';
    err.details = metaCheck.errors;
    throw err;
  }

  const sha256 = await computeSha256Hex(bytes);
  const ext = metaCheck.extension;
  const parsed = ext === '.csv'
    ? parseCsvBuffer(bytes, options)
    : parseExcelBuffer(bytes);

  return {
    fileName,
    fileType: ext === '.csv' ? 'csv' : ext.replace('.', ''),
    sizeBytes: effectiveSize,
    sha256,
    encoding: parsed.encoding || null,
    delimiter: parsed.delimiter || null,
    sheets: parsed.sheets,
    parsedAt: new Date().toISOString(),
  };
}

export function extractTableFromSheet(sheet, headerRow = null) {
  if (!sheet || !Array.isArray(sheet.rows)) {
    return {
      headerRow: 1,
      columns: [],
      dataRows: [],
      skippedBlankRows: 0,
      totalRowsInSheet: 0,
    };
  }
  const chosenHeader = headerRow || sheet.suggestedHeaderRow || 1;
  return extractSheetTable(sheet.rows, chosenHeader);
}
