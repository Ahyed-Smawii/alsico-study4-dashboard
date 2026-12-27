# QC Export Compatibility Report (`alsico-qc-quality-export` v1.0.0)

Verified read-only against `AlsicoQCDesign/src/qc/integrations/` (`integrationContracts.js`, `qualityEventSchema.js`, `qualitySessionSchema.js`, `qualityExportService.js`).

## 1. Compatibility Matrix

| Contract Requirement | Study 4 Handling | Status |
| --- | --- | --- |
| `format === "alsico-qc-quality-export"` | Hard-validated; rejects wrong formats (`QC-FMT-002`). | Compatible |
| `schemaVersion` SemVer major `1.x.x` | Checks major version; additive minor fields ignored safely (`QC-VER-001/002`). | Compatible |
| Stable `eventId` idempotency | Deduplicates both in-file and against stored `qcEvents`. | Compatible |
| Authoritative `annulledEvents[]` | Stored in `qcAnnulments`; retroactively removes active events and blocks reactivation. | Compatible |
| `correctionStatus === "annulled"` in `events[]` | Excluded from active events and added to `qcAnnulments`. | Compatible |
| `mode`: `firstPass` \| `reinspection` | Strictly separated in all KPIs, economics, capacity, and forecasting calculations. | Compatible |
| `outcome`: `conforme` \| `retouche` \| `rejete` | Validated enum (`QC-EVT-005`). | Compatible |
| `recordedAt` ISO UTC timestamp | Validated; converted to canonical `businessDate` (`YYYY-MM-DD`) and `businessMonth` (`YYYY-MM`). | Compatible |
| `demo-seed` exclusion | Events/sessions/orders with `origin === "demo-seed"` are skipped (`QC-DEMO-001`). | Compatible |
| Double-counting protection | Pre-computed `sessions[]` and `aggregates` are ignored for counting when raw `events[]` are present (`QC-CNT-001`). | Compatible |
| Embedded photos forbidden | Hard-rejects any event carrying `photoBlob`, `photoDataUrl`, or `photo` (`QC-PRIV-001`). | Compatible |
| Privacy defaults | Strips `comment`, `operatorReference`, and `inspectorReference` on intake (`QC-PRIV-002`). | Compatible |

## 2. Observed Semantic Gaps (Documented Limitations)

1. **No physical garment serial ID**: Cannot link a `firstPass.retouche` event to its corresponding `reinspection` event on the exact same garment.
2. **No rework open/closed timestamps**: Exact open rework WIP backlog and measured retouch duration cannot be derived from the QC export alone.
3. **No total production output denominator**: Only inspected pieces are recorded; true output-adjusted defect rates require an approved production output export (e.g., DIVA).
4. **Manual transfer only**: No live API or shared endpoint exists; authorized JSON files must be uploaded manually in Study 4.
