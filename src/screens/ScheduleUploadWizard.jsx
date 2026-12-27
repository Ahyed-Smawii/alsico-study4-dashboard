import React, { useMemo, useState } from 'react';
import { Icons } from '../components/Icons.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { DEFAULT_SOURCE_SYSTEMS, SCHEDULE_FIELDS } from '../config/scheduleFields.js';
import {
  extractTableFromSheet,
  parseScheduleFileBuffer,
  shortChecksum,
} from '../modules/schedule-import/index.js';
import {
  applyMappingProfile,
  buildCandidateRecords,
  collectSampleValues,
  createMappingProfile,
  getUnmappedSourceColumns,
  suggestColumnMapping,
} from '../modules/column-mapping/index.js';
import {
  buildValidationReportCsv,
  validateScheduleDataset,
} from '../modules/validation/index.js';
import { computeScheduleDiff } from '../modules/schedule-versioning/index.js';
import { buildScheduleExport, downloadJsonFile, downloadTextFile } from '../modules/schedule-export/index.js';

const STEPS = [
  { num: 1, title: 'Fichier', sub: 'CSV / Excel & source' },
  { num: 2, title: 'Aperçu & mapping', sub: 'Feuilles, en-têtes, champs' },
  { num: 3, title: 'Validation', sub: 'Erreurs, doublons, QC' },
  { num: 4, title: 'Écarts & publication', sub: 'Vérifier & publier' },
  { num: 5, title: 'Publié', sub: 'Version sauvée & export' },
];

