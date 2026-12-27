function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildValidationReportCsv(issues = [], delimiter = ';') {
  const headers = ['Severity', 'RuleCode', 'SourceRow', 'Field', 'RawValue', 'Message'];
  const lines = [headers.join(delimiter)];
  for (const issue of issues) {
    lines.push(
      [
        escapeCsvCell(issue.severity),
        escapeCsvCell(issue.code),
        escapeCsvCell(issue.rowNumber ?? ''),
        escapeCsvCell(issue.field ?? ''),
        escapeCsvCell(issue.rawValue ?? ''),
        escapeCsvCell(issue.message ?? ''),
      ].join(delimiter),
    );
  }
  // Prepend UTF-8 BOM for clean Excel opening
  return `\uFEFF${lines.join('\r\n')}`;
}