export function ScheduleUploadWizard({
  fieldConfig,
  lineAliases,
  mappingProfiles,
  versions,
  activeVersion,
  onSaveProfile,
  onPublishVersion,
  onRecordExport,
  onOpenHistory,
  notify,
}) {
  const [step, setStep] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState(null);

  // Step 1 state
  const [parsedFile, setParsedFile] = useState(null);
  const [rawBuffer, setRawBuffer] = useState(null);
  const [sourceSystem, setSourceSystem] = useState(DEFAULT_SOURCE_SYSTEMS[0].id);
  const [sourceNote, setSourceNote] = useState('');
  const [selectedSheetName, setSelectedSheetName] = useState('');
  const [headerRow, setHeaderRow] = useState(1);
  const [csvDelimiter, setCsvDelimiter] = useState('');
  const [csvEncoding, setCsvEncoding] = useState('auto');
  const [dateFormatHint, setDateFormatHint] = useState(fieldConfig.dateFormatHint || 'auto');

  // Step 2 state
  const [mapping, setMapping] = useState({});
  const [confidence, setConfidence] = useState({});
  const [preserveExtras, setPreserveExtras] = useState([]);
  const [activeProfileId, setActiveProfileId] = useState('');
  const [newProfileName, setNewProfileName] = useState('');
  const [missingProfileCols, setMissingProfileCols] = useState([]);

  // Step 3 state
  const [validationResult, setValidationResult] = useState(null);
  const [issueSeverityFilter, setIssueSeverityFilter] = useState('all');
  const [issueRuleFilter, setIssueRuleFilter] = useState('all');

  // Step 4 state
  const [revisionLabel, setRevisionLabel] = useState('');
  const [revisionReason, setRevisionReason] = useState('');
  const [warningsAcknowledged, setWarningsAcknowledged] = useState(false);

  // Step 5 state
  const [publishedVersion, setPublishedVersion] = useState(null);

  const existingChecksums = useMemo(
    () => versions.map((v) => v.sourceProvenance?.fileSha256).filter(Boolean),
    [versions],
  );

  const activeSheet = useMemo(() => {
    if (!parsedFile) return null;
    return parsedFile.sheets.find((s) => s.name === selectedSheetName) || parsedFile.sheets[0] || null;
  }, [parsedFile, selectedSheetName]);

  const extractedTable = useMemo(() => {
    if (!activeSheet) return null;
    return extractTableFromSheet(activeSheet, headerRow);
  }, [activeSheet, headerRow]);

  const unmappedColumns = useMemo(() => {
    if (!extractedTable) return [];
    return getUnmappedSourceColumns(extractedTable.columns, mapping);
  }, [extractedTable, mapping]);

  const diffPreview = useMemo(() => {
    if (!validationResult) return null;
    return computeScheduleDiff(activeVersion?.entries || [], validationResult.entries);
  }, [activeVersion, validationResult]);

  const resetWizard = () => {
    setStep(1);
    setParsedFile(null);
    setRawBuffer(null);
    setUploadError(null);
    setSelectedSheetName('');
    setHeaderRow(1);
    setCsvDelimiter('');
    setCsvEncoding('auto');
    setMapping({});
    setConfidence({});
    setPreserveExtras([]);
    setActiveProfileId('');
    setNewProfileName('');
    setMissingProfileCols([]);
    setValidationResult(null);
    setIssueSeverityFilter('all');
    setIssueRuleFilter('all');
    setRevisionLabel('');
    setRevisionReason('');
    setWarningsAcknowledged(false);
    setPublishedVersion(null);
  };

  const applyInitialSuggestions = (sheet, hdrRow) => {
    const tbl = extractTableFromSheet(sheet, hdrRow);
    const { mapping: autoMap, confidence: autoConf } = suggestColumnMapping(tbl.columns);
    setMapping(autoMap);
    setConfidence(autoConf);
    setPreserveExtras([]);
    setActiveProfileId('');
    setMissingProfileCols([]);
  };

  const ingestFile = async (file) => {
    if (!file) return;
    setBusy(true);
    setUploadError(null);
    try {
      const arrayBuf = await file.arrayBuffer();
      const parsed = await parseScheduleFileBuffer({
        fileName: file.name,
        buffer: arrayBuf,
        sizeBytes: file.size,
        options: {
          delimiter: csvDelimiter || null,
          encoding: csvEncoding,
        },
      });
      setRawBuffer(arrayBuf);
      setParsedFile(parsed);
      const firstSheet = parsed.sheets[0];
      setSelectedSheetName(firstSheet?.name || '');
      const hdr = firstSheet?.suggestedHeaderRow || 1;
      setHeaderRow(hdr);
      if (parsed.fileType === 'csv') {
        setSourceSystem('manual-csv-planning');
        if (parsed.delimiter) setCsvDelimiter(parsed.delimiter);
      } else {
        setSourceSystem('manual-excel-planning');
      }
      applyInitialSuggestions(firstSheet, hdr);
      const nextSeq = versions.reduce((m, v) => Math.max(m, v.sequenceNumber || 0), 0) + 1;
      const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      setRevisionLabel(`PLAN-${today}-R${nextSeq}`);
      setValidationResult(null);
      setPublishedVersion(null);
      notify?.(`Parsed "${file.name}" (${firstSheet?.rowCount ?? 0} rows detected).`, 'ok');
    } catch (err) {
      setUploadError(err.message || 'Could not parse the selected file.');
      setParsedFile(null);
    } finally {
      setBusy(false);
    }
  };

  const reparseCsv = async (newDelim, newEnc) => {
    if (!parsedFile || !rawBuffer || parsedFile.fileType !== 'csv') return;
    setBusy(true);
    try {
      const parsed = await parseScheduleFileBuffer({
        fileName: parsedFile.fileName,
        buffer: rawBuffer,
        sizeBytes: parsedFile.sizeBytes,
        options: {
          delimiter: newDelim || null,
          encoding: newEnc || 'auto',
        },
      });
      setParsedFile(parsed);
      const firstSheet = parsed.sheets[0];
      setSelectedSheetName(firstSheet?.name || '');
      const hdr = firstSheet?.suggestedHeaderRow || 1;
      setHeaderRow(hdr);
      applyInitialSuggestions(firstSheet, hdr);
    } catch (err) {
      setUploadError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSheetChange = (sheetName) => {
    setSelectedSheetName(sheetName);
    const s = parsedFile?.sheets.find((x) => x.name === sheetName);
    if (s) {
      const hdr = s.suggestedHeaderRow || 1;
      setHeaderRow(hdr);
      applyInitialSuggestions(s, hdr);
    }
  };

  const handleHeaderRowChange = (newRow) => {
    const val = Math.max(1, Number(newRow) || 1);
    setHeaderRow(val);
    if (activeSheet) applyInitialSuggestions(activeSheet, val);
  };

  const handleMappingChange = (fieldKey, columnName) => {
    setMapping((prev) => ({ ...prev, [fieldKey]: columnName }));
    setConfidence((prev) => ({ ...prev, [fieldKey]: columnName ? 'manual' : 'unmapped' }));
  };

  const handleApplyProfile = (profileId) => {
    setActiveProfileId(profileId);
    if (!profileId) {
      setMissingProfileCols([]);
      return;
    }
    const profile = mappingProfiles.find((p) => p.id === profileId);
    if (!profile || !extractedTable) return;
    const res = applyMappingProfile(profile, extractedTable.columns);
    setMapping(res.mapping);
    setConfidence(res.confidence);
    setMissingProfileCols(res.missingColumns);
    setPreserveExtras(res.preserveExtraColumns);
    if (profile.dateFormatHint) setDateFormatHint(profile.dateFormatHint);
    notify?.(`Applied mapping profile "${profile.name}".`, res.missingColumns.length > 0 ? 'warn' : 'ok');
  };

  const handleSaveCurrentProfile = async () => {
    if (!newProfileName.trim()) {
      notify?.('Enter a profile name before saving.', 'warn');
      return;
    }
    try {
      const profile = createMappingProfile({
        name: newProfileName.trim(),
        sourceSystem,
        description: `Saved from ${parsedFile?.fileName || 'upload wizard'}`,
        mapping,
        preserveExtraColumns: preserveExtras,
        headerRow,
        dateFormatHint,
        sheetNameHint: selectedSheetName,
        isProvisional: true,
      });
      await onSaveProfile(profile);
      setActiveProfileId(profile.id);
      setNewProfileName('');
      notify?.(`Saved provisional mapping profile "${profile.name}".`, 'ok');
    } catch (err) {
      notify?.(err.message, 'err');
    }
  };

  const runValidation = () => {
    if (!extractedTable) return;
    const candidates = buildCandidateRecords(extractedTable.dataRows, mapping, {
      preserveExtraColumns: preserveExtras,
    });
    const res = validateScheduleDataset({
      candidateRecords: candidates,
      mapping,
      fieldConfig: {
        ...fieldConfig,
        dateFormatHint,
      },
      lineAliases,
      isExcel1904: Boolean(activeSheet?.isExcel1904),
      existingChecksums,
      fileSha256: parsedFile?.sha256 || null,
    });
    setValidationResult({
      ...res,
      summary: {
        ...res.summary,
        skippedBlankRows: extractedTable.skippedBlankRows,
      },
    });
    setWarningsAcknowledged(false);
    setIssueSeverityFilter('all');
    setIssueRuleFilter('all');
    setStep(3);
  };

  const handleConfirmPublish = async () => {
    if (!validationResult || !validationResult.summary.canPublish) return;
    if (validationResult.summary.warnings > 0 && !warningsAcknowledged) {
      notify?.('Please acknowledge validation warnings before publishing.', 'warn');
      return;
    }
    if (!revisionLabel.trim()) {
      notify?.('Revision label is required.', 'warn');
      return;
    }
    setBusy(true);
    try {
      const srcMeta = DEFAULT_SOURCE_SYSTEMS.find((s) => s.id === sourceSystem);
      const activeProfile = mappingProfiles.find((p) => p.id === activeProfileId);
      const saved = await onPublishVersion({
        revisionLabel: revisionLabel.trim(),
        revisionReason: revisionReason.trim() || sourceNote.trim(),
        sourceProvenance: {
          sourceSystem,
          sourceSystemLabel: srcMeta?.label || sourceSystem,
          fileName: parsedFile.fileName,
          fileType: parsedFile.fileType,
          sheetName: parsedFile.fileType === 'csv' ? null : selectedSheetName,
          headerRow,
          fileSha256: parsedFile.sha256,
          mappingProfileId: activeProfile?.id || null,
          mappingProfileName: activeProfile?.name || null,
        },
        mappingSnapshot: mapping,
        validationSummary: validationResult.summary,
        validationIssues: validationResult.issues,
        entries: validationResult.entries,
        warningsAcknowledged,
        actionType: 'published',
      });
      setPublishedVersion(saved);
      setStep(5);
      notify?.(`Published immutable schedule version "${saved.revisionLabel}".`, 'ok');
    } catch (err) {
      notify?.(err.message || 'Failed to publish schedule version.', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadJson = async (ver) => {
    const payload = buildScheduleExport(ver);
    const safeLabel = ver.revisionLabel.replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadJsonFile(payload, `alsico-schedule-${safeLabel}.v1.json`);
    await onRecordExport?.(ver, 'wizard-published');
    notify?.('Normalized schedule JSON downloaded.', 'ok');
  };

  const handleDownloadValidationCsv = () => {
    if (!validationResult) return;
    const csv = buildValidationReportCsv(validationResult.issues);
    const base = (parsedFile?.fileName || 'schedule').replace(/\.[^.]+$/, '');
    downloadTextFile(csv, `${base}-validation-report.csv`, 'text/csv;charset=utf-8');
    notify?.('Validation error report CSV downloaded.', 'ok');
  };

  const filteredIssues = useMemo(() => {
    if (!validationResult) return [];
    return validationResult.issues.filter((issue) => {
      if (issueSeverityFilter !== 'all' && issue.severity !== issueSeverityFilter) return false;
      if (issueRuleFilter !== 'all' && issue.code !== issueRuleFilter) return false;
      return true;
    });
  }, [validationResult, issueSeverityFilter, issueRuleFilter]);

  const distinctRuleCodes = useMemo(() => {
    if (!validationResult) return [];
    return [...new Set(validationResult.issues.map((i) => i.code))].sort();
  }, [validationResult]);

  const confidenceBadge = (state) => {
    switch (state) {
      case 'exact':
        return <StatusBadge tone="ok">Suggested · Exact</StatusBadge>;
      case 'suggested':
        return <StatusBadge tone="warn">Suggested · Partial</StatusBadge>;
      case 'profile':
        return <StatusBadge tone="cyan">Profile Match</StatusBadge>;
      case 'manual':
        return <StatusBadge tone="lavender">Manual</StatusBadge>;
      default:
        return <StatusBadge tone="neutral">Unmapped</StatusBadge>;
    }
  };

  return (
    <div className="stack-20">
      {/* Stepper */}
      <div className="stepper" role="navigation" aria-label="Import steps">
        {STEPS.map((s) => {
          const isDone = step > s.num;
          const isActive = step === s.num;
          return (
            <button
              key={s.num}
              type="button"
              className={`step-item ${isActive ? 'active' : isDone ? 'done' : ''}`}
              disabled={!isDone || step === 5}
              onClick={() => isDone && step < 5 && setStep(s.num)}
              style={{ textAlign: 'left', fontFamily: 'inherit' }}
            >
              <span className="step-num">{isDone ? '✓' : s.num}</span>
              <span>
                <div className="step-label">{s.title}</div>
                <div className="step-sub">{s.sub}</div>
              </span>
            </button>
          );
        })}
      </div>

      {/* STEP 1: Select File & Source */}
      {step === 1 && (
        <div className="stack-16">
          <div className="banner banner-info">
            <Icons.Info width={18} height={18} style={{ color: '#60a5fa', flexShrink: 0, marginTop: 2 }} />
            <div>
              <div className="banner-title">Fichiers de planning autorisés uniquement — traitement strictement local</div>
              <div className="banner-body">
                Files are parsed inside your browser and stored only in Study 4&apos;s isolated database (<code className="mono">alsico-study4</code>).
                Do <strong>not</strong> upload the seven EQ line-balancing/methods Excel files as production schedules.
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Step 1</span>
                <div>
                  <div className="card-title">Importer un fichier de planning CSV ou Excel</div>
                  <div className="card-desc">Accepted formats: .csv, .xlsx, .xls (max 15 MB)</div>
                </div>
              </div>
              {parsedFile && (
                <button type="button" className="btn btn-sm" onClick={resetWizard}>
                  Clear File
                </button>
              )}
            </div>

            <label
              className={`dropzone ${dragging ? 'dragging' : ''}`}
              style={{ display: 'block' }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) ingestFile(f);
              }}
            >
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) ingestFile(f);
                  e.target.value = '';
                }}
              />
              <div className="dropzone-icon">
                <Icons.Upload width={24} height={24} />
              </div>
              <div className="dropzone-title">
                {busy
                  ? 'Lecture et empreinte du fichier en cours…'
                  : parsedFile
                  ? parsedFile.fileName
                  : 'Déposez un fichier de planning approuvé ici, ou cliquez pour parcourir'}
              </div>
              <div className="dropzone-sub">
                {parsedFile
                  ? `Type : ${parsedFile.fileType.toUpperCase()} · ${(parsedFile.sizeBytes / 1024).toFixed(1)} Ko · ${parsedFile.sheets.length} feuille(s) détectée(s)`
                  : 'Aucun fichier réel n’est préchargé — Étude 4 n’utilise jamais de planning fictif.'}
              </div>
            </label>

            {uploadError && (
              <div className="banner banner-err" style={{ marginTop: 14 }}>
                <Icons.AlertTriangle width={18} height={18} style={{ color: '#f87171', flexShrink: 0 }} />
                <div>
                  <div className="banner-title">Fichier rejeté</div>
                  <div className="banner-body">{uploadError}</div>
                </div>
              </div>
            )}

            {parsedFile && (
              <div className="stack-16" style={{ marginTop: 18 }}>
                {existingChecksums.includes(parsedFile.sha256) && (
                  <div className="banner banner-warn">
                    <Icons.AlertTriangle width={18} height={18} style={{ color: '#fbbf24', flexShrink: 0 }} />
                    <div>
                      <div className="banner-title">Empreinte de fichier déjà importée</div>
                      <div className="banner-body">
                        A file with SHA-256 <code className="mono">{shortChecksum(parsedFile.sha256, 16)}</code> already exists in version history. You may still continue if creating an intentional revision.
                      </div>
                    </div>
                  </div>
                )}

                <div className="kv-grid">
                  <div className="kv-item">
                    <div className="kv-label">SHA-256 Checksum</div>
                    <div className="kv-value mono">{shortChecksum(parsedFile.sha256, 18)}…</div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-label">Detected Sheets</div>
                    <div className="kv-value">{parsedFile.sheets.map((s) => `${s.name} (${s.rowCount})`).join(', ')}</div>
                  </div>
                  {parsedFile.fileType === 'csv' && (
                    <>
                      <div className="kv-item">
                        <div className="kv-label">Detected Encoding</div>
                        <div className="kv-value mono">{parsedFile.encoding}</div>
                      </div>
                      <div className="kv-item">
                        <div className="kv-label">Detected Delimiter</div>
                        <div className="kv-value mono">
                          {parsedFile.delimiter === '\t' ? 'TAB' : `"${parsedFile.delimiter}"`}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <div className="grid-2">
                  <div>
                    <label className="field-label">Système source déclaré</label>
                    <select
                      className="select"
                      value={sourceSystem}
                      onChange={(e) => setSourceSystem(e.target.value)}
                    >
                      {DEFAULT_SOURCE_SYSTEMS.map((src) => (
                        <option key={src.id} value={src.id}>{src.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="field-label">Format de date</label>
                    <select
                      className="select"
                      value={dateFormatHint}
                      onChange={(e) => setDateFormatHint(e.target.value)}
                    >
                      <option value="auto">Auto-detect (flags ambiguous DD/MM vs MM/DD)</option>
                      <option value="DMY">DD/MM/YYYY (European / Tunisia)</option>
                      <option value="YMD">YYYY-MM-DD (ISO 8601)</option>
                      <option value="MDY">MM/DD/YYYY (US)</option>
                    </select>
                  </div>
                </div>

                <div className="grid-3">
                  <div>
                    <label className="field-label">Sélection de feuille</label>
                    <select
                      className="select"
                      value={selectedSheetName}
                      onChange={(e) => handleSheetChange(e.target.value)}
                    >
                      {parsedFile.sheets.map((s) => (
                        <option key={s.name} value={s.name}>
                          {s.name} ({s.rowCount} rows)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="field-label">Ligne d’en-tête (indexée à 1)</label>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, activeSheet?.rowCount || 1)}
                      className="input mono"
                      value={headerRow}
                      onChange={(e) => handleHeaderRowChange(e.target.value)}
                    />
                  </div>
                  {parsedFile.fileType === 'csv' ? (
                    <div className="grid-2" style={{ gap: 8 }}>
                      <div>
                        <label className="field-label">Séparateur</label>
                        <select
                          className="select"
                          value={csvDelimiter}
                          onChange={(e) => {
                            setCsvDelimiter(e.target.value);
                            reparseCsv(e.target.value, csvEncoding);
                          }}
                        >
                          <option value=";">Semicolon (;)</option>
                          <option value=",">Comma (,)</option>
                          <option value={'\t'}>Tab (\t)</option>
                        </select>
                      </div>
                      <div>
                        <label className="field-label">Encodage</label>
                        <select
                          className="select"
                          value={csvEncoding}
                          onChange={(e) => {
                            setCsvEncoding(e.target.value);
                            reparseCsv(csvDelimiter, e.target.value);
                          }}
                        >
                          <option value="auto">Auto</option>
                          <option value="utf-8">UTF-8</option>
                          <option value="windows-1252">Win-1252</option>
                        </select>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="field-label">Note de provenance (optionnel)</label>
                      <input
                        type="text"
                        className="input"
                        placeholder="e.g., Exported by Planning team…"
                        value={sourceNote}
                        onChange={(e) => setSourceNote(e.target.value)}
                      />
                    </div>
                  )}
                </div>

                <div className="row-between" style={{ paddingTop: 6 }}>
                  <span className="text-subtle" style={{ fontSize: 12.5 }}>
                    {extractedTable?.columns.length || 0} colonne(s) et {extractedTable?.dataRows.length || 0} ligne(s) non vide(s) détectée(s).
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!extractedTable || extractedTable.columns.length === 0}
                    onClick={() => setStep(2)}
                  >
                    Continuer vers l’aperçu &amp; le mapping →
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 2: Preview & Column Mapping */}
      {step === 2 && extractedTable && (
        <div className="stack-16">
          <div className="banner banner-warn">
            <Icons.AlertTriangle width={18} height={18} style={{ color: '#fbbf24', flexShrink: 0, marginTop: 2 }} />
            <div>
              <div className="banner-title">Correspondance provisoire — vérifiez avant validation</div>
              <div className="banner-body">
                Aucun modèle officiel ALSICO n’a encore été fourni. Les associations automatiques sont de simples suggestions.
                Les champs requis restent modifiables dans <strong>Paramètres → Champs requis</strong>.
              </div>
            </div>
          </div>

          {/* Saved Mapping Profile Bar */}
          <div className="card card-alt">
            <div className="row-between">
              <div className="row-wrap" style={{ flex: 1 }}>
                <span className="section-chip">Profile</span>
                <select
                  className="select select-sm"
                  style={{ maxWidth: 280 }}
                  value={activeProfileId}
                  onChange={(e) => handleApplyProfile(e.target.value)}
                >
                  <option value="">— Charger un profil de mapping —</option>
                  {mappingProfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.isProvisional ? '(provisional)' : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    applyInitialSuggestions(activeSheet, headerRow);
                    notify?.('Nouvelle suggestion automatique effectuée.', 'ok');
                  }}
                >
                  Re-suggérer
                </button>
              </div>
              <div className="row-wrap">
                <input
                  type="text"
                  className="input input-sm"
                  style={{ width: 210 }}
                  placeholder="Nom du nouveau profil…"
                  value={newProfileName}
                  onChange={(e) => setNewProfileName(e.target.value)}
                />
                <button type="button" className="btn btn-sm" onClick={handleSaveCurrentProfile}>
                  Enregistrer le profil
                </button>
              </div>
            </div>
            {missingProfileCols.length > 0 && (
              <div className="banner banner-warn" style={{ marginTop: 12 }}>
                <Icons.AlertTriangle width={16} height={16} style={{ color: '#fbbf24', flexShrink: 0 }} />
                <div className="banner-body">
                  Missing expected columns from profile:{' '}
                  {missingProfileCols.map((m) => `${m.fieldKey} → "${m.expectedColumn}"`).join(', ')}.
                </div>
              </div>
            )}
          </div>

          {/* Mapping Table */}
          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Mapping</span>
                <div>
                  <div className="card-title">Associer les colonnes sources aux champs internes</div>
                  <div className="card-desc">
                    <code className="mono">dailyScheduledQuantity</code> et <code className="mono">totalOrderQuantity</code> restent strictement séparés.
                  </div>
                </div>
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Internal Field</th>
                    <th>Requirement (Config)</th>
                    <th>Source Column</th>
                    <th>Match Status</th>
                    <th>Sample Values</th>
                    <th>Future QC Target</th>
                  </tr>
                </thead>
                <tbody>
                  {SCHEDULE_FIELDS.map((field) => {
                    const isReq = Boolean(fieldConfig.required[field.key]);
                    const selectedCol = mapping[field.key] || '';
                    const samples = collectSampleValues(extractedTable.dataRows, selectedCol, 3);
                    return (
                      <tr key={field.key}>
                        <td>
                          <div style={{ fontWeight: 700, color: '#fff' }}>{field.label}</div>
                          <div className="mono text-subtle" style={{ fontSize: 11 }}>{field.key} ({field.type})</div>
                        </td>
                        <td>
                          {isReq ? (
                            <StatusBadge tone="err">Required (TBD)</StatusBadge>
                          ) : (
                            <StatusBadge tone="neutral">Optional</StatusBadge>
                          )}
                        </td>
                        <td style={{ minWidth: 210 }}>
                          <select
                            className="select select-sm"
                            value={selectedCol}
                            onChange={(e) => handleMappingChange(field.key, e.target.value)}
                          >
                            <option value="">— Not mapped —</option>
                            {extractedTable.columns.map((c) => (
                              <option key={c.name} value={c.name}>{c.name}</option>
                            ))}
                          </select>
                        </td>
                        <td>{confidenceBadge(confidence[field.key])}</td>
                        <td>
                          {samples.length > 0 ? (
                            <div className="mono text-secondary" style={{ fontSize: 11.5 }}>
                              {samples.join(' · ')}
                            </div>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="text-subtle" style={{ fontSize: 11.5 }}>{field.qcTarget}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {unmappedColumns.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <div className="field-label">
                  Unmapped Source Columns — optionally preserve inside <code className="mono">sourceExtras</code>:
                </div>
                <div className="row-wrap">
                  {unmappedColumns.map((col) => {
                    const checked = preserveExtras.includes(col);
                    return (
                      <label key={col} className="checkbox-row" style={{ background: 'var(--bg-input)', padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border-subtle)' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setPreserveExtras((prev) =>
                              e.target.checked ? [...prev, col] : prev.filter((x) => x !== col),
                            );
                          }}
                        />
                        <span className="mono" style={{ fontSize: 12 }}>{col}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Raw Preview */}
          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Preview</span>
                <div>
                  <div className="card-title">Aperçu brut des données sources</div>
                  <div className="card-desc">
                    Showing first {Math.min(25, extractedTable.dataRows.length)} of {extractedTable.dataRows.length} non-blank rows
                    {extractedTable.skippedBlankRows > 0 ? ` (${extractedTable.skippedBlankRows} blank rows skipped)` : ''}.
                  </div>
                </div>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Row #</th>
                    {extractedTable.columns.map((c) => {
                      const mapped = Object.values(mapping).includes(c.name);
                      return (
                        <th key={c.name} className={mapped ? 'highlight-col' : ''}>
                          {c.name} {mapped ? '•' : ''}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {extractedTable.dataRows.slice(0, 25).map((r) => (
                    <tr key={r.sourceRowNumber}>
                      <td className="mono text-muted">{r.sourceRowNumber}</td>
                      {extractedTable.columns.map((c) => {
                        const mapped = Object.values(mapping).includes(c.name);
                        const v = r.values[c.name];
                        return (
                          <td key={c.name} className={`mono ${mapped ? 'highlight-col' : ''}`} style={{ fontSize: 12 }}>
                            {v === null || v === undefined || String(v) === '' ? (
                              <span className="text-muted">∅</span>
                            ) : (
                              String(v)
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="row-between">
            <button type="button" className="btn" onClick={() => setStep(1)}>← Retour au fichier</button>
            <button type="button" className="btn btn-primary" onClick={runValidation}>
              Lancer la validation →
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: Validation Report */}
      {step === 3 && validationResult && (
        <div className="stack-16">
          <div className="grid-4">
            <div className="metric-card">
              <div className="metric-label">Lignes évaluées</div>
              <div className="metric-value">{validationResult.summary.totalSourceRows}</div>
              <div className="metric-foot">Lignes vides ignorées : {validationResult.summary.skippedBlankRows || 0}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Valid Rows</div>
              <div className="metric-value" style={{ color: '#4ade80' }}>{validationResult.summary.validRows}</div>
              <div className="metric-foot">Rows with errors: {validationResult.summary.rowsWithErrors}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Warnings / Info</div>
              <div className="metric-value" style={{ color: '#fbbf24' }}>{validationResult.summary.warnings}</div>
              <div className="metric-foot">Info notices: {validationResult.summary.infos}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Blocking Errors</div>
              <div className="metric-value" style={{ color: validationResult.summary.blockingErrors > 0 ? '#f87171' : '#4ade80' }}>
                {validationResult.summary.blockingErrors}
              </div>
              <div className="metric-foot">
                Compatibilité QC : {validationResult.summary.qcCompatibilityCheck.toUpperCase()}
              </div>
            </div>
          </div>

          {validationResult.summary.blockingErrors > 0 ? (
            <div className="banner banner-err">
              <Icons.AlertTriangle width={18} height={18} style={{ color: '#f87171', flexShrink: 0 }} />
              <div>
                <div className="banner-title">Publication bloquée — {validationResult.summary.blockingErrors} erreur(s) à corriger</div>
                <div className="banner-body">
                  Étude 4 ne corrige ni ne supprime silencieusement les lignes invalides. Téléchargez le rapport CSV pour corriger le fichier source, ou ajustez le mapping / format de date.
                </div>
              </div>
            </div>
          ) : validationResult.summary.warnings > 0 ? (
            <div className="banner banner-warn">
              <Icons.AlertTriangle width={18} height={18} style={{ color: '#fbbf24', flexShrink: 0 }} />
              <div>
                <div className="banner-title">Aucune erreur bloquante — {validationResult.summary.warnings} avertissement(s) à vérifier</div>
                <div className="banner-body">Vérifiez les avertissements ci-dessous. Une confirmation explicite sera demandée à l’étape suivante.</div>
              </div>
            </div>
          ) : (
            <div className="banner banner-ok">
              <Icons.CheckCircle width={18} height={18} style={{ color: '#4ade80', flexShrink: 0 }} />
              <div>
                <div className="banner-title">Validation réussie sans anomalie</div>
                <div className="banner-body">Toutes les lignes respectent les règles configurées et les limites de longueur QC.</div>
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Rapport</span>
                <div className="card-title">Résultats détaillés de validation ({filteredIssues.length})</div>
              </div>
              <div className="row-wrap">
                <select
                  className="select select-sm"
                  style={{ width: 150 }}
                  value={issueSeverityFilter}
                  onChange={(e) => setIssueSeverityFilter(e.target.value)}
                >
                  <option value="all">All Severities</option>
                  <option value="error">Errors Only</option>
                  <option value="warning">Warnings Only</option>
                  <option value="info">Info Only</option>
                </select>
                <select
                  className="select select-sm"
                  style={{ width: 165 }}
                  value={issueRuleFilter}
                  onChange={(e) => setIssueRuleFilter(e.target.value)}
                >
                  <option value="all">All Rule Codes</option>
                  {distinctRuleCodes.map((code) => (
                    <option key={code} value={code}>{code}</option>
                  ))}
                </select>
                {validationResult.issues.length > 0 && (
                  <button type="button" className="btn btn-sm" onClick={handleDownloadValidationCsv}>
                    <Icons.Download width={14} height={14} />
                    Export Report CSV
                  </button>
                )}
              </div>
            </div>

            {filteredIssues.length === 0 ? (
              <div className="text-secondary" style={{ padding: '18px 4px', textAlign: 'center' }}>
                No findings match the current filter.
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Severity</th>
                      <th>Rule Code</th>
                      <th>Row #</th>
                      <th>Field</th>
                      <th>Raw Value</th>
                      <th>Message</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredIssues.slice(0, 200).map((issue, idx) => (
                      <tr key={`${issue.code}-${issue.rowNumber}-${idx}`}>
                        <td>
                          <StatusBadge
                            tone={issue.severity === 'error' ? 'err' : issue.severity === 'warning' ? 'warn' : 'cyan'}
                          >
                            {issue.severity.toUpperCase()}
                          </StatusBadge>
                        </td>
                        <td className="mono">{issue.code}</td>
                        <td className="mono">{issue.rowNumber ?? '—'}</td>
                        <td className="mono">{issue.field}</td>
                        <td className="mono text-secondary">{issue.rawValue || '∅'}</td>
                        <td>{issue.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="row-between">
            <button type="button" className="btn" onClick={() => setStep(2)}>← Ajuster le mapping</button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!validationResult.summary.canPublish}
              onClick={() => setStep(4)}
            >
              Vérifier les écarts &amp; confirmer →
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: Diff Preview & Confirm Publication */}
      {step === 4 && validationResult && diffPreview && (
        <div className="stack-16">
          <div className="grid-4">
            <div className="metric-card">
              <div className="metric-label">Entrées ajoutées</div>
              <div className="metric-value" style={{ color: '#4ade80' }}>{diffPreview.summary.added}</div>
              <div className="metric-foot">Nouvelles clés composites</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Entrées modifiées</div>
              <div className="metric-value" style={{ color: '#fbbf24' }}>{diffPreview.summary.modified}</div>
              <div className="metric-foot">Changements détectés</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Inchangées</div>
              <div className="metric-value">{diffPreview.summary.unchanged}</div>
              <div className="metric-foot">Identiques à la version active</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Supprimées vs active</div>
              <div className="metric-value" style={{ color: diffPreview.summary.removed > 0 ? '#f87171' : 'var(--text-white)' }}>
                {diffPreview.summary.removed}
              </div>
              <div className="metric-foot">
                {activeVersion ? `Comparé à ${activeVersion.revisionLabel}` : 'Première version du planning'}
              </div>
            </div>
          </div>

          {(diffPreview.modified.length > 0 || diffPreview.added.length > 0 || diffPreview.removed.length > 0) && (
            <div className="card">
              <div className="card-header">
                <div className="card-title-group">
                  <span className="section-chip">Diff</span>
                  <div className="card-title">
                    {activeVersion
                      ? `Changes vs. Active Version (${activeVersion.revisionLabel})`
                      : 'New Entries to Publish'}
                  </div>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Change</th>
                      <th>Date</th>
                      <th>Line</th>
                      <th>Order / OF</th>
                      <th>Product Ref</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diffPreview.added.slice(0, 50).map((e, i) => (
                      <tr key={`add-${i}`} className="diff-added">
                        <td><StatusBadge tone="ok">Added</StatusBadge></td>
                        <td className="mono">{e.businessDate || '—'}</td>
                        <td>{e.productionLine || '—'}</td>
                        <td className="mono">{e.orderNumber || '—'}</td>
                        <td className="mono">{e.productReference || '—'}</td>
                        <td className="mono">Daily qty: {e.dailyScheduledQuantity ?? '—'} · Total: {e.totalOrderQuantity ?? '—'}</td>
                      </tr>
                    ))}
                    {diffPreview.modified.slice(0, 50).map((m, i) => (
                      <tr key={`mod-${i}`} className="diff-modified">
                        <td><StatusBadge tone="warn">Modified</StatusBadge></td>
                        <td className="mono">{m.after.businessDate || '—'}</td>
                        <td>{m.after.productionLine || '—'}</td>
                        <td className="mono">{m.after.orderNumber || '—'}</td>
                        <td className="mono">{m.after.productReference || '—'}</td>
                        <td className="mono">
                          {m.changes.map((c) => `${c.field}: ${c.before ?? '∅'} → ${c.after ?? '∅'}`).join(' | ')}
                        </td>
                      </tr>
                    ))}
                    {diffPreview.removed.slice(0, 50).map((e, i) => (
                      <tr key={`rem-${i}`} className="diff-removed">
                        <td><StatusBadge tone="err">Removed</StatusBadge></td>
                        <td className="mono">{e.businessDate || '—'}</td>
                        <td>{e.productionLine || '—'}</td>
                        <td className="mono">{e.orderNumber || '—'}</td>
                        <td className="mono">{e.productReference || '—'}</td>
                        <td className="mono">Not present in new file</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <span className="section-chip">Publish</span>
                <div>
                  <div className="card-title">Confirmer la version immuable du planning</div>
                  <div className="card-desc">
                    {activeVersion
                      ? `La publication marquera « ${activeVersion.revisionLabel} » comme remplacée tout en la conservant intacte dans l’historique.`
                      : 'Ceci publiera la première version immuable du planning dans Étude 4.'}
                  </div>
                </div>
              </div>
            </div>

            <div className="stack-16">
              <div className="grid-2">
                <div>
                  <label className="field-label">Libellé de révision *</label>
                  <input
                    type="text"
                    className="input mono"
                    value={revisionLabel}
                    onChange={(e) => setRevisionLabel(e.target.value)}
                    placeholder="e.g., PLAN-2026W52-R1"
                  />
                </div>
                <div>
                  <label className="field-label">Empreinte fichier (SHA-256)</label>
                  <input
                    type="text"
                    className="input mono"
                    readOnly
                    value={parsedFile?.sha256 || ''}
                  />
                </div>
              </div>

              <div>
                <label className="field-label">Note / motif de révision</label>
                <textarea
                  className="textarea"
                  placeholder="Précisez la raison de cette publication (mise à jour hebdomadaire, réaffectation de chaîne…)…"
                  value={revisionReason}
                  onChange={(e) => setRevisionReason(e.target.value)}
                />
              </div>

              {validationResult.summary.warnings > 0 && (
                <label className="checkbox-row" style={{ background: 'var(--status-warn-bg)', padding: 12, borderRadius: 10, border: '1px solid var(--status-warn-border)' }}>
                  <input
                    type="checkbox"
                    checked={warningsAcknowledged}
                    onChange={(e) => setWarningsAcknowledged(e.target.checked)}
                  />
                  <span>
                    J’ai vérifié les <strong>{validationResult.summary.warnings} avertissement(s) de validation</strong> et je confirme la publication.
                  </span>
                </label>
              )}

              <div className="row-between">
                <button type="button" className="btn" onClick={() => setStep(3)}>← Retour à la validation</button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || !revisionLabel.trim() || (validationResult.summary.warnings > 0 && !warningsAcknowledged)}
                  onClick={handleConfirmPublish}
                >
                  {busy ? 'Enregistrement…' : 'Confirmer et publier la version'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 5: Published */}
      {step === 5 && publishedVersion && (
        <div className="card">
          <div className="banner banner-ok" style={{ marginBottom: 18 }}>
            <Icons.CheckCircle width={22} height={22} style={{ color: '#4ade80', flexShrink: 0 }} />
            <div>
              <div className="banner-title">Version immuable du planning publiée</div>
              <div className="banner-body">
                La version <code className="mono">{publishedVersion.revisionLabel}</code> ({publishedVersion.versionId}) est enregistrée localement dans Étude 4.
                Aucun envoi automatique vers ALSICO QC n’est configuré — exportez le JSON normalisé ci-dessous si besoin.
              </div>
            </div>
          </div>

          <div className="kv-grid" style={{ marginBottom: 20 }}>
            <div className="kv-item">
              <div className="kv-label">Version ID</div>
              <div className="kv-value mono">{publishedVersion.versionId}</div>
            </div>
            <div className="kv-item">
              <div className="kv-label">Entries Published</div>
              <div className="kv-value mono">{publishedVersion.recordCounts.entries}</div>
            </div>
            <div className="kv-item">
              <div className="kv-label">Distinct OFs / Lines</div>
              <div className="kv-value mono">{publishedVersion.recordCounts.distinctOrders} / {publishedVersion.recordCounts.distinctLines}</div>
            </div>
            <div className="kv-item">
              <div className="kv-label">Covered Dates</div>
              <div className="kv-value mono">
                {publishedVersion.coveredDateRange.from || '—'} → {publishedVersion.coveredDateRange.to || '—'}
              </div>
            </div>
          </div>

          <div className="row-wrap">
            <button type="button" className="btn btn-primary" onClick={() => handleDownloadJson(publishedVersion)}>
              <Icons.Download width={16} height={16} />
              Télécharger JSON normalisé (v1.0.0)
            </button>
            <button type="button" className="btn" onClick={onOpenHistory}>
              <Icons.History width={16} height={16} />
              Voir l’historique
            </button>
            <button type="button" className="btn btn-ghost" onClick={resetWizard}>
              Importer un autre planning
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
